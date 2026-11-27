import { useEffect, useRef, useState } from "react";
import { getDiagram } from "./registry";

const MIN_STICKY_VIEWPORT_HEIGHT = 560;

interface ScrollyDiagramRegionProps {
  name: string;
  caption?: string;
  stages: number;
  sectionsHtml: string;
}

function computeStageFromHeadings(
  region: HTMLElement,
  figure: HTMLElement | null,
  headings: HTMLElement[],
  stages: number,
): number {
  const vh = window.innerHeight;
  const regionRect = region.getBoundingClientRect();

  if (regionRect.top > vh) {
    return 1;
  }
  if (regionRect.bottom < 0) {
    return stages;
  }

  const bandHeight = figure ? figure.getBoundingClientRect().height : 150;
  const readingLine = bandHeight + 0.3 * Math.max(0, vh - bandHeight);

  let nextStage = 1;
  for (const heading of headings) {
    const step = Number(heading.dataset.diagramStep);
    if (!Number.isFinite(step)) continue;
    if (heading.getBoundingClientRect().top <= readingLine) {
      nextStage = step;
    }
  }

  return Math.max(1, Math.min(stages, nextStage));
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
  const [activeStage, setActiveStage] = useState(stages);
  const [instant, setInstant] = useState(true);

  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId: number | null = null;
    let clearInstantRaf1: number | null = null;
    let clearInstantRaf2: number | null = null;
    let lastWasNear = true;

    const getFigure = () => region.querySelector<HTMLElement>(`figure[data-diagram="${name}"]`);
    const getHeadings = () =>
      Array.from(region.querySelectorAll<HTMLElement>("h2[data-diagram-step]"));

    const syncBandHeight = () => {
      const figure = getFigure();
      if (!figure) return;
      const height = Math.round(figure.getBoundingClientRect().height);
      if (height > 0) {
        region.style.setProperty("--diagram-band-height", `${height}px`);
      }
    };

    const scheduleClearInstant = () => {
      if (clearInstantRaf1 !== null) window.cancelAnimationFrame(clearInstantRaf1);
      if (clearInstantRaf2 !== null) window.cancelAnimationFrame(clearInstantRaf2);
      clearInstantRaf1 = window.requestAnimationFrame(() => {
        syncBandHeight();
        const headings = getHeadings();
        if (headings.length > 0 && window.innerHeight >= MIN_STICKY_VIEWPORT_HEIGHT) {
          setActiveStage(computeStageFromHeadings(region, getFigure(), headings, stages));
        }
        clearInstantRaf2 = window.requestAnimationFrame(() => {
          if (!reducedMotionQuery.matches) {
            setInstant(false);
          }
        });
      });
    };

    const evaluate = (forceInstant: boolean, forceCheck: boolean) => {
      const vh = window.innerHeight;
      const headings = getHeadings();

      if (vh < MIN_STICKY_VIEWPORT_HEIGHT || headings.length === 0) {
        setScrollyOn(false);
        setActiveStage(stages);
        setInstant(true);
        region.style.removeProperty("--diagram-band-height");
        return;
      }

      const regionRect = region.getBoundingClientRect();
      const isNear = regionRect.bottom >= -vh && regionRect.top <= vh * 2;
      if (!forceCheck && !isNear && !lastWasNear) {
        return;
      }
      lastWasNear = isNear;

      setScrollyOn(true);
      syncBandHeight();

      const nextStage = computeStageFromHeadings(region, getFigure(), headings, stages);
      const shouldBeInstant = forceInstant || reducedMotionQuery.matches;

      if (shouldBeInstant) {
        setInstant(true);
      }
      setActiveStage(nextStage);

      if (forceInstant && !reducedMotionQuery.matches) {
        scheduleClearInstant();
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        evaluate(false, false);
      });
    };

    const onResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        evaluate(false, true);
      });
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        evaluate(true, true);
      }
    };

    const onMotionChange = () => {
      setInstant(reducedMotionQuery.matches);
    };

    evaluate(true, true);

    let resizeObserver: ResizeObserver | null = null;
    const figure = getFigure();
    if (figure && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        syncBandHeight();
      });
      resizeObserver.observe(figure);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("pageshow", onPageShow);
    reducedMotionQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (clearInstantRaf1 !== null) window.cancelAnimationFrame(clearInstantRaf1);
      if (clearInstantRaf2 !== null) window.cancelAnimationFrame(clearInstantRaf2);
      resizeObserver?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pageshow", onPageShow);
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
      <DiagramComponent
        caption={caption}
        stage={scrollyOn ? activeStage : undefined}
        scrolly={scrollyOn}
        instant={instant}
      />
      <div
        className="article-prose-chunk"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
        dangerouslySetInnerHTML={{ __html: sectionsHtml }}
      />
    </div>
  );
}
