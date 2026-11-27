import { useEffect, useRef, useState, type ReactNode } from "react";
import { parseCssDurationMs } from "../lib/life";

const DEFAULT_STEP_MS = 1200;

interface DiagramFigureProps {
  name: string;
  stages: number;
  caption: string;
  controlledStage?: number;
  className?: string;
  children: ReactNode;
}

function readDiagramStepMs(): number {
  const styles = getComputedStyle(document.documentElement);
  return parseCssDurationMs(styles.getPropertyValue("--diagram-step"), DEFAULT_STEP_MS);
}

/**
 * Shared progressive-reveal wrapper for blog diagrams.
 * - SSR always renders the completed diagram (data-stage === stages).
 * - Under prefers-reduced-motion: reduce, or if already in the viewport on load,
 *   the diagram stays complete so nothing jumps.
 * - Otherwise, resets to stage 1 while off-screen and advances one stage every
 *   --diagram-step once it scrolls into view (plays once, no controls).
 */
export function DiagramFigure({
  name,
  stages,
  caption,
  controlledStage,
  className,
  children,
}: DiagramFigureProps) {
  const figureRef = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<number>(controlledStage ?? stages);

  useEffect(() => {
    if (controlledStage !== undefined) {
      setStage(controlledStage);
      return;
    }

    const element = figureRef.current;
    if (!element || stages <= 1) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStage(stages);
      return;
    }

    const rect = element.getBoundingClientRect();
    const alreadyVisible = rect.top < window.innerHeight && rect.bottom > 0;
    if (alreadyVisible) {
      setStage(stages);
      return;
    }

    setStage(1);

    let timerId: number | null = null;
    let started = false;

    const advance = () => {
      const stepMs = readDiagramStepMs();
      let current = 1;

      const scheduleNext = () => {
        if (current >= stages) return;
        timerId = window.setTimeout(() => {
          current += 1;
          setStage(current);
          scheduleNext();
        }, stepMs);
      };

      scheduleNext();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (started) return;
        const visible = entries.some((entry) => entry.isIntersecting);
        if (!visible) return;
        started = true;
        observer.disconnect();
        advance();
      },
      { threshold: 0.25 },
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [controlledStage, stages]);

  const activeStage = controlledStage ?? stage;

  return (
    <figure
      ref={figureRef}
      data-diagram={name}
      data-stages={stages}
      data-stage={activeStage}
      className={
        className
          ? `diagram my-6 flex flex-col gap-6 ${className}`
          : "diagram my-6 flex flex-col gap-6"
      }
    >
      {children}
      <figcaption className="text-small">{caption}</figcaption>
    </figure>
  );
}
