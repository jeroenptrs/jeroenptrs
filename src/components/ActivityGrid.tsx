import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  LIFE_MAX_GENERATIONS,
  isLifeBoardDead,
  parseCssDurationMs,
  seedLifeBoard,
  serializeLifeBoard,
  stepLifeBoard,
} from "../lib/life";

type CellLevel = 1 | 2 | 3 | 4 | 5;
type CellTempo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

interface ActivityCell {
  index: number;
  level: CellLevel;
  className: string;
  responsiveClass: string;
}

const TOTAL_CELLS = 80;
const MOBILE_CELLS = 48;
const DESKTOP_COLS = 20;
const MOBILE_COLS = 12;
const DEFAULT_TICK_MS = 500;
const DEFAULT_HOLD_MS = 2500;

// Explicit static class maps so Tailwind CSS v4 statically detects every utility.
const LEVEL_CLASSES: Record<CellLevel, string> = {
  1: "bg-cell-1",
  2: "bg-cell-2",
  3: "bg-cell-3",
  4: "bg-cell-4",
  5: "bg-cell-5",
};

const TEMPO_CLASSES: Record<CellTempo, string> = {
  1: "cell-tempo-1",
  2: "cell-tempo-2",
  3: "cell-tempo-3",
  4: "cell-tempo-4",
  5: "cell-tempo-5",
  6: "cell-tempo-6",
  7: "cell-tempo-7",
  8: "cell-tempo-8",
};

function fmix32(seed: number): number {
  let h = seed >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function levelFromHash(h: number): CellLevel {
  const bucket = h % 100;
  if (bucket < 35) return 1;
  if (bucket < 60) return 2;
  if (bucket < 80) return 3;
  if (bucket < 93) return 4;
  return 5;
}

function tempoFromHash(h: number): CellTempo {
  return (((h >>> 8) % 8) + 1) as CellTempo;
}

export const ACTIVITY_CELLS: readonly ActivityCell[] = Array.from(
  { length: TOTAL_CELLS },
  (_, idx) => {
    const n = idx + 1;
    const h = fmix32(n);
    const level = levelFromHash(h);
    const tempo = tempoFromHash(h);
    const responsiveClass = n > MOBILE_CELLS ? " hidden sm:block" : "";

    return {
      index: n,
      level,
      responsiveClass,
      className: `cell ${TEMPO_CLASSES[tempo]} ${LEVEL_CLASSES[level]}${responsiveClass}`,
    };
  },
);

const CELL_LEVELS: readonly number[] = ACTIVITY_CELLS.map((cell) => cell.level);

interface LifeSession {
  board: Uint8Array;
  cols: number;
  generation: number;
  seen: Set<string>;
  holding: boolean;
  reducedMotion: boolean;
}

function readLifeTimings(): { tickMs: number; holdMs: number } {
  const styles = getComputedStyle(document.documentElement);
  return {
    tickMs: parseCssDurationMs(styles.getPropertyValue("--life-tick"), DEFAULT_TICK_MS),
    holdMs: parseCssDurationMs(styles.getPropertyValue("--life-hold"), DEFAULT_HOLD_MS),
  };
}

export function ActivityGrid() {
  const [lifeBoard, setLifeBoard] = useState<Uint8Array | null>(null);
  const sessionRef = useRef<LifeSession | null>(null);
  const intervalRef = useRef<number | null>(null);
  const holdTimeoutRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    clearTimers();
    sessionRef.current = null;
    setLifeBoard(null);
  }, [clearTimers]);

  const scheduleHoldAndStop = useCallback(
    (holdMs: number) => {
      clearTimers();
      if (sessionRef.current) {
        sessionRef.current.holding = true;
      }
      holdTimeoutRef.current = window.setTimeout(() => {
        stop();
      }, holdMs);
    },
    [clearTimers, stop],
  );

  const advanceOneGeneration = useCallback(
    (holdMs: number) => {
      const session = sessionRef.current;
      if (!session || session.holding) return;

      const nextBoard = stepLifeBoard(session.board, session.cols);
      const nextGeneration = session.generation + 1;
      const key = serializeLifeBoard(nextBoard);
      const ended =
        isLifeBoardDead(nextBoard) ||
        session.seen.has(key) ||
        nextGeneration >= LIFE_MAX_GENERATIONS;

      session.board = nextBoard;
      session.generation = nextGeneration;
      session.seen.add(key);
      setLifeBoard(nextBoard);

      if (ended) {
        scheduleHoldAndStop(holdMs);
      }
    },
    [scheduleHoldAndStop],
  );

  const start = useCallback(() => {
    clearTimers();

    const cols = window.matchMedia("(min-width: 640px)").matches ? DESKTOP_COLS : MOBILE_COLS;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { tickMs, holdMs } = readLifeTimings();

    const initialBoard = seedLifeBoard(CELL_LEVELS, cols);
    const initialKey = serializeLifeBoard(initialBoard);

    sessionRef.current = {
      board: initialBoard,
      cols,
      generation: 0,
      seen: new Set([initialKey]),
      holding: false,
      reducedMotion,
    };
    setLifeBoard(initialBoard);

    if (isLifeBoardDead(initialBoard)) {
      scheduleHoldAndStop(holdMs);
      return;
    }

    if (!reducedMotion) {
      intervalRef.current = window.setInterval(() => {
        advanceOneGeneration(holdMs);
      }, tickMs);
    }
  }, [advanceOneGeneration, clearTimers, scheduleHoldAndStop]);

  const handleActivate = useCallback(() => {
    const session = sessionRef.current;
    if (!session) {
      start();
      return;
    }

    if (session.reducedMotion && !session.holding) {
      const { holdMs } = readLifeTimings();
      advanceOneGeneration(holdMs);
      return;
    }

    stop();
  }, [advanceOneGeneration, start, stop]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        if (sessionRef.current) {
          event.preventDefault();
          stop();
        }
        return;
      }

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleActivate();
      }
    },
    [handleActivate, stop],
  );

  const isRunning = lifeBoard !== null;

  // Stop if viewport crosses sm (640px) mid-run, or on Escape anywhere on the page.
  useEffect(() => {
    if (!isRunning) return;

    const smQuery = window.matchMedia("(min-width: 640px)");
    const onBreakpointChange = () => stop();
    smQuery.addEventListener("change", onBreakpointChange);

    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        stop();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);

    return () => {
      smQuery.removeEventListener("change", onBreakpointChange);
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [isRunning, stop]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Activity pattern"
      aria-pressed={isRunning}
      onClick={handleActivate}
      onKeyDown={handleKeyDown}
      className="life-grid grid grid-flow-col grid-rows-4 gap-cell-gap"
    >
      {ACTIVITY_CELLS.map((cell, idx) => {
        const className =
          lifeBoard === null
            ? cell.className
            : `${idx < lifeBoard.length && lifeBoard[idx] === 1 ? "life-live" : "life-dead"}${cell.responsiveClass}`;

        return <span key={cell.index} aria-hidden="true" className={className} />;
      })}
    </div>
  );
}
