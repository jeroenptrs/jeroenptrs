import { useEffect, useRef, useState } from "react";
import { getDiagram } from "./registry";

const MIN_STICKY_VIEWPORT_HEIGHT = 560;

/**
 * Piecewise-linear anchors from section time t (0..3) to track progress p (0..1).
 * No easing; holds at both ends (p = 0 before section 1, p = 1 from t = 2.5 through 3).
 */
export const SPECTRUM_ANCHORS: readonly (readonly [number, number])[] = [
  [0, 0], // Sketch (cell 0)
  [0.5, 0.125], // Figma (cell 5)
  [1.25, 0.525], // Paper (cell 21)
  [1.75, 0.7], // Trickroom (cell 28)
  [2.5, 1], // Auto-UI (cell 40), held through t = 3
];

export const SPECTRUM_CHECKPOINTS: readonly number[] = [0, 0.125, 0.525, 0.7, 1];

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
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
      // Fewer headings than stages: last heading spans through the final stage.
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

  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let bandHeight = 150;
    let scrollAttached = false;
    let isRegionNear = false;
    let rafId: number | null = null;
    let active = false;

    const getFigure = () => region.querySelector<HTMLElement>(`figure[data-diagram="${name}"]`);
    const getHeadings = () =>
      Array.from(region.querySelectorAll<HTMLElement>("h2[data-diagram-step]"));

    const measureBandHeight = () => {
      const figure = getFigure();
      if (!figure) return;
      const height = Math.round(figure.getBoundingClientRect().height);
      if (height > 0) {
        bandHeight = height;
        region.style.setProperty("--diagram-band-height", `${height}px`);
      }
    };

    // Per animation frame: read heading rects and region rect once, compute t then p,
    // write figure.style.setProperty('--p', p), and do no other reads or writes.
    const updateProgress = () => {
      if (!active) return;
      const figure = getFigure();
      const headings = getHeadings();
      if (!figure || headings.length === 0) return;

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
      const headings = getHeadings();
      const canStick = window.innerHeight >= MIN_STICKY_VIEWPORT_HEIGHT && headings.length > 0;
      active = canStick;

      if (!canStick) {
        detachScroll();
        setScrollyOn(false);
        region.style.removeProperty("--diagram-band-height");
        getFigure()?.style.removeProperty("--p");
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
  }, [name, stages, sectionsHtml]);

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
      <DiagramComponent caption={caption} scrolly={scrollyOn} />
      <div
        className="article-prose-chunk"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
        dangerouslySetInnerHTML={{ __html: sectionsHtml }}
      />
    </div>
  );
}
