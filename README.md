# Sudoku — Web Game

A free classic Sudoku web game inspired by [sudoku.com](https://sudoku.com/), built with vanilla HTML/CSS/JavaScript — no dependencies, no build step.

## Run it

Open `index.html` directly in any browser, or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Features

- **Five difficulty levels** — Easy, Medium, Hard, Expert, Evil (clue counts: 40 / 32 / 28 / 24 / ≤21)
- **Guaranteed-unique puzzles** — generated at runtime with 180° rotational hole symmetry, validated by a solution-counting solver
- **Pencil-mark notes** — small digit grid per cell; placing a digit auto-clears matching notes in its row, column and box
- **Mistake tracking** — 3 mistakes ends the game (with a "continue without limit" option, like the app)
- **Undo / redo** with full atomic history (placing a digit + its note cleanup undo together)
- **Hints** — reveals the correct digit for the selected (or a random unsolved) cell
- **Highlighting** — selected cell, row/column/box peers, identical numbers, and wrong entries (toggleable)
- **Timer & pause** — clock freezes when the tab is hidden; board blurs while paused
- **Number pad** with remaining-count per digit; completed digits fade out
- **Win celebration** — confetti, stats, and per-difficulty best times (`localStorage`)
- **Auto-save** — the game in progress is restored after a reload
- **Light / dark theme**, keyboard support, responsive layout (mobile-friendly)

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `← ↑ ↓ →` / `WASD` | Move around the board |
| `1`–`9` | Place digit / toggle note (Notes mode) |
| `Backspace` / `Delete` / `0` | Erase cell |
| `N` | Toggle Notes mode |
| `H` | Hint |
| `P` | Pause / resume |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure, toolbar icons, modals host |
| `style.css` | sudoku.com-inspired theme (light + dark, responsive) |
| `sudoku.js` | Generator & solver (bitmask backtracking, uniqueness checks) |
| `app.js` | Game state, input handling, rendering, timer, modals, confetti |
| `test/smoke.test.js` | Node smoke test (runs the game against a minimal DOM shim) |

## Tests

```bash
node test/smoke.test.js   # 36 assertions over the full game flow
node /tmp/sudoku_test.js  # optional: generator validity/uniqueness suite
```
