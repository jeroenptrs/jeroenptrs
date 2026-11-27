export const LIFE_ROWS = 4;
export const LIFE_MAX_GENERATIONS = 240;

/**
 * Seeds a column-major 4xN Game of Life board from cell levels (1..5).
 * Cells with level >= 4 start alive.
 */
export function seedLifeBoard(levels: readonly number[], cols: number): Uint8Array {
  const count = LIFE_ROWS * cols;
  const board = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    board[i] = (levels[i] ?? 0) >= 4 ? 1 : 0;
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

export function isLifeBoardDead(board: Uint8Array): boolean {
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 1) return false;
  }
  return true;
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
