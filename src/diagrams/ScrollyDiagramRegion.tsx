import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeCheckpointId } from "./directive";
import { DOM_SPECTRUM_STATES } from "./DomSpectrum";
import { getDiagram } from "./registry";
import type { DiagramCheckpointState } from "./types";

const MIN_STICKY_VIEWPORT_HEIGHT = 560;
export const CHECKPOINT_READING_LINE_RATIO = 0.72;
export const CHECKPOINT_READING_LINE_GAP_PX = 24;

/**
 * With the scrolly diagram pinned to the top of the viewport, the reading line
 * sits at 72% of viewport height (floored to clear the sticky top band) so
 * progression responds promptly as new content enters the viewport while
 * landing on each checkpoint while its sentence is comfortably on screen.
 */
export function computeCheckpointReadingLine(viewportHeight: number, bandHeight: number): number {
  return Math.max(
    bandHeight + CHECKPOINT_READING_LINE_GAP_PX,
    Math.max(0, viewportHeight) * CHECKPOINT_READING_LINE_RATIO,
  );
}

/**
 * Minimum vertical distance (px) between two consecutive inline checkpoints
 * before interpolating continuously between them. Smaller spans snap cleanly
 * once the next marker crosses the reading line, preventing jitter or jumps.
 */
export const MIN_CHECKPOINT_SPAN_PX = 48;

/**
 * Fallback piecewise-linear anchors from section time t (0..3) to track
 * progress p (0..1) when a scrolly region has no inline checkpoints.
 */
export const SPECTRUM_ANCHORS: readonly (readonly [number, number])[] = [
  [0, DOM_SPECTRUM_STATES[0].p],
  [0.5, DOM_SPECTRUM_STATES[1].p],
  [1.25, DOM_SPECTRUM_STATES[2].p],
  [1.75, DOM_SPECTRUM_STATES[3].p],
  [2.5, DOM_SPECTRUM_STATES[4].p],
];

export const SPECTRUM_CHECKPOINTS: readonly number[] = DOM_SPECTRUM_STATES.map((state) => state.p);

const DATA_CHECKPOINT_RE = /\bdata-checkpoint="([^"]+)"/g;

export interface CheckpointSample {
  readonly top: number;
  readonly p: number;
}

export interface CheckpointProgressOptions {
  readonly reducedMotion?: boolean;
  readonly minSpanPx?: number;
  readonly initialP?: number;
}

export interface CheckpointProgressResult {
  readonly p: number;
  readonly activeIndex: number;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Resolves a checkpoint name (e.g. "sketch", "Figma", "auto-ui") or 0-based
 * index against a diagram's checkpoint state definitions.
 */
export function resolveDiagramCheckpoint(
  states: readonly DiagramCheckpointState[] | undefined,
  rawNameOrIndex: string,
): number | null {
  if (!states || states.length === 0) return null;

  const normalized = normalizeCheckpointId(rawNameOrIndex);
  if (!normalized) return null;

  const byId = states.find((state) => state.id === normalized);
  if (byId) return byId.p;

  if (/^\d+$/.test(normalized)) {
    const index = Number(normalized);
    if (index >= 0 && index < states.length) {
      return states[index].p;
    }
  }

  return null;
}

/**
 * Extracts the initial SSR/no-JS slider value from the first valid inline
 * checkpoint present in a scrolly section's HTML, or undefined if none exist.
 */
export function extractInitialCheckpointP(
  states: readonly DiagramCheckpointState[] | undefined,
  sectionsHtml: string,
): number | undefined {
  if (!states || states.length === 0) return undefined;

  DATA_CHECKPOINT_RE.lastIndex = 0;
  let match = DATA_CHECKPOINT_RE.exec(sectionsHtml);
  while (match !== null) {
    const resolved = resolveDiagramCheckpoint(states, match[1]);
    if (resolved !== null) {
      return resolved;
    }
    match = DATA_CHECKPOINT_RE.exec(sectionsHtml);
  }

  return undefined;
}

/**
 * Computes continuous slider progress from inline checkpoint marker positions
 * relative to the viewport reading line.
 * - Before the first marker: holds at initialP (default: first marker's state).
 * - Between consecutive markers: linearly interpolates between prev.p and next.p
 *   unless reducedMotion is set or the pixel span is narrower than minSpanPx,
 *   in which case it holds at prev.p and snaps when next crosses the line.
 * - After the last marker: holds at the final marked state (never advances past
 *   the authored markers into later unmarked states).
 */
export function computeCheckpointProgress(
  markers: readonly CheckpointSample[],
  readingLine: number,
  options?: CheckpointProgressOptions,
): CheckpointProgressResult {
  if (markers.length === 0) {
    return { p: options?.initialP ?? 0, activeIndex: -1 };
  }

  const initialP = options?.initialP ?? markers[0].p;
  const minSpanPx = options?.minSpanPx ?? MIN_CHECKPOINT_SPAN_PX;
  const reducedMotion = options?.reducedMotion ?? false;

  let currentIndex = -1;
  for (let i = 0; i < markers.length; i += 1) {
    if (markers[i].top <= readingLine) {
      currentIndex = i;
    }
  }

  if (currentIndex < 0) {
    return { p: initialP, activeIndex: -1 };
  }

  if (currentIndex >= markers.length - 1) {
    return { p: markers[markers.length - 1].p, activeIndex: markers.length - 1 };
  }

  const prev = markers[currentIndex];
  const next = markers[currentIndex + 1];

  if (reducedMotion) {
    return { p: prev.p, activeIndex: currentIndex };
  }

  const span = next.top - prev.top;
  if (span < minSpanPx) {
    return { p: prev.p, activeIndex: currentIndex };
  }

  const fraction = clamp01((readingLine - prev.top) / span);
  return {
    p: prev.p + fraction * (next.p - prev.p),
    activeIndex: currentIndex,
  };
}

/**
 * Computes continuous section time t in [0, stages] from the bound heading tops
 * and the bottom of the sticky region relative to the reading line.
 */
export function computeSectionTime(
  headingTops: readonly number[],
  regionBottom: number,
  readingLine: number,
  stages: number,
): number {
  const count = headingTops.length;
  if (count === 0) return stages;

  if (readingLine < headingTops[0]) {
    return 0;
  }
  if (readingLine >= regionBottom) {
    return stages;
  }

  for (let i = 0; i < count; i += 1) {
    const startY = headingTops[i];
    const endY = i + 1 < count ? headingTops[i + 1] : regionBottom;
    if (readingLine < endY || i === count - 1) {
      const span = endY - startY;
      const fraction = span > 0 ? clamp01((readingLine - startY) / span) : 1;
      if (count === stages) {
        return i + fraction;
      }
      const segmentStart = i;
      const segmentEnd = i === count - 1 ? stages : i + 1;
      return segmentStart + fraction * (segmentEnd - segmentStart);
    }
  }

  return stages;
}

/**
 * Piecewise-linear interpolation between the checkpoint anchors, holding at both ends.
 */
export function mapSectionTimeToP(t: number): number {
  if (t <= SPECTRUM_ANCHORS[0][0]) {
    return SPECTRUM_ANCHORS[0][1];
  }
  const last = SPECTRUM_ANCHORS[SPECTRUM_ANCHORS.length - 1];
  if (t >= last[0]) {
    return last[1];
  }

  for (let i = 0; i < SPECTRUM_ANCHORS.length - 1; i += 1) {
    const [t0, p0] = SPECTRUM_ANCHORS[i];
    const [t1, p1] = SPECTRUM_ANCHORS[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / (t1 - t0);
      return p0 + u * (p1 - p0);
    }
  }

  return last[1];
}

/**
 * Under prefers-reduced-motion: reduce, snap p to the last checkpoint reached.
 */
export function snapToLastCheckpoint(p: number): number {
  let snapped = SPECTRUM_CHECKPOINTS[0];
  for (const checkpoint of SPECTRUM_CHECKPOINTS) {
    if (p >= checkpoint - 1e-6) {
      snapped = checkpoint;
    }
  }
  return snapped;
}

function formatP(value: number): string {
  const clamped = clamp01(value);
  return String(Number(clamped.toFixed(6)));
}

interface ScrollyDiagramRegionProps {
  name: string;
  caption?: string;
  stages: number;
  sectionsHtml: string;
}

export function ScrollyDiagramRegion({
  name,
  caption,
  stages,
  sectionsHtml,
}: ScrollyDiagramRegionProps) {
  const entry = getDiagram(name);
  const regionRef = useRef<HTMLDivElement>(null);
  const [scrollyOn, setScrollyOn] = useState(false);

  const initialP = useMemo(
    () => extractInitialCheckpointP(entry?.checkpoints, sectionsHtml),
    [entry?.checkpoints, sectionsHtml],
  );

  useEffect(() => {
    const region = regionRef.current;
    if (!region || !entry) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let bandHeight = 150;
    let scrollAttached = false;
    let isRegionNear = false;
    let rafId: number | null = null;
    let active = false;

    const getFigure = () => region.querySelector<HTMLElement>(`figure[data-diagram="${name}"]`);
    const getHeadings = () =>
      Array.from(region.querySelectorAll<HTMLElement>("h2[data-diagram-step]"));

    const checkpointNodes: Array<{ element: HTMLElement; p: number }> = [];
    for (const element of region.querySelectorAll<HTMLElement>("[data-checkpoint]")) {
      const raw = element.dataset.checkpoint;
      if (!raw) continue;
      const p = resolveDiagramCheckpoint(entry.checkpoints, raw);
      if (p !== null) {
        checkpointNodes.push({ element, p });
      }
    }
    const useCheckpoints = checkpointNodes.length > 0;
    const defaultInitialP = initialP ?? entry.checkpoints?.[0]?.p ?? 0;

    const measureBandHeight = () => {
      const figure = getFigure();
      if (!figure) return;
      const height = Math.round(figure.getBoundingClientRect().height);
      if (height > 0) {
        bandHeight = height;
        region.style.setProperty("--diagram-band-height", `${height}px`);
      }
    };

    // Per animation frame: batch all DOM reads first, compute p, then write
    // figure.style.setProperty('--p', p) with no interleaved layout reads.
    const updateProgress = () => {
      if (!active) return;
      const figure = getFigure();
      if (!figure) return;

      if (useCheckpoints) {
        const samples: CheckpointSample[] = checkpointNodes.map((node) => ({
          top: node.element.getBoundingClientRect().top,
          p: node.p,
        }));
        const readingLine = computeCheckpointReadingLine(window.innerHeight, bandHeight);
        const { p } = computeCheckpointProgress(samples, readingLine, {
          reducedMotion: reducedMotionQuery.matches,
          initialP: defaultInitialP,
        });
        figure.style.setProperty("--p", formatP(p));
        return;
      }

      const headings = getHeadings();
      if (headings.length === 0) return;

      const headingTops = headings.map((heading) => heading.getBoundingClientRect().top);
      const regionBottom = region.getBoundingClientRect().bottom;
      const readingLine = bandHeight + 0.3 * Math.max(0, window.innerHeight - bandHeight);

      const t = computeSectionTime(headingTops, regionBottom, readingLine, stages);
      const rawP = mapSectionTimeToP(t);
      const p = reducedMotionQuery.matches ? snapToLastCheckpoint(rawP) : rawP;

      figure.style.setProperty("--p", formatP(p));
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateProgress();
      });
    };

    const attachScroll = () => {
      if (scrollAttached) return;
      scrollAttached = true;
      window.addEventListener("scroll", scheduleUpdate, { passive: true });
    };

    const detachScroll = () => {
      if (!scrollAttached) return;
      scrollAttached = false;
      window.removeEventListener("scroll", scheduleUpdate);
    };

    const syncMode = () => {
      const hasTargets = useCheckpoints || getHeadings().length > 0;
      const canStick = window.innerHeight >= MIN_STICKY_VIEWPORT_HEIGHT && hasTargets;
      active = canStick;

      if (!canStick) {
        detachScroll();
        setScrollyOn(false);
        region.style.removeProperty("--diagram-band-height");
        const figure = getFigure();
        if (figure) {
          if (initialP !== undefined) {
            figure.style.setProperty("--p", formatP(initialP));
          } else {
            figure.style.removeProperty("--p");
          }
        }
        return;
      }

      setScrollyOn(true);
      if (isRegionNear) {
        attachScroll();
      }
      measureBandHeight();
      updateProgress();
    };

    const onResize = () => {
      syncMode();
      if (active) {
        scheduleUpdate();
      }
    };

    const onLoadOrShow = () => {
      syncMode();
      if (active) {
        scheduleUpdate();
      }
    };

    const onMotionChange = () => {
      if (active) {
        scheduleUpdate();
      }
    };

    syncMode();
    // Re-measure once after scrollyOn commits so bandHeight reflects the sticky band layout.
    const initRaf = window.requestAnimationFrame(() => {
      if (!active) return;
      measureBandHeight();
      updateProgress();
    });

    let resizeObserver: ResizeObserver | null = null;
    const figure = getFigure();
    if (figure && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (!active) return;
        measureBandHeight();
        scheduleUpdate();
      });
      resizeObserver.observe(figure);
    }

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          isRegionNear = entries.some((entryItem) => entryItem.isIntersecting);
          if (!active) return;
          if (isRegionNear) {
            attachScroll();
            scheduleUpdate();
          } else {
            detachScroll();
            updateProgress();
          }
        },
        { rootMargin: "50% 0px 50% 0px" },
      );
      intersectionObserver.observe(region);
    } else if (active) {
      attachScroll();
    }

    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("load", onLoadOrShow);
    window.addEventListener("pageshow", onLoadOrShow);
    reducedMotionQuery.addEventListener("change", onMotionChange);

    return () => {
      window.cancelAnimationFrame(initRaf);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      detachScroll();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("load", onLoadOrShow);
      window.removeEventListener("pageshow", onLoadOrShow);
      reducedMotionQuery.removeEventListener("change", onMotionChange);
    };
  }, [entry, initialP, name, stages, sectionsHtml]);

  if (!entry) return null;

  const DiagramComponent = entry.Component;

  return (
    <div
      ref={regionRef}
      data-diagram-scrolly={name}
      data-diagram-stages={stages}
      data-scrolly={scrollyOn ? "on" : undefined}
      className="diagram-scrolly"
    >
      <DiagramComponent caption={caption} scrolly={scrollyOn} initialP={initialP} />
      <div
        className="article-prose-chunk"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
        dangerouslySetInnerHTML={{ __html: sectionsHtml }}
      />
    </div>
  );
}
