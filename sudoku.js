/*
 * Sudoku generator & solver (9x9) — works in the browser and in Node.
 *
 * - generateSolvedGrid(): random full solution (random diagonal boxes + randomized backtracking)
 * - generatePuzzle(difficulty): digs holes with 180° rotational symmetry,
 *   guaranteeing a UNIQUE solution via a solution-counting solver.
 * - countSolutions(): counts solutions up to a limit (used for uniqueness checks).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SudokuGen = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DIFFICULTIES = {
    easy:   { label: 'Easy',   clues: 40, stars: 1 },
    medium: { label: 'Medium', clues: 32, stars: 2 },
    hard:   { label: 'Hard',   clues: 28, stars: 3 },
    expert: { label: 'Expert', clues: 24, stars: 4 },
    evil:   { label: 'Evil',   clues: 21, stars: 5 }
  };

  function emptyGrid() {
    return Array.from({ length: 9 }, function () { return new Array(9).fill(0); });
  }

  function cloneGrid(g) {
    return g.map(function (row) { return row.slice(); });
  }

  function shuffleInPlace(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor((rng ? rng() : Math.random()) * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* Bitmask bookkeeping: bit (d-1) set => digit d used in that row/col/box. */
  function computeMasks(grid) {
    var rows = new Array(9).fill(0);
    var cols = new Array(9).fill(0);
    var boxes = new Array(9).fill(0);
    for (var r = 0; r < 9; r++) {
      for (var c = 0; c < 9; c++) {
        var v = grid[r][c];
        if (v) {
          var b = 1 << (v - 1);
          var box = ((r / 3) | 0) * 3 + ((c / 3) | 0);
          rows[r] |= b; cols[c] |= b; boxes[box] |= b;
        }
      }
    }
    return { rows: rows, cols: cols, boxes: boxes };
  }

  /* Solver that finds the FIRST solution (mutates `grid` in place). */
  function solve(grid, rng) {
    var m = computeMasks(grid);
    return solveRec(grid, m.rows, m.cols, m.boxes, rng);
  }

  function solveRec(grid, rows, cols, boxes, rng) {
    var br = -1, bc = -1, bestCands = 0, bestCount = 10;
    for (var r = 0; r < 9; r++) {
      for (var c = 0; c < 9; c++) {
        if (grid[r][c]) continue;
        var used = rows[r] | cols[c] | boxes[((r / 3) | 0) * 3 + ((c / 3) | 0)];
        var count = 0, cands = 0;
        for (var d = 0; d < 9; d++) {
          if (!(used & (1 << d))) { count++; cands |= 1 << d; }
        }
        if (count === 0) return false;
        if (count < bestCount) { bestCount = count; br = r; bc = c; bestCands = cands; }
      }
    }
    if (br === -1) return true; // no empty cells left => solved

    var box = ((br / 3) | 0) * 3 + ((bc / 3) | 0);
    var digits = [];
    for (var d2 = 0; d2 < 9; d2++) if (bestCands & (1 << d2)) digits.push(d2 + 1);
    if (rng) shuffleInPlace(digits, rng);

    for (var i = 0; i < digits.length; i++) {
      var dig = digits[i], b = 1 << (dig - 1);
      grid[br][bc] = dig; rows[br] |= b; cols[bc] |= b; boxes[box] |= b;
      if (solveRec(grid, rows, cols, boxes, rng)) return true;
      grid[br][bc] = 0; rows[br] &= ~b; cols[bc] &= ~b; boxes[box] &= ~b;
    }
    return false;
  }

  /* Counts solutions of `grid`, stopping early once `limit` is reached. */
  function countSolutions(grid, limit) {
    if (!limit) limit = 2;
    var g = cloneGrid(grid);
    var m = computeMasks(g);
    var count = 0;

    (function rec() {
      var br = -1, bc = -1, bestCands = 0, bestCount = 10;
      for (var r = 0; r < 9; r++) {
        for (var c = 0; c < 9; c++) {
          if (g[r][c]) continue;
          var used = m.rows[r] | m.cols[c] | m.boxes[((r / 3) | 0) * 3 + ((c / 3) | 0)];
          var cnt = 0, cands = 0;
          for (var d = 0; d < 9; d++) {
            if (!(used & (1 << d))) { cnt++; cands |= 1 << d; }
          }
          if (cnt === 0) return; // dead end
          if (cnt < bestCount) { bestCount = cnt; br = r; bc = c; bestCands = cands; }
        }
      }
      if (br === -1) { count++; return; } // found a complete solution

      var box = ((br / 3) | 0) * 3 + ((bc / 3) | 0);
      for (var d2 = 0; d2 < 9; d2++) {
        if (!(bestCands & (1 << d2))) continue;
        var b = 1 << d2;
        g[br][bc] = d2 + 1; m.rows[br] |= b; m.cols[bc] |= b; m.boxes[box] |= b;
        rec();
        g[br][bc] = 0; m.rows[br] &= ~b; m.cols[bc] &= ~b; m.boxes[box] &= ~b;
        if (count >= limit) return;
      }
    })();

    return count;
  }

  /* Random complete solution. */
  function generateSolvedGrid(rng) {
    var grid = emptyGrid();
    [0, 4, 8].forEach(function (box) {
      var digits = shuffleInPlace([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
      var r0 = ((box / 3) | 0) * 3, c0 = (box % 3) * 3, k = 0;
      for (var r = r0; r < r0 + 3; r++) {
        for (var c = c0; c < c0 + 3; c++) grid[r][c] = digits[k++];
      }
    });
    if (!solve(grid, rng)) throw new Error('Failed to generate a solved grid');
    return grid;
  }

  /*
   * Generates a puzzle with a unique solution for the given difficulty.
   * Pass 1 removes 180°-symmetric cell pairs; pass 2 removes single cells
   * if the pair pass alone can't reach the target clue count.
   */
  function generatePuzzle(difficulty, rng) {
    var conf = DIFFICULTIES[difficulty] || DIFFICULTIES.medium;
    var target = conf.clues;
    var solution = generateSolvedGrid(rng);
    var puzzle = cloneGrid(solution);
    var clues = 81;

    var cells = [];
    for (var r = 0; r < 9; r++) for (var c = 0; c < 9; c++) cells.push([r, c]);

    // Pass 1: symmetric pairs (includes the single center cell).
    var pairs = [];
    var seen = new Set();
    cells.forEach(function (rc) {
      var r = rc[0], c = rc[1];
      var i = r * 9 + c;
      var j = (8 - r) * 9 + (8 - c);
      if (i === j) {
        pairs.push([[r, c]]);
      } else if (!seen.has(i)) {
        seen.add(i);
        pairs.push([[r, c], [8 - r, 8 - c]]);
      }
    });
    shuffleInPlace(pairs, rng);

    for (var p = 0; p < pairs.length; p++) {
      if (clues <= target) break;
      var pair = pairs[p];
      var backup = pair.map(function (rc) { return puzzle[rc[0]][rc[1]]; });
      if (backup.every(function (v) { return v === 0; })) continue;
      pair.forEach(function (rc) { puzzle[rc[0]][rc[1]] = 0; });
      if (countSolutions(puzzle, 2) === 1) {
        clues -= backup.filter(function (v) { return v !== 0; }).length;
      } else {
        pair.forEach(function (rc, i) { puzzle[rc[0]][rc[1]] = backup[i]; });
      }
    }

    // Pass 2: single cells, only if still above the target.
    if (clues > target) {
      var rest = cells.filter(function (rc) { return puzzle[rc[0]][rc[1]] !== 0; });
      shuffleInPlace(rest, rng);
      for (var i2 = 0; i2 < rest.length; i2++) {
        if (clues <= target) break;
        var r2 = rest[i2][0], c2 = rest[i2][1];
        var backup2 = puzzle[r2][c2];
        puzzle[r2][c2] = 0;
        if (countSolutions(puzzle, 2) === 1) clues--;
        else puzzle[r2][c2] = backup2;
      }
    }

    return { puzzle: puzzle, solution: solution, clues: clues, difficulty: difficulty };
  }

  return {
    DIFFICULTIES: DIFFICULTIES,
    emptyGrid: emptyGrid,
    cloneGrid: cloneGrid,
    solve: solve,
    countSolutions: countSolutions,
    generateSolvedGrid: generateSolvedGrid,
    generatePuzzle: generatePuzzle
  };
});
