export const LIFE_ROWS = 4;
export const LIFE_DESKTOP_COLS = 20;
export const LIFE_MOBILE_COLS = 12;
export const LIFE_DULL_CYCLE_MAX_PERIOD = 2;

export type CellCoord = readonly [col: number, row: number];
export type LifePattern = readonly CellCoord[];

export interface PatternPlacement {
  readonly name: string;
  readonly pattern: LifePattern;
  readonly col: number;
  readonly row: number;
}

/**
 * Shifts a pattern so its minimum column and row sit at (0, 0).
 */
export function normalizePattern(pattern: LifePattern): LifePattern {
  if (pattern.length === 0) return [];
  let minCol = Infinity;
  let minRow = Infinity;
  for (const [col, row] of pattern) {
    if (col < minCol) minCol = col;
    if (row < minRow) minRow = row;
  }
  return pattern.map(([col, row]) => [col - minCol, row - minRow] as const);
}

/**
 * Mirrors a pattern horizontally (left <-> right) and normalizes its origin.
 */
export function flipPatternX(pattern: LifePattern): LifePattern {
  if (pattern.length === 0) return [];
  let maxCol = -Infinity;
  for (const [col] of pattern) {
    if (col > maxCol) maxCol = col;
  }
  return normalizePattern(pattern.map(([col, row]) => [maxCol - col, row] as const));
}

/**
 * Mirrors a pattern vertically (top <-> bottom) and normalizes its origin.
 */
export function flipPatternY(pattern: LifePattern): LifePattern {
  if (pattern.length === 0) return [];
  let maxRow = -Infinity;
  for (const [, row] of pattern) {
    if (row > maxRow) maxRow = row;
  }
  return normalizePattern(pattern.map(([col, row]) => [col, maxRow - row] as const));
}

/**
 * Rotates a pattern 90 degrees clockwise and normalizes its origin.
 */
export function rotatePattern90(pattern: LifePattern): LifePattern {
  return normalizePattern(pattern.map(([col, row]) => [-row, col] as const));
}

/**
 * Places a pattern onto a column-major 4xN board using toroidal wrapping.
 */
export function placePattern(
  board: Uint8Array,
  cols: number,
  pattern: LifePattern,
  originCol: number,
  originRow: number,
): void {
  for (const [dc, dr] of pattern) {
    const col = (((originCol + dc) % cols) + cols) % cols;
    const row = (((originRow + dr) % LIFE_ROWS) + LIFE_ROWS) % LIFE_ROWS;
    board[col * LIFE_ROWS + row] = 1;
  }
}

/*
 * Native 4-row torus patterns.
 *
 * On a 4-row vertically wrapping torus, classic planar toad, beacon, and glider
 * collide with their own images across the row 0 / row 3 seam and break or die
 * within a few generations. These native patterns fill the same roles cleanly:
 * - BLINKER: period-2 oscillator (replaces beacon/toad's p2 beat).
 * - TORUS_CROWN: 4-cell period-8 oscillator native to a 4-row torus.
 * - TORUS_GLIDER: 6-cell period-2, dx=+2 (speed c) horizontal torus spaceship.
 */
export const BLINKER: LifePattern = [
  [0, 0],
  [0, 1],
  [0, 2],
];

export const TORUS_CROWN: LifePattern = [
  [0, 0],
  [1, 1],
  [1, 2],
  [2, 0],
];

export const TORUS_GLIDER: LifePattern = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
  [1, 2],
  [1, 3],
];

/* Classic planar reference patterns (verified in tests to break/die on a 4-row torus). */
export const CLASSIC_TOAD: LifePattern = [
  [1, 0],
  [2, 0],
  [3, 0],
  [0, 1],
  [1, 1],
  [2, 1],
];

export const CLASSIC_BEACON: LifePattern = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [2, 2],
  [3, 2],
  [2, 3],
  [3, 3],
];

export const CLASSIC_BEACON_OPEN: LifePattern = [
  [0, 0],
  [1, 0],
  [0, 1],
  [3, 2],
  [2, 3],
  [3, 3],
];

export const CLASSIC_GLIDER: LifePattern = [
  [1, 0],
  [2, 1],
  [0, 2],
  [1, 2],
  [2, 2],
];

/**
 * Desktop 20x4 arrangement (26 live cells, zero overlap, >= 1 empty gap column
 * between every piece): 2 torus crowns, 2 vertical blinkers, and 2 opposing
 * torus gliders. Collides richly through t=36, then settles at t=37 into a
 * live period-20 rightward-cruising spaceship that visits all 80 cells.
 */
export const DESKTOP_ARRANGEMENT: readonly PatternPlacement[] = [
  { name: "torus-crown", pattern: TORUS_CROWN, col: 0, row: 0 },
  { name: "torus-glider-right", pattern: TORUS_GLIDER, col: 4, row: 3 },
  { name: "blinker-vertical", pattern: BLINKER, col: 7, row: 1 },
  { name: "torus-crown-flipped", pattern: flipPatternY(TORUS_CROWN), col: 10, row: 3 },
  { name: "torus-glider-left", pattern: flipPatternX(TORUS_GLIDER), col: 14, row: 3 },
  { name: "blinker-vertical", pattern: BLINKER, col: 18, row: 1 },
];

/**
 * Mobile 12x4 arrangement (13 live cells, zero overlap, >= 1 empty gap column
 * between every piece): 1 torus crown, 1 rightward torus glider, and 1
 * horizontal blinker. Collides through t=24, then settles at t=25 into a live
 * period-12 leftward-cruising spaceship that visits all 48 cells.
 */
export const MOBILE_ARRANGEMENT: readonly PatternPlacement[] = [
  { name: "torus-crown", pattern: TORUS_CROWN, col: 0, row: 1 },
  { name: "torus-glider-right", pattern: TORUS_GLIDER, col: 5, row: 3 },
  { name: "blinker-horizontal", pattern: rotatePattern90(BLINKER), col: 8, row: 1 },
];

/**
 * Builds a column-major 4xN Game of Life board seeded with the deliberate
 * arrangement of 4-row torus oscillators and gliders for the given width.
 */
export function seedLifeArrangement(cols: number): Uint8Array {
  const board = new Uint8Array(LIFE_ROWS * cols);
  const arrangement = cols >= LIFE_DESKTOP_COLS ? DESKTOP_ARRANGEMENT : MOBILE_ARRANGEMENT;
  for (const placement of arrangement) {
    placePattern(board, cols, placement.pattern, placement.col, placement.row);
  }
  return board;
}

/**
 * Advances a column-major 4xN board by one generation using Conway's B3/S23
 * rules with toroidal wrapping strictly within the visible 4xN grid.
 */
export function stepLifeBoard(board: Uint8Array, cols: number): Uint8Array {
  const next = new Uint8Array(LIFE_ROWS * cols);

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < LIFE_ROWS; row++) {
      let neighbors = 0;

      for (let dc = -1; dc <= 1; dc++) {
        const nc = (col + dc + cols) % cols;
        const colOffset = nc * LIFE_ROWS;
        for (let dr = -1; dr <= 1; dr++) {
          if (dc === 0 && dr === 0) continue;
          const nr = (row + dr + LIFE_ROWS) % LIFE_ROWS;
          neighbors += board[colOffset + nr];
        }
      }

      const idx = col * LIFE_ROWS + row;
      const alive = board[idx] === 1;
      next[idx] = neighbors === 3 || (alive && neighbors === 2) ? 1 : 0;
    }
  }

  return next;
}

export function serializeLifeBoard(board: Uint8Array): string {
  let out = "";
  for (let i = 0; i < board.length; i++) {
    out += board[i] === 1 ? "1" : "0";
  }
  return out;
}

export function countLiveCells(board: Uint8Array): number {
  let live = 0;
  for (let i = 0; i < board.length; i++) {
    live += board[i];
  }
  return live;
}

export function isLifeBoardDead(board: Uint8Array): boolean {
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 1) return false;
  }
  return true;
}

export function isDullCyclePeriod(period: number): boolean {
  return period > 0 && period <= LIFE_DULL_CYCLE_MAX_PERIOD;
}

export function parseCssDurationMs(rawValue: string, fallbackMs: number): number {
  const trimmed = rawValue.trim();
  if (!trimmed) return fallbackMs;
  if (trimmed.endsWith("ms")) {
    const parsed = Number.parseFloat(trimmed.slice(0, -2));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallbackMs;
  }
  if (trimmed.endsWith("s")) {
    const parsed = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed * 1000 : fallbackMs;
  }
  return fallbackMs;
}
