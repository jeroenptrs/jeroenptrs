import { describe, expect, it } from "vite-plus/test";
import {
  BLINKER,
  CLASSIC_BEACON,
  CLASSIC_BEACON_OPEN,
  CLASSIC_GLIDER,
  CLASSIC_TOAD,
  DESKTOP_ARRANGEMENT,
  LIFE_DESKTOP_COLS,
  LIFE_MOBILE_COLS,
  LIFE_ROWS,
  MOBILE_ARRANGEMENT,
  TORUS_CROWN,
  TORUS_GLIDER,
  countLiveCells,
  flipPatternX,
  flipPatternY,
  isDullCyclePeriod,
  isLifeBoardDead,
  placePattern,
  rotatePattern90,
  seedLifeArrangement,
  serializeLifeBoard,
  stepLifeBoard,
  type LifePattern,
} from "./life";

function simulate(initial: Uint8Array, cols: number, maxGenerations = 120) {
  let board = initial;
  const seen = new Map<string, number>();
  const boards: Uint8Array[] = [];

  for (let gen = 0; gen <= maxGenerations; gen++) {
    const key = serializeLifeBoard(board);
    const firstSeen = seen.get(key);
    if (firstSeen !== undefined) {
      return {
        cycleStart: firstSeen,
        period: gen - firstSeen,
        boards,
      };
    }
    seen.set(key, gen);
    boards.push(board);
    board = stepLifeBoard(board, cols);
  }

  return { cycleStart: -1, period: -1, boards };
}

function boardWithPattern(cols: number, pattern: LifePattern, col: number, row: number) {
  const board = new Uint8Array(LIFE_ROWS * cols);
  placePattern(board, cols, pattern, col, row);
  return board;
}

describe("pattern transforms", () => {
  it("flips horizontally, flips vertically, and rotates 90 degrees cleanly", () => {
    expect(rotatePattern90(BLINKER)).toEqual([
      [2, 0],
      [1, 0],
      [0, 0],
    ]);

    expect(flipPatternX(TORUS_GLIDER)).toEqual([
      [1, 0],
      [1, 1],
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
    ]);

    expect(flipPatternY(TORUS_CROWN)).toEqual([
      [0, 2],
      [1, 1],
      [1, 0],
      [2, 2],
    ]);
  });
});

describe("toroidal stepLifeBoard", () => {
  it("wraps across both horizontal and vertical boundaries", () => {
    // Vertical blinker straddling row 3 -> row 0 -> row 1 at col 0.
    // Its horizontal phase at t=1 must wrap across col 0 to col (cols - 1).
    const cols = LIFE_MOBILE_COLS;
    const t0 = boardWithPattern(cols, BLINKER, 0, 3);
    const t1 = stepLifeBoard(t0, cols);
    const t2 = stepLifeBoard(t1, cols);

    expect(t1[(cols - 1) * LIFE_ROWS]).toBe(1);
    expect(t1[0]).toBe(1);
    expect(t1[LIFE_ROWS]).toBe(1);
    expect(countLiveCells(t1)).toBe(3);
    expect(serializeLifeBoard(t2)).toBe(serializeLifeBoard(t0));
  });
});

describe("4-row torus physics: classic vs native patterns", () => {
  it("confirms classic toad, beacon, and glider break or die on a 4-row torus", () => {
    const toadSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, CLASSIC_TOAD, 4, 1),
      LIFE_DESKTOP_COLS,
    );
    expect(isLifeBoardDead(toadSim.boards.at(-1)!)).toBe(true);
    expect(toadSim.cycleStart).toBe(4);

    const beaconSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, CLASSIC_BEACON, 4, 0),
      LIFE_DESKTOP_COLS,
    );
    expect(isLifeBoardDead(beaconSim.boards.at(-1)!)).toBe(true);
    expect(beaconSim.cycleStart).toBe(2);

    // Open 6-cell beacon phase fails to oscillate in place as a p2 beacon.
    const beaconOpenSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, CLASSIC_BEACON_OPEN, 4, 0),
      LIFE_DESKTOP_COLS,
    );
    expect(beaconOpenSim.period).not.toBe(2);
    expect(serializeLifeBoard(beaconOpenSim.boards[2]!)).not.toBe(
      serializeLifeBoard(beaconOpenSim.boards[0]!),
    );

    const gliderSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, CLASSIC_GLIDER, 4, 0),
      LIFE_DESKTOP_COLS,
    );
    expect(isLifeBoardDead(gliderSim.boards.at(-1)!)).toBe(true);
    expect(gliderSim.cycleStart).toBe(6);
  });

  it("verifies native blinker (p2), torus crown (p8), and torus glider (p2, dx=+2/-2)", () => {
    const blinkerVSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, BLINKER, 6, 1),
      LIFE_DESKTOP_COLS,
    );
    expect(blinkerVSim.cycleStart).toBe(0);
    expect(blinkerVSim.period).toBe(2);

    const blinkerHSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, rotatePattern90(BLINKER), 6, 1),
      LIFE_DESKTOP_COLS,
    );
    expect(blinkerHSim.cycleStart).toBe(0);
    expect(blinkerHSim.period).toBe(2);

    const crownSim = simulate(
      boardWithPattern(LIFE_DESKTOP_COLS, TORUS_CROWN, 6, 0),
      LIFE_DESKTOP_COLS,
    );
    expect(crownSim.cycleStart).toBe(0);
    expect(crownSim.period).toBe(8);

    // Rightward torus glider advances by +2 columns every 2 generations (speed c = 1 col/tick).
    const gliderStart = boardWithPattern(LIFE_DESKTOP_COLS, TORUS_GLIDER, 4, 0);
    const gliderAfter2 = stepLifeBoard(
      stepLifeBoard(gliderStart, LIFE_DESKTOP_COLS),
      LIFE_DESKTOP_COLS,
    );
    const gliderExpected = boardWithPattern(LIFE_DESKTOP_COLS, TORUS_GLIDER, 6, 0);
    expect(serializeLifeBoard(gliderAfter2)).toBe(serializeLifeBoard(gliderExpected));

    // Leftward mirror advances by -2 columns every 2 generations.
    const gliderLeftStart = boardWithPattern(LIFE_DESKTOP_COLS, flipPatternX(TORUS_GLIDER), 8, 0);
    const gliderLeftAfter2 = stepLifeBoard(
      stepLifeBoard(gliderLeftStart, LIFE_DESKTOP_COLS),
      LIFE_DESKTOP_COLS,
    );
    const gliderLeftExpected = boardWithPattern(
      LIFE_DESKTOP_COLS,
      flipPatternX(TORUS_GLIDER),
      6,
      0,
    );
    expect(serializeLifeBoard(gliderLeftAfter2)).toBe(serializeLifeBoard(gliderLeftExpected));
  });
});

describe("seeded desktop and mobile arrangements", () => {
  it("places desktop 20x4 seed with zero overlap and expected cell count", () => {
    const expectedCells = DESKTOP_ARRANGEMENT.reduce((sum, p) => sum + p.pattern.length, 0);
    const board = seedLifeArrangement(LIFE_DESKTOP_COLS);

    expect(board.length).toBe(LIFE_ROWS * LIFE_DESKTOP_COLS);
    expect(expectedCells).toBe(26);
    expect(countLiveCells(board)).toBe(expectedCells);
  });

  it("places mobile 12x4 seed with zero overlap and expected cell count", () => {
    const expectedCells = MOBILE_ARRANGEMENT.reduce((sum, p) => sum + p.pattern.length, 0);
    const board = seedLifeArrangement(LIFE_MOBILE_COLS);

    expect(board.length).toBe(LIFE_ROWS * LIFE_MOBILE_COLS);
    expect(expectedCells).toBe(13);
    expect(countLiveCells(board)).toBe(expectedCells);
  });

  it("runs desktop 20x4 lively through t=36 and settles into a period-20 cruising ship", () => {
    const board = seedLifeArrangement(LIFE_DESKTOP_COLS);
    const sim = simulate(board, LIFE_DESKTOP_COLS, 120);

    expect(sim.cycleStart).toBe(37);
    expect(sim.period).toBe(20);
    expect(isDullCyclePeriod(sim.period)).toBe(false);

    // Every generation stays alive (transient 7..34, cruising ship 8..10).
    const cycleBoards = sim.boards.slice(sim.cycleStart);
    expect(cycleBoards.length).toBe(20);
    for (const b of sim.boards) {
      expect(countLiveCells(b)).toBeGreaterThanOrEqual(7);
    }
    for (const b of cycleBoards) {
      expect(countLiveCells(b)).toBeGreaterThanOrEqual(8);
    }

    // The cruising ship visits every single cell in the 20x4 grid over its 20-tick orbit.
    let visitedCells = 0;
    for (let i = 0; i < board.length; i++) {
      if (cycleBoards.some((b) => b[i] === 1)) visitedCells++;
    }
    expect(visitedCells).toBe(LIFE_ROWS * LIFE_DESKTOP_COLS);
  });

  it("runs mobile 12x4 lively through t=24 and settles into a period-12 cruising ship", () => {
    const board = seedLifeArrangement(LIFE_MOBILE_COLS);
    const sim = simulate(board, LIFE_MOBILE_COLS, 120);

    expect(sim.cycleStart).toBe(25);
    expect(sim.period).toBe(12);
    expect(isDullCyclePeriod(sim.period)).toBe(false);

    // Every generation from t=0 through the full cycle stays alive with >= 6 cells.
    const cycleBoards = sim.boards.slice(sim.cycleStart);
    expect(cycleBoards.length).toBe(12);
    for (const b of sim.boards) {
      expect(countLiveCells(b)).toBeGreaterThanOrEqual(6);
    }

    // The cruising ship visits every single cell in the 12x4 grid over its 12-tick orbit.
    let visitedCells = 0;
    for (let i = 0; i < board.length; i++) {
      if (cycleBoards.some((b) => b[i] === 1)) visitedCells++;
    }
    expect(visitedCells).toBe(LIFE_ROWS * LIFE_MOBILE_COLS);
  });

  it("classifies still lifes and p2 cycles as dull so the UI holds and restarts", () => {
    expect(isDullCyclePeriod(1)).toBe(true);
    expect(isDullCyclePeriod(2)).toBe(true);
    expect(isDullCyclePeriod(12)).toBe(false);
    expect(isDullCyclePeriod(20)).toBe(false);
  });
});
