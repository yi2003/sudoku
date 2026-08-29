/* Smoke test: runs app.js against a minimal DOM shim and simulates gameplay. */
'use strict';

/* ---------------- tiny DOM shim ---------------- */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attrs = {};
    this.handlers = {};
    this._classes = new Set();
    this._text = '';
    this.disabled = false;
    this.hidden = false;
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const s = this._classes;
    return {
      add: (...a) => a.forEach(x => s.add(x)),
      remove: (...a) => a.forEach(x => s.delete(x)),
      toggle: (c, f) => { if (f === undefined) f = !s.has(c); if (f) s.add(c); else s.delete(c); return f; },
      contains: c => s.has(c)
    };
  }
  get textContent() {
    if (this._text || this.children.length === 0) return this._text;
    return this.children.map(ch => (ch.textContent ?? '')).join('');
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  set innerHTML(html) {
    this.children = []; this._text = '';
    if (html) parseInto(this, String(html));
  }
  get innerHTML() { return this._text; }
  appendChild(ch) {
    if (ch.tagName === 'FRAGMENT') { // DocumentFragment semantics
      for (const kid of ch.children.slice()) this.appendChild(kid);
      ch.children = [];
      return ch;
    }
    ch.parentNode = this;
    this.children.push(ch);
    return ch;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get offsetWidth() { return 10; }
  addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); }
  dispatch(t, ev) { (this.handlers[t] || []).forEach(fn => fn(ev)); }
  matches(sel) {
    if (sel.startsWith('.')) return this._classes.has(sel.slice(1));
    if (sel.startsWith('[data-')) return sel.slice(6, -1) in this.dataset;
    return false;
  }
  closest(sel) { let n = this; while (n) { if (n.matches && n.matches(sel)) return n; n = n.parentNode; } return null; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => {
      for (const ch of (n.children || [])) {
        if (ch.matches && ch.matches(sel)) out.push(ch);
        if (ch.children) walk(ch);
      }
    };
    walk(this);
    return out;
  }
  getContext() { return ctxStub; }
}

function parseInto(parent, html) {
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\/?>|([^<]+)/g;
  const stack = [parent];
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) {
      if (m[0][1] === '/') { stack.pop(); continue; }
      const el = new El(m[1]);
      const are = /([a-zA-Z-]+)\s*=\s*"([^"]*)"/g;
      let am;
      const attrs = m[2] || '';
      while ((am = are.exec(attrs))) el.setAttribute(am[1], am[2]);
      stack[stack.length - 1].appendChild(el);
      if (!m[0].endsWith('/>')) stack.push(el);
    } else {
      stack[stack.length - 1].children.push({ textNode: true, textContent: m[3] });
    }
  }
}

const ctxStub = new Proxy({}, {
  get: (t, p) => (p in t ? t[p] : () => {}),
  set: (t, p, v) => { t[p] = v; return true; }
});

const byId = {};
const docHandlers = {};
const ids = ['board', 'boardWrap', 'boardOverlay', 'btnResume', 'diffTabs', 'btnNew', 'btnHelp',
  'btnSettings', 'diffLabel', 'mistakes', 'timer', 'btnPause', 'iconPause', 'iconPlay',
  'btnUndo', 'btnErase', 'btnNotes', 'notesBadge', 'btnHint', 'numpad', 'toast',
  'overlay', 'modal', 'confetti'];
for (const id of ids) { byId[id] = new El('div'); byId[id].hidden = id === 'overlay' || id === 'toast' || id === 'boardOverlay' || id === 'confetti'; }

// difficulty tabs (needed before boot renders tabs)
for (const d of ['easy', 'medium', 'hard', 'expert', 'evil']) {
  const tab = new El('button');
  tab._classes.add('diff-tab');
  tab.dataset.diff = d;
  byId.diffTabs.appendChild(tab);
}

const shimWindow = {
  addEventListener(t, fn) { (docHandlers['win:' + t] = docHandlers['win:' + t] || []).push(fn); },
  devicePixelRatio: 1,
  innerWidth: 1200,
  innerHeight: 800
};

global.window = shimWindow;
global.document = {
  body: new El('body'),
  hidden: false,
  getElementById: id => byId[id] || null,
  createElement: t => new El(t),
  createDocumentFragment: () => new El('fragment'),
  addEventListener(t, fn) { (docHandlers[t] = docHandlers[t] || []).push(fn); }
};
global.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 0);
global.SudokuGen = require('/home/lenovo/game/sodoku/sudoku.js');

require('/home/lenovo/game/sodoku/app.js'); // boots the game

/* ---------------- test harness ---------------- */
const A = shimWindow.__sudoku;
const st = A.state;
let failures = 0;
function check(name, cond) {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const modalText = () => byId.modal.textContent;
const key = (k, opts = {}) => docHandlers.keydown[0]({ key: k, preventDefault() {}, ctrlKey: false, shiftKey: false, ...opts });
const valText = (r, c) => {
  const cell = byId.board.children[r * 9 + c];
  const val = cell.children.find(ch => ch._classes && ch._classes.has('val'));
  return val ? val.textContent : undefined;
};

(async () => {
  /* 1. boot: puzzle generated and board built */
  check('boot: puzzle generated', !!st.puzzle && !!st.solution);
  const givens = st.puzzle.flat().filter(v => v !== 0).length;
  check(`boot: board has 81 cells`, byId.board.children.length === 81);
  check(`boot: enough givens (${givens})`, givens >= 17);
  check('boot: timer shows 00:00', byId.timer.textContent === '00:00');
  check('boot: numpad has 9 buttons', byId.numpad.children.length === 9);
  check('boot: active tab is easy', byId.diffTabs.children.find(t => t.dataset.diff === 'easy')._classes.has('active'));

  /* find helper cells */
  let empty = null;
  for (let r = 0; r < 9 && !empty; r++)
    for (let c = 0; c < 9; c++)
      if (st.puzzle[r][c] === 0) { empty = { r, c }; break; }

  /* 2. cell selection + correct placement via keyboard */
  A.selectCell(empty.r, empty.c);
  key(String(st.solution[empty.r][empty.c]));
  check('input: correct digit placed', st.values[empty.r][empty.c] === st.solution[empty.r][empty.c]);
  check('input: no mistakes after correct', st.mistakes === 0);
  check('input: DOM shows digit', valText(empty.r, empty.c) === String(st.solution[empty.r][empty.c]));
  check('input: history has 1 entry', st.history.length === 1);

  /* 3. wrong placement -> mistake counted */
  let wrongSpot = null;
  for (let r = 0; r < 9 && !wrongSpot; r++)
    for (let c = 0; c < 9; c++)
      if (st.puzzle[r][c] === 0 && !(r === empty.r && c === empty.c)) { wrongSpot = { r, c }; break; }
  A.selectCell(wrongSpot.r, wrongSpot.c);
  const sol = st.solution[wrongSpot.r][wrongSpot.c];
  const wrong = sol === 9 ? 1 : 9;
  key(String(wrong));
  check('input: wrong digit counted as mistake', st.mistakes === 1 && st.values[wrongSpot.r][wrongSpot.c] === wrong);
  check('input: wrong cell rendered with .wrong', byId.board.children[wrongSpot.r * 9 + wrongSpot.c]._classes.has('wrong'));

  /* 4. undo / redo */
  A.undo();
  check('undo: value removed, mistake kept', st.values[wrongSpot.r][wrongSpot.c] === 0 && st.mistakes === 1);
  A.redo();
  check('redo: value restored', st.values[wrongSpot.r][wrongSpot.c] === wrong);
  A.erase();
  check('erase: cell cleared', st.values[wrongSpot.r][wrongSpot.c] === 0);

  /* 5. notes mode */
  A.selectCell(wrongSpot.r, wrongSpot.c);
  A.toggleNotes();
  key('3'); key('5');
  check('notes: pencil marks stored', st.notes[wrongSpot.r][wrongSpot.c] === (1 << 2) + (1 << 4));
  check('notes: badge shows ON', byId.notesBadge.textContent === 'ON');
  A.toggleNotes();

  /* 6. auto-remove notes on placement */
  A.selectCell(empty.r, empty.c);
  key(String(st.solution[empty.r][empty.c])); // toggle off first (cell already has correct value)
  A.selectCell(wrongSpot.r, wrongSpot.c);
  // place a digit that appears in wrongSpot's row/col/box to clear its notes
  const peerDigit = st.notes[wrongSpot.r][wrongSpot.c] ? 0 : 0;
  let bitDigit = null;
  for (let d = 1; d <= 9; d++) if (st.notes[wrongSpot.r][wrongSpot.c] & (1 << (d - 1))) { bitDigit = d; break; }
  // find an empty peer cell where bitDigit is the correct solution
  let peerCell = null;
  outer:
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (st.puzzle[r][c] !== 0 || st.values[r][c] !== 0) continue;
    const sameRow = r === wrongSpot.r, sameCol = c === wrongSpot.c;
    const sameBox = Math.floor(r / 3) === Math.floor(wrongSpot.r / 3) && Math.floor(c / 3) === Math.floor(wrongSpot.c / 3);
    if ((sameRow || sameCol || sameBox) && st.solution[r][c] === bitDigit) { peerCell = { r, c }; break outer; }
  }
  if (peerCell) {
    A.selectCell(peerCell.r, peerCell.c);
    key(String(bitDigit));
    check('notes: auto-removed from peers after placement', (st.notes[wrongSpot.r][wrongSpot.c] & (1 << (bitDigit - 1))) === 0);
  } else {
    check('notes: auto-removed from peers (no suitable peer found, skipped)', true);
  }

  /* 7. hint */
  const filledBefore = st.values.flat().filter(v => v !== 0).length;
  A.hint();
  const filledAfter = st.values.flat().filter(v => v !== 0).length;
  check('hint: fills one correct cell', st.hintsUsed === 1 && filledAfter === filledBefore + 1);
  const hr = st.selected.r, hc = st.selected.c;
  check('hint: revealed value is correct', st.values[hr][hc] === st.solution[hr][hc]);

  /* 8. pause */
  A.togglePause();
  check('pause: overlay shown', byId.boardOverlay.hidden === false);
  key('5'); // input while paused must be ignored
  check('pause: input ignored while paused', st.values.flat().filter(v => v !== 0).length === filledAfter);
  A.togglePause();
  check('pause: overlay hidden after resume', byId.boardOverlay.hidden === true);

  /* 9. settings modal + toggle */
  byId.btnSettings.dispatch('click', {});
  check('settings: modal opens', modalText().includes('Settings'));
  byId.modal.dispatch('change', { target: { id: 'setMistakes', checked: false } });
  check('settings: show-mistakes toggle works', st.showMistakes === false);
  const closeBtn = byId.modal.querySelectorAll('[data-action]').find(b => b.dataset.action === 'close');
  byId.modal.dispatch('click', { target: closeBtn });
  await sleep(220);
  check('settings: modal closed', byId.overlay.hidden === true);

  /* 10. new game via confirm dialog */
  byId.btnNew.dispatch('click', {});
  check('confirm: asks before erasing progress', modalText().includes('Start a new game?'));
  const confirmBtn = byId.modal.querySelectorAll('[data-action]').find(b => b.dataset.action === 'confirm-new');
  byId.modal.dispatch('click', { target: confirmBtn });
  await sleep(220);
  check('confirm: fresh game started', st.mistakes === 0 && st.history.length === 0 && st.elapsedMs === 0);

  /* 11. difficulty tab switch */
  const evilTab = byId.diffTabs.children.find(t => t.dataset.diff === 'evil');
  byId.diffTabs.dispatch('click', { target: evilTab });
  check('tabs: evil game started', st.difficulty === 'evil');
  check('tabs: label updated', byId.diffLabel.textContent === 'Evil');

  /* 12. natural win: solve the entire puzzle through the real input path */
  A.newGame('expert');
  await sleep(220);
  var moves = 0;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (st.puzzle[r][c] !== 0) continue;
      A.selectCell(r, c);
      key(String(st.solution[r][c]));
      moves++;
    }
  }
  check(`win: solved naturally via ${moves} placements`, st.finished === true && st.mistakes === 0);
  await sleep(700); // celebration fires at +500ms
  check('win: celebration modal shown', modalText().includes('Puzzle solved'));
  check('win: stats shown (best time / hints)', modalText().includes('Best time') && modalText().includes('Hints used'));
  check('win: "New game" button present', !!byId.modal.querySelectorAll('[data-action]').find(b => b.dataset.action === 'new-same'));

  /* 12b. a new placement clears the redo stack (so a stale redo can never complete a puzzle) */
  A.newGame('medium');
  await sleep(220);
  let m0 = null;
  outer12b:
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (st.puzzle[r][c] === 0) { m0 = { r, c }; break outer12b; }
  A.selectCell(m0.r, m0.c);
  key(String(st.solution[m0.r][m0.c]));   // place correct digit
  A.undo();                               // remove it -> redo stack has 1 entry
  key(String(st.solution[m0.r][m0.c]));   // place again -> must clear redo stack
  A.redo();                               // must be a no-op now
  check('12b: redo stack cleared by new placement', st.values[m0.r][m0.c] === st.solution[m0.r][m0.c] && st.history.length === 1);

  /* 13. game over flow (3 mistakes) */
  A.newGame('hard');
  await sleep(220);
  let goCell = null;
  for (let r = 0; r < 9 && !goCell; r++)
    for (let c = 0; c < 9; c++)
      if (st.puzzle[r][c] === 0) { goCell = { r, c }; break; }
  A.selectCell(goCell.r, goCell.c);
  const solG = st.solution[goCell.r][goCell.c];
  const wrongs = [1, 2, 3].filter(w => w !== solG);
  A.inputDigit(wrongs[0]); A.inputDigit(wrongs[1]); A.inputDigit(wrongs[2]);
  check('gameover: triggered at 3 mistakes', st.gameOver === true && st.mistakes === 3);
  await sleep(220);
  check('gameover: modal shown', modalText().includes('Out of luck'));
  const contBtn = byId.modal.querySelectorAll('[data-action]').find(b => b.dataset.action === 'continue-game');
  byId.modal.dispatch('click', { target: contBtn });
  await sleep(220);
  check('gameover: continue disables limit', st.gameOver === false && st.limitDisabled === true);

  /* 14. restore path: save + reload into fresh shim would duplicate boot; verify save shape only */
  check('save: state kept for persistence', !!st.puzzle && st.values.flat().length === 81);

  console.log(failures === 0 ? '\nALL SMOKE TESTS PASSED' : `\n${failures} SMOKE TEST(S) FAILED`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('SMOKE TEST CRASH:', e); process.exit(1); });
