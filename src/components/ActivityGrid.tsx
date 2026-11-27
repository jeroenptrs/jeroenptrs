type CellLevel = 1 | 2 | 3 | 4 | 5;
type CellTempo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

interface ActivityCell {
  index: number;
  className: string;
}

const TOTAL_CELLS = 80;
const MOBILE_CELLS = 48;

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
    const responsive = n > MOBILE_CELLS ? " hidden sm:block" : "";

    return {
      index: n,
      className: `cell ${TEMPO_CLASSES[tempo]} ${LEVEL_CLASSES[level]}${responsive}`,
    };
  },
);

export function ActivityGrid() {
  return (
    <div aria-hidden="true" className="grid grid-flow-col grid-rows-4 gap-cell-gap">
      {ACTIVITY_CELLS.map((cell) => (
        <span key={cell.index} className={cell.className} />
      ))}
    </div>
  );
}
