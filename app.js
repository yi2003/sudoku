/* Sudoku — game logic & UI. Requires sudoku.js (SudokuGen). */
(function () {
  'use strict';

  var DIFFS = SudokuGen.DIFFICULTIES;
  var LS_SETTINGS = 'sudoku.settings';
  var LS_BEST = 'sudoku.best';
  var LS_SAVE = 'sudoku.save';

  /* ------------------------------------------------------------------ *
   *  Storage helpers (safe when localStorage is unavailable)            *
   * ------------------------------------------------------------------ */
  var store = {
    get: function (k, def) {
      try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; }
      catch (e) { return def; }
    },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ------------------------------------------------------------------ *
   *  State                                                              *
   * ------------------------------------------------------------------ */
  var state = {
    difficulty: 'easy',
    puzzle: null,      // 9x9, 0 = empty (given clues)
    solution: null,    // 9x9 full solution
    values: null,      // 9x9 current player values
    notes: null,       // 9x9 bitmask of pencil marks (bit d-1 = digit d)
    selected: null,    // {r,c} or null
    notesMode: false,
    mistakes: 0,
    hintsUsed: 0,
    undoCount: 0,
    elapsedMs: 0,
    running: false,
    paused: false,
    finished: false,
    gameOver: false,
    limitDisabled: false,   // "continue playing" after 3 mistakes
    history: [],
    redo: [],
    // settings
    showMistakes: true,
    highlightSame: true,
    autoRemoveNotes: true,
    theme: 'light',
    newRecord: false
  };

  var lastTick = Date.now();
  var toastTimer = null;

  /* ------------------------------------------------------------------ *
   *  DOM                                                                *
   * ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }

  var els = {
    board: $('board'),
    boardWrap: $('boardWrap'),
    boardOverlay: $('boardOverlay'),
    btnResume: $('btnResume'),
    diffTabs: $('diffTabs'),
    btnNew: $('btnNew'),
    btnHelp: $('btnHelp'),
    btnSettings: $('btnSettings'),
    diffLabel: $('diffLabel'),
    mistakes: $('mistakes'),
    timer: $('timer'),
    btnPause: $('btnPause'),
    iconPause: $('iconPause'),
    iconPlay: $('iconPlay'),
    btnUndo: $('btnUndo'),
    btnErase: $('btnErase'),
    btnNotes: $('btnNotes'),
    notesBadge: $('notesBadge'),
    btnHint: $('btnHint'),
    numpad: $('numpad'),
    toast: $('toast'),
    overlay: $('overlay'),
    modal: $('modal'),
    confetti: $('confetti')
  };

  var cellEls = [];      // 81 x {root, val, notes:[9 spans]}
  var padButtons = {};   // digit -> button

  function buildBoard() {
    els.board.innerHTML = '';
    cellEls = [];
    for (var r = 0; r < 9; r++) {
      for (var c = 0; c < 9; c++) {
        var root = document.createElement('div');
        root.className = 'cell';
        root.dataset.r = r;
        root.dataset.c = c;

        var notes = document.createElement('div');
        notes.className = 'notes';
        var spans = [];
        for (var d = 1; d <= 9; d++) {
          var s = document.createElement('span');
          s.textContent = d;
          s.style.visibility = 'hidden';
          notes.appendChild(s);
          spans.push(s);
        }
        var val = document.createElement('span');
        val.className = 'val';
        root.appendChild(notes);
        root.appendChild(val);
        els.board.appendChild(root);
        cellEls.push({ root: root, val: val, notesEl: notes, notes: spans });
      }
    }
  }

  function buildNumpad() {
    els.numpad.innerHTML = '';
    padButtons = {};
    var frag = document.createDocumentFragment();
    for (var d = 1; d <= 9; d++) {
      var b = document.createElement('button');
      b.className = 'num';
      b.dataset.digit = d;
      b.setAttribute('aria-label', 'Place ' + d);
      var digit = document.createElement('span');
      digit.className = 'digit';
      digit.textContent = d;
      var count = document.createElement('span');
      count.className = 'count';
      b.appendChild(digit);
      b.appendChild(count);
      frag.appendChild(b);
      padButtons[d] = { btn: b, count: count };
    }
    els.numpad.appendChild(frag);
  }

  /* ------------------------------------------------------------------ *
   *  Small helpers                                                      *
   * ------------------------------------------------------------------ */
  function fmtTime(ms) {
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function toGrid(flat) {
    var g = SudokuGen.emptyGrid();
    for (var r = 0; r < 9; r++) for (var c = 0; c < 9; c++) g[r][c] = flat[r * 9 + c] | 0;
    return g;
  }

  function toFlat(g) {
    var out = [];
    for (var r = 0; r < 9; r++) for (var c = 0; c < 9; c++) out.push(g[r][c]);
    return out;
  }

  function cellValue(r, c) {
    return state.puzzle[r][c] !== 0 ? state.puzzle[r][c] : state.values[r][c];
  }

  function peersOf(r, c) {
    var out = [], i, rr, cc;
    for (i = 0; i < 9; i++) {
      if (i !== c) out.push([r, i]);
      if (i !== r) out.push([i, c]);
    }
    var br = ((r / 3) | 0) * 3, bc = ((c / 3) | 0) * 3;
    for (rr = br; rr < br + 3; rr++) {
      for (cc = bc; cc < bc + 3; cc++) {
        if (rr !== r && cc !== c) out.push([rr, cc]);
      }
    }
    return out;
  }

  function sameBox(r1, c1, r2, c2) {
    return ((r1 / 3) | 0) === ((r2 / 3) | 0) && ((c1 / 3) | 0) === ((c2 / 3) | 0);
  }

  function isSolved() {
    for (var r = 0; r < 9; r++)
      for (var c = 0; c < 9; c++)
        if (cellValue(r, c) !== state.solution[r][c]) return false; // cellValue: given clue OR user digit
    return true;
  }

  function hasEmptyCells() {
    for (var r = 0; r < 9; r++)
      for (var c = 0; c < 9; c++)
        if (cellValue(r, c) === 0) return true;
    return false;
  }

  function hasProgress() {
    if (state.history.length > 0) return true;
    for (var r = 0; r < 9; r++)
      for (var c = 0; c < 9; c++)
        if (state.puzzle[r][c] === 0 && state.values[r][c] !== 0) return true;
    return state.elapsedMs > 1500;
  }

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    requestAnimationFrame(function () { els.toast.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.classList.remove('show');
      setTimeout(function () { els.toast.hidden = true; }, 250);
    }, 2200);
  }

  function animateCell(r, c, anim) {
    var cell = cellEls[r * 9 + c].root;
    cell.classList.remove('pop', 'shake', 'hintflash');
    void cell.offsetWidth; // restart animation
    cell.classList.add(anim);
    setTimeout(function () { cell.classList.remove(anim); }, 500);
  }

  /* ------------------------------------------------------------------ *
   *  Rendering                                                          *
   * ------------------------------------------------------------------ */
  function render() {
    renderBoard();
    renderPads();
    renderInfo();
    renderTools();
    renderTabs();
  }

  function renderBoard() {
    var sel = state.selected;
    var selVal = sel ? cellValue(sel.r, sel.c) : 0;
    var showMistakes = state.showMistakes;

    for (var r = 0; r < 9; r++) {
      for (var c = 0; c < 9; c++) {
        var cell = cellEls[r * 9 + c];
        var given = state.puzzle[r][c] !== 0;
        var v = cellValue(r, c);
        var cls = 'cell';

        if (given) cls += ' given';
        else if (v) cls += ' user';

        if (sel && sel.r === r && sel.c === c) {
          cls += ' selected';
        } else {
          if (sel && (sel.r === r || sel.c === c || sameBox(sel.r, sel.c, r, c))) cls += ' peer';
          if (state.highlightSame && selVal && v === selVal) cls += ' same';
        }
        if (showMistakes && !given && v && v !== state.solution[r][c]) cls += ' wrong';

        cell.root.className = cls;
        cell.val.textContent = v || '';

        cell.notesEl.style.display = (!given && !v) ? '' : 'none';
        var mask = state.notes[r][c];
        for (var d = 1; d <= 9; d++) {
          cell.notes[d - 1].style.visibility = (!given && !v && (mask & (1 << (d - 1)))) ? 'visible' : 'hidden';
        }
      }
    }
  }

  function renderPads() {
    for (var d = 1; d <= 9; d++) {
      var placed = 0;
      for (var r = 0; r < 9; r++)
        for (var c = 0; c < 9; c++)
          if (cellValue(r, c) === d) placed++;
      var remaining = Math.max(0, 9 - placed);
      padButtons[d].count.textContent = remaining > 0 ? remaining : '';
      padButtons[d].btn.classList.toggle('complete', placed >= 9);
      var sel = state.selected;
      padButtons[d].btn.classList.toggle('active', !!(sel && cellValue(sel.r, sel.c) === d));
    }
  }

  function renderInfo() {
    els.diffLabel.textContent = DIFFS[state.difficulty].label;
    if (state.limitDisabled) {
      els.mistakes.textContent = 'Mistakes: ' + state.mistakes;
    } else {
      els.mistakes.textContent = 'Mistakes: ' + state.mistakes + '/3';
    }
    els.mistakes.classList.toggle('danger', !state.limitDisabled && state.mistakes >= 3);
    els.timer.textContent = fmtTime(state.elapsedMs);
  }

  function renderTools() {
    els.btnUndo.disabled = state.history.length === 0 || state.finished || state.gameOver;
    els.btnErase.disabled = state.finished || state.gameOver;
    els.btnNotes.disabled = state.finished || state.gameOver;
    els.btnHint.disabled = state.finished || state.gameOver;
    els.btnNotes.classList.toggle('active', state.notesMode);
    els.notesBadge.textContent = state.notesMode ? 'ON' : 'OFF';
    els.btnPause.disabled = state.finished || state.gameOver;
  }

  function renderTabs() {
    var tabs = els.diffTabs.querySelectorAll('.diff-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].dataset.diff === state.difficulty);
    }
  }

  /* ------------------------------------------------------------------ *
   *  History (undo / redo)                                              *
   * ------------------------------------------------------------------ */
  function pushHistory(entry) {
    state.history.push(entry);
    state.redo.length = 0;
  }

  function applyEntry(e, dir) {
    state.values[e.r][e.c] = dir === 'prev' ? e.prevValue : e.nextValue;
    state.notes[e.r][e.c] = dir === 'prev' ? e.prevNotes : e.nextNotes;
    var extras = e.extras || [];
    for (var i = 0; i < extras.length; i++) {
      var x = extras[i];
      state.notes[x.r][x.c] = dir === 'prev' ? x.prevNotes : x.nextNotes;
    }
  }

  function undo() {
    if (!state.history.length || state.finished || state.gameOver) return;
    var e = state.history.pop();
    applyEntry(e, 'prev');
    state.redo.push(e);
    afterChange();
  }

  function redo() {
    if (!state.redo.length || state.finished || state.gameOver) return;
    var e = state.redo.pop();
    applyEntry(e, 'next');
    state.history.push(e);
    afterChange();
    checkWin();
  }

  /* ------------------------------------------------------------------ *
   *  Core actions                                                       *
   * ------------------------------------------------------------------ */
  function afterChange() {
    render();
    saveGame();
  }

  function selectCell(r, c) {
    if (r === null) { state.selected = null; render(); return; }
    state.selected = { r: r, c: c };
    render();
  }

  function inputDigit(d) {
    if (!state.selected || state.finished || state.gameOver || state.paused) return;
    var r = state.selected.r, c = state.selected.c;
    if (state.puzzle[r][c] !== 0) return; // given cell

    var cur = state.values[r][c];

    // Notes mode: toggle a pencil mark (only on empty cells).
    if (state.notesMode) {
      if (cur !== 0) { showToast('Clear the cell before adding notes'); return; }
      var prevNotes = state.notes[r][c];
      var nm = prevNotes ^ (1 << (d - 1));
      pushHistory({ r: r, c: c, prevValue: cur, prevNotes: prevNotes, nextValue: cur, nextNotes: nm, extras: [] });
      state.notes[r][c] = nm;
      afterChange();
      return;
    }

    // Same digit again => erase (toggle off).
    if (cur === d) {
      pushHistory({ r: r, c: c, prevValue: cur, prevNotes: state.notes[r][c], nextValue: 0, nextNotes: state.notes[r][c], extras: [] });
      state.values[r][c] = 0;
      afterChange();
      return;
    }

    // Place the digit.
    var entry = {
      r: r, c: c,
      prevValue: cur, prevNotes: state.notes[r][c],
      nextValue: d, nextNotes: 0,
      extras: []
    };

    if (state.autoRemoveNotes) {
      var bit = 1 << (d - 1);
      var peers = peersOf(r, c);
      for (var i = 0; i < peers.length; i++) {
        var pr = peers[i][0], pc = peers[i][1];
        if (state.notes[pr][pc] & bit) {
          entry.extras.push({ r: pr, c: pc, prevNotes: state.notes[pr][pc], nextNotes: state.notes[pr][pc] & ~bit });
          state.notes[pr][pc] &= ~bit;
        }
      }
    }

    state.values[r][c] = d;
    state.notes[r][c] = 0;
    pushHistory(entry);
    state.undoCount++;

    var correct = state.solution[r][c] === d;
    if (correct) {
      animateCell(r, c, 'pop');
    } else {
      state.mistakes++;
      animateCell(r, c, 'shake');
      if (!state.limitDisabled && state.mistakes >= 3) {
        afterChange();
        triggerGameOver();
        return;
      }
    }

    afterChange();

    if (correct) {
      checkWin();
    } else if (!hasEmptyCells() && !isSolved()) {
      showToast('Almost there — but something is wrong. Check your entries!');
    }
  }

  function erase() {
    if (!state.selected || state.finished || state.gameOver || state.paused) return;
    var r = state.selected.r, c = state.selected.c;
    if (state.puzzle[r][c] !== 0) return;
    var v = state.values[r][c], n = state.notes[r][c];
    if (!v && !n) return;
    pushHistory({ r: r, c: c, prevValue: v, prevNotes: n, nextValue: 0, nextNotes: 0, extras: [] });
    state.values[r][c] = 0;
    state.notes[r][c] = 0;
    afterChange();
  }

  function hint() {
    if (state.finished || state.gameOver || state.paused) return;

    var target = null;
    var sel = state.selected;
    if (sel && state.puzzle[sel.r][sel.c] === 0 &&
        state.values[sel.r][sel.c] !== state.solution[sel.r][sel.c]) {
      target = { r: sel.r, c: sel.c };
    } else {
      var candidates = [];
      for (var r = 0; r < 9; r++)
        for (var c = 0; c < 9; c++)
          if (state.puzzle[r][c] === 0 && state.values[r][c] !== state.solution[r][c])
            candidates.push({ r: r, c: c });
      if (!candidates.length) { showToast('Nothing left to reveal!'); return; }
      target = candidates[Math.floor(Math.random() * candidates.length)];
    }

    var r2 = target.r, c2 = target.c;
    var d = state.solution[r2][c2];
    var entry = {
      r: r2, c: c2,
      prevValue: state.values[r2][c2], prevNotes: state.notes[r2][c2],
      nextValue: d, nextNotes: 0,
      extras: []
    };
    var bit = 1 << (d - 1);
    var peers = peersOf(r2, c2);
    for (var i = 0; i < peers.length; i++) {
      var pr = peers[i][0], pc = peers[i][1];
      if (state.notes[pr][pc] & bit) {
        entry.extras.push({ r: pr, c: pc, prevNotes: state.notes[pr][pc], nextNotes: state.notes[pr][pc] & ~bit });
        state.notes[pr][pc] &= ~bit;
      }
    }
    state.values[r2][c2] = d;
    state.notes[r2][c2] = 0;
    pushHistory(entry);
    state.hintsUsed++;

    state.selected = { r: r2, c: c2 };
    animateCell(r2, c2, 'hintflash');
    afterChange();
    checkWin();
  }

  function toggleNotes() {
    if (state.finished || state.gameOver) return;
    state.notesMode = !state.notesMode;
    renderTools();
  }

  /* ------------------------------------------------------------------ *
   *  Game flow                                                          *
   * ------------------------------------------------------------------ */
  function newGame(difficulty) {
    var gen = SudokuGen.generatePuzzle(difficulty);
    state.difficulty = difficulty;
    state.puzzle = gen.puzzle;
    state.solution = gen.solution;
    state.values = SudokuGen.emptyGrid();
    state.notes = SudokuGen.emptyGrid();
    state.selected = null;
    state.notesMode = false;
    state.mistakes = 0;
    state.hintsUsed = 0;
    state.undoCount = 0;
    state.elapsedMs = 0;
    state.paused = false;
    state.finished = false;
    state.gameOver = false;
    state.limitDisabled = false;
    state.history = [];
    state.redo = [];
    state.running = true;
    lastTick = Date.now();

    hidePauseOverlay();
    hideModal();
    buildBoard();
    render();
    saveGame();
  }

  function restartPuzzle() {
    state.values = SudokuGen.emptyGrid();
    state.notes = SudokuGen.emptyGrid();
    state.selected = null;
    state.notesMode = false;
    state.mistakes = 0;
    state.hintsUsed = 0;
    state.undoCount = 0;
    state.elapsedMs = 0;
    state.paused = false;
    state.finished = false;
    state.gameOver = false;
    state.limitDisabled = false;
    state.history = [];
    state.redo = [];
    state.running = true;
    lastTick = Date.now();
    hidePauseOverlay();
    hideModal();
    render();
    saveGame();
  }

  function checkWin() {
    if (!isSolved()) return;
    state.finished = true;
    state.running = false;
    state.paused = false;
    hidePauseOverlay();
    updateBest();
    store.del(LS_SAVE);
    render();
    // Celebration: modal first (guaranteed), confetti wrapped so a canvas
    // failure can never suppress it; second wave for a bigger effect.
    setTimeout(function () {
      showWinModal();
      try { confettiBurst(); } catch (e) {}
      setTimeout(function () { try { confettiBurst(); } catch (e) {} }, 900);
    }, 500);
  }

  function triggerGameOver() {
    state.gameOver = true;
    state.running = false;
    render();
    showGameOverModal();
  }

  function updateBest() {
    var best = store.get(LS_BEST, {});
    var cur = best[state.difficulty];
    state.newRecord = !cur || state.elapsedMs < cur;
    if (state.newRecord) {
      best[state.difficulty] = state.elapsedMs;
      store.set(LS_BEST, best);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Persistence                                                        *
   * ------------------------------------------------------------------ */
  function saveGame() {
    if (!state.puzzle || state.finished) return;
    store.set(LS_SAVE, {
      difficulty: state.difficulty,
      puzzle: toFlat(state.puzzle),
      solution: toFlat(state.solution),
      values: toFlat(state.values),
      notes: toFlat(state.notes),
      mistakes: state.mistakes,
      hintsUsed: state.hintsUsed,
      undoCount: state.undoCount,
      elapsedMs: state.elapsedMs,
      limitDisabled: state.limitDisabled,
      gameOver: state.gameOver,
      savedAt: Date.now()
    });
  }

  function tryRestore() {
    var s = store.get(LS_SAVE, null);
    if (!s || !Array.isArray(s.values) || s.values.length !== 81) return false;
    if (!Array.isArray(s.puzzle) || s.puzzle.length !== 81) return false;
    if (!Array.isArray(s.solution) || s.solution.length !== 81) return false;
    if (!Array.isArray(s.notes) || s.notes.length !== 81) return false;
    if (!DIFFS[s.difficulty]) return false;

    state.difficulty = s.difficulty;
    state.puzzle = toGrid(s.puzzle);
    state.solution = toGrid(s.solution);
    state.values = toGrid(s.values);
    state.notes = toGrid(s.notes);
    state.mistakes = s.mistakes | 0;
    state.hintsUsed = s.hintsUsed | 0;
    state.undoCount = s.undoCount | 0;
    state.elapsedMs = s.elapsedMs | 0;
    state.limitDisabled = !!s.limitDisabled;
    state.gameOver = !!s.gameOver;
    state.finished = false;
    state.paused = false;
    state.selected = null;
    state.notesMode = false;
    state.history = [];
    state.redo = [];
    state.running = !state.gameOver;
    lastTick = Date.now();
    return true;
  }

  function loadSettings() {
    var s = store.get(LS_SETTINGS, {});
    state.showMistakes = s.showMistakes !== false;
    state.highlightSame = s.highlightSame !== false;
    state.autoRemoveNotes = s.autoRemoveNotes !== false;
    state.theme = s.theme === 'dark' ? 'dark' : 'light';
    document.body.classList.toggle('dark', state.theme === 'dark');
  }

  function saveSettings() {
    store.set(LS_SETTINGS, {
      showMistakes: state.showMistakes,
      highlightSame: state.highlightSame,
      autoRemoveNotes: state.autoRemoveNotes,
      theme: state.theme
    });
  }

  /* ------------------------------------------------------------------ *
   *  Timer                                                              *
   * ------------------------------------------------------------------ */
  setInterval(function () {
    var now = Date.now();
    var active = state.running && !state.paused && !state.finished &&
                 !state.gameOver && !document.hidden;
    if (active) {
      state.elapsedMs += now - lastTick;
      els.timer.textContent = fmtTime(state.elapsedMs);
    }
    lastTick = now;
  }, 500);

  function togglePause() {
    if (state.finished || state.gameOver) return;
    if (state.paused) resumeGame();
    else pauseGame();
  }

  function pauseGame() {
    if (state.paused || state.finished || state.gameOver) return;
    state.paused = true;
    els.boardOverlay.hidden = false;
    els.iconPause.classList.add('hidden');
    els.iconPlay.classList.remove('hidden');
    els.boardWrap.classList.add('paused');
    saveGame();
  }

  function resumeGame() {
    if (!state.paused) return;
    state.paused = false;
    lastTick = Date.now();
    els.boardOverlay.hidden = true;
    els.iconPause.classList.remove('hidden');
    els.iconPlay.classList.add('hidden');
    els.boardWrap.classList.remove('paused');
  }

  function hidePauseOverlay() {
    state.paused = false;
    els.boardOverlay.hidden = true;
    els.iconPause.classList.remove('hidden');
    els.iconPlay.classList.add('hidden');
    els.boardWrap.classList.remove('paused');
  }

  /* ------------------------------------------------------------------ *
   *  Modals                                                             *
   * ------------------------------------------------------------------ */
  var modalTimer = null;

  function showModal(html) {
    if (modalTimer) { clearTimeout(modalTimer); modalTimer = null; }
    els.modal.innerHTML = html;
    els.overlay.hidden = false;
    requestAnimationFrame(function () { els.overlay.classList.add('show'); });
  }

  function hideModal() {
    els.overlay.classList.remove('show');
    if (modalTimer) clearTimeout(modalTimer);
    modalTimer = setTimeout(function () {
      els.overlay.hidden = true;
      els.modal.innerHTML = '';
    }, 160);
  }

  function modalOpen() { return !els.overlay.hidden; }

  function stars(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += '★';
    return s;
  }

  function showWinModal() {
    var best = store.get(LS_BEST, {})[state.difficulty];
    showModal(
      '<div class="win-emoji">🏆</div>' +
      '<h2 class="modal-title">Puzzle solved!</h2>' +
      '<p class="modal-sub">You completed this ' + DIFFS[state.difficulty].label + ' puzzle' + stars(DIFFS[state.difficulty].stars) + '</p>' +
      '<div class="stats">' +
        '<div class="stat"><span class="stat-label">Time</span><b>' + fmtTime(state.elapsedMs) + '</b>' +
          (state.newRecord ? '<span class="record">New record!</span>' : '') + '</div>' +
        '<div class="stat"><span class="stat-label">Best time</span><b>' + (best ? fmtTime(best) : '—') + '</b></div>' +
        '<div class="stat"><span class="stat-label">Difficulty</span><b>' + DIFFS[state.difficulty].label + '</b></div>' +
        '<div class="stat"><span class="stat-label">Hints used</span><b>' + state.hintsUsed + '</b></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-primary" data-action="new-same">New game</button>' +
      '</div>'
    );
  }

  function showGameOverModal() {
    showModal(
      '<div class="win-emoji sad">💔</div>' +
      '<h2 class="modal-title">Out of luck!</h2>' +
      '<p class="modal-sub">You\'ve made 3 mistakes. You can start a new game, or continue this one without the mistake limit.</p>' +
      '<div class="modal-actions two">' +
        '<button class="btn btn-secondary" data-action="continue-game">Continue playing</button>' +
        '<button class="btn btn-primary" data-action="new-same">New game</button>' +
      '</div>'
    );
  }

  function confirmNewGame(difficulty) {
    showModal(
      '<h2 class="modal-title">Start a new game?</h2>' +
      '<p class="modal-sub">You haven\'t finished this puzzle. Starting a new ' +
        DIFFS[difficulty].label + ' game will erase your current progress.</p>' +
      '<div class="modal-actions two">' +
        '<button class="btn btn-secondary" data-action="cancel">Cancel</button>' +
        '<button class="btn btn-primary" data-action="confirm-new" data-diff="' + difficulty + '">New game</button>' +
      '</div>'
    );
  }

  function showHelpModal() {
    showModal(
      '<div class="modal-head">' +
        '<h2 class="modal-title">How to play Sudoku</h2>' +
        '<button class="modal-close" data-action="close" aria-label="Close">×</button>' +
      '</div>' +
      '<div class="modal-body help">' +
        '<p>Sudoku is played on a 9×9 grid divided into nine 3×3 boxes. Fill the grid so that:</p>' +
        '<ul>' +
          '<li>Each <b>row</b> contains the digits 1–9, with no repeats.</li>' +
          '<li>Each <b>column</b> contains the digits 1–9, with no repeats.</li>' +
          '<li>Each <b>3×3 box</b> contains the digits 1–9, with no repeats.</li>' +
        '</ul>' +
        '<p><b>Notes</b> let you jot possible digits into a cell (small numbers) — great for harder puzzles. Placing a digit automatically clears matching notes in its row, column and box.</p>' +
        '<p><b>Mistakes:</b> an incorrect digit counts as a mistake (3 mistakes ends the game — but you can continue without the limit). <b>Hint</b> reveals the correct digit for the selected cell.</p>' +
        '<h3>Keyboard shortcuts</h3>' +
        '<table class="keys">' +
          '<tr><td><kbd>←</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>→</kbd></td><td>Move around the board</td></tr>' +
          '<tr><td><kbd>1</kbd>–<kbd>9</kbd></td><td>Place a digit (or add a note in Notes mode)</td></tr>' +
          '<tr><td><kbd>Backspace</kbd> / <kbd>Delete</kbd></td><td>Erase the cell</td></tr>' +
          '<tr><td><kbd>N</kbd></td><td>Toggle Notes mode</td></tr>' +
          '<tr><td><kbd>H</kbd></td><td>Hint</td></tr>' +
          '<tr><td><kbd>P</kbd></td><td>Pause / resume</td></tr>' +
          '<tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>Undo / redo</td></tr>' +
        '</table>' +
      '</div>'
    );
  }

  function showSettingsModal() {
    showModal(
      '<div class="modal-head">' +
        '<h2 class="modal-title">Settings</h2>' +
        '<button class="modal-close" data-action="close" aria-label="Close">×</button>' +
      '</div>' +
      '<div class="modal-body settings">' +
        '<label class="switch-row"><span>Show mistakes</span>' +
          '<span class="switch"><input type="checkbox" id="setMistakes"' + (state.showMistakes ? ' checked' : '') + '><i></i></span></label>' +
        '<label class="switch-row"><span>Highlight identical numbers</span>' +
          '<span class="switch"><input type="checkbox" id="setHighlights"' + (state.highlightSame ? ' checked' : '') + '><i></i></span></label>' +
        '<label class="switch-row"><span>Auto-remove notes</span>' +
          '<span class="switch"><input type="checkbox" id="setAutoNotes"' + (state.autoRemoveNotes ? ' checked' : '') + '><i></i></span></label>' +
        '<label class="switch-row"><span>Dark theme</span>' +
          '<span class="switch"><input type="checkbox" id="setTheme"' + (state.theme === 'dark' ? ' checked' : '') + '><i></i></span></label>' +
        '<div class="settings-actions">' +
          '<button class="btn btn-secondary" data-action="restart">Restart this puzzle</button>' +
          '<button class="btn btn-secondary" data-action="reset-best">Reset best times</button>' +
        '</div>' +
      '</div>'
    );
  }

  /* Modal button + switch handling (event delegation). */
  els.modal.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.dataset.action;
    switch (action) {
      case 'close':
        hideModal();
        break;
      case 'cancel':
        hideModal();
        break;
      case 'new-same':
        newGame(state.difficulty);
        break;
      case 'confirm-new':
        newGame(btn.dataset.diff || state.difficulty);
        break;
      case 'continue-game':
        state.limitDisabled = true;
        state.gameOver = false;
        state.running = true;
        lastTick = Date.now();
        hideModal();
        render();
        saveGame();
        break;
      case 'restart':
        restartPuzzle();
        break;
      case 'reset-best':
        store.del(LS_BEST);
        hideModal();
        showToast('Best times cleared');
        break;
    }
  });

  els.modal.addEventListener('change', function (e) {
    var id = e.target.id;
    if (id === 'setMistakes') { state.showMistakes = e.target.checked; saveSettings(); render(); }
    if (id === 'setHighlights') { state.highlightSame = e.target.checked; saveSettings(); render(); }
    if (id === 'setAutoNotes') { state.autoRemoveNotes = e.target.checked; saveSettings(); }
    if (id === 'setTheme') {
      state.theme = e.target.checked ? 'dark' : 'light';
      document.body.classList.toggle('dark', state.theme === 'dark');
      saveSettings();
    }
  });

  /* ------------------------------------------------------------------ *
   *  Confetti                                                           *
   * ------------------------------------------------------------------ */
  var confettiRAF = null;

  function confettiBurst() {
    var canvas = els.confetti;
    var ctx = canvas.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.display = 'block';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var colors = ['#2f8de4', '#f6b93b', '#e5484d', '#2fbf71', '#9b5de5', '#f15bb5', '#ffd166'];
    var parts = [];
    for (var i = 0; i < 220; i++) {
      parts.push({
        x: Math.random() * window.innerWidth,
        y: -30 - Math.random() * window.innerHeight * 0.5,
        w: 5 + Math.random() * 7,
        h: 8 + Math.random() * 9,
        vx: (Math.random() - 0.5) * 3,
        vy: 1.6 + Math.random() * 3.4,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        color: colors[(Math.random() * colors.length) | 0]
      });
    }

    var endAt = performance.now() + 4200;

    function step(t) {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.035; p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      parts = parts.filter(function (p) { return p.y < window.innerHeight + 40; });
      if (t < endAt && parts.length) {
        confettiRAF = requestAnimationFrame(step);
      } else {
        confettiRAF = null;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        canvas.style.display = 'none';
      }
    }
    if (!confettiRAF) confettiRAF = requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------------ *
   *  Events                                                             *
   * ------------------------------------------------------------------ */
  els.board.addEventListener('pointerdown', function (e) {
    if (state.paused) return;
    var cell = e.target.closest('.cell');
    if (!cell) return;
    e.preventDefault();
    selectCell(+cell.dataset.r, +cell.dataset.c);
  });

  els.numpad.addEventListener('click', function (e) {
    var btn = e.target.closest('.num');
    if (btn) inputDigit(+btn.dataset.digit);
  });

  els.diffTabs.addEventListener('click', function (e) {
    var tab = e.target.closest('.diff-tab');
    if (!tab) return;
    startWithConfirm(tab.dataset.diff);
  });

  function startWithConfirm(difficulty) {
    if (modalOpen()) return;
    if (state.puzzle && !state.finished && hasProgress()) confirmNewGame(difficulty);
    else newGame(difficulty);
  }

  els.btnNew.addEventListener('click', function () { startWithConfirm(state.difficulty); });
  els.btnHelp.addEventListener('click', showHelpModal);
  els.btnSettings.addEventListener('click', showSettingsModal);
  els.btnPause.addEventListener('click', togglePause);
  els.btnResume.addEventListener('click', resumeGame);
  els.btnUndo.addEventListener('click', undo);
  els.btnErase.addEventListener('click', erase);
  els.btnNotes.addEventListener('click', toggleNotes);
  els.btnHint.addEventListener('click', hint);

  document.addEventListener('keydown', function (e) {
    if (modalOpen()) {
      if (e.key === 'Escape') hideModal();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      var k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if (k === 'y') { e.preventDefault(); redo(); }
      return;
    }
    if (e.key >= '1' && e.key <= '9') { inputDigit(+e.key); e.preventDefault(); return; }
    switch (e.key) {
      case 'Backspace': case 'Delete': case '0':
        erase(); e.preventDefault(); break;
      case 'ArrowUp': case 'w': case 'W':
        moveSel(-1, 0); e.preventDefault(); break;
      case 'ArrowDown': case 's': case 'S':
        moveSel(1, 0); e.preventDefault(); break;
      case 'ArrowLeft': case 'a': case 'A':
        moveSel(0, -1); e.preventDefault(); break;
      case 'ArrowRight': case 'd': case 'D':
        moveSel(0, 1); e.preventDefault(); break;
      case 'n': case 'N': toggleNotes(); break;
      case 'h': case 'H': hint(); break;
      case 'p': case 'P': togglePause(); break;
    }
  });

  function moveSel(dr, dc) {
    if (!state.selected) { selectCell(4, 4); return; }
    var r = Math.min(8, Math.max(0, state.selected.r + dr));
    var c = Math.min(8, Math.max(0, state.selected.c + dc));
    selectCell(r, c);
  }

  // Freeze the clock when the tab is hidden; persist progress.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) saveGame();
    else lastTick = Date.now();
  });
  window.addEventListener('beforeunload', saveGame);

  /* ------------------------------------------------------------------ *
   *  Boot                                                               *
   * ------------------------------------------------------------------ */
  function boot() {
    loadSettings();
    buildNumpad();
    var restored = tryRestore();
    if (!restored) {
      newGame('easy');
    } else {
      buildBoard();
      if (state.gameOver) showGameOverModal();
      render();
    }
  }

  boot();

  /* Debug / test hook (harmless in production). */
  window.__sudoku = {
    state: state,
    selectCell: selectCell,
    inputDigit: inputDigit,
    erase: erase,
    undo: undo,
    redo: redo,
    hint: hint,
    toggleNotes: toggleNotes,
    togglePause: togglePause,
    newGame: newGame,
    checkWin: checkWin
  };
})();
