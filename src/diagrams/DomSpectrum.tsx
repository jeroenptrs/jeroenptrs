import { useEffect, useRef, useState } from "react";
import { escapeHtmlAttribute, escapeHtmlText } from "../lib/content/twitter";
import { parseCssDurationMs } from "../lib/life";
import type { DiagramComponentProps, DiagramDefinition, DiagramRenderHtmlOptions } from "./types";

const DEFAULT_STEP_MS = 1200;
const CELL_COUNT = 41;

interface ToolLabel {
  name: string;
  row: "upper" | "lower";
  stage: 1 | 2 | 3;
  positionClass: string;
  positionStyle?: string;
}

interface PropertyItem {
  label: string;
  real: boolean;
}

interface PropertyGroup {
  stage: 1 | 2 | 3;
  positionClass: string;
  positionStyle?: string;
  properties: readonly PropertyItem[];
}

export const DOM_SPECTRUM_STAGES = 3;

export const DOM_SPECTRUM_DEFAULT_CAPTION =
  "Design tools on a spectrum, from a fake DOM in a fake app to the real DOM in the real app.";

export const DOM_SPECTRUM_RSS_SUMMARY =
  "Sketch, Figma: fake DOM, fake app; Paper, Trickroom: real DOM, fake app; Auto-UI: real DOM, real app";

/**
 * Station markers at round(position * 40):
 * - Sketch (0%): 0
 * - Figma (13.6%): 5
 * - Paper (51.5%): 21
 * - Trickroom (69.2%): 28
 * - Auto-UI (100%): 40
 */
const MARKER_STAGE_BY_CELL: ReadonlyMap<number, 1 | 2 | 3> = new Map([
  [0, 1],
  [5, 1],
  [21, 2],
  [28, 2],
  [40, 3],
]);

const STOP_CELL_BY_STAGE: Record<number, number> = {
  1: 5,
  2: 28,
  3: 40,
};

const TOOL_LABELS: readonly ToolLabel[] = [
  {
    name: "Figma",
    row: "upper",
    stage: 1,
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-figma)",
  },
  {
    name: "Trickroom",
    row: "upper",
    stage: 2,
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-trickroom)",
  },
  {
    name: "Sketch",
    row: "lower",
    stage: 1,
    positionClass: "left-0",
  },
  {
    name: "Paper",
    row: "lower",
    stage: 2,
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-paper)",
  },
  {
    name: "Auto-UI",
    row: "lower",
    stage: 3,
    positionClass: "right-0",
  },
];

const PROPERTY_GROUPS: readonly PropertyGroup[] = [
  {
    stage: 1,
    positionClass: "left-0 items-start",
    properties: [
      { label: "Fake DOM", real: false },
      { label: "Fake app", real: false },
    ],
  },
  {
    stage: 2,
    positionClass: "-translate-x-1/2 items-center",
    positionStyle: "var(--spectrum-paper)",
    properties: [
      { label: "Real DOM", real: true },
      { label: "Fake app", real: false },
    ],
  },
  {
    stage: 3,
    positionClass: "right-0 items-end",
    properties: [
      { label: "Real DOM", real: true },
      { label: "Real app", real: true },
    ],
  },
];

const CELL_INDICES = Array.from({ length: CELL_COUNT }, (_, index) => index);

function clampStage(stage: number): 1 | 2 | 3 {
  if (stage <= 1) return 1;
  if (stage === 2) return 2;
  return 3;
}

function getStopCell(stage: number): number {
  return STOP_CELL_BY_STAGE[clampStage(stage)] ?? 40;
}

function getCellClass(index: number, stage: number): string {
  const activeStage = clampStage(stage);
  const stopCell = getStopCell(activeStage);
  const markerStage = MARKER_STAGE_BY_CELL.get(index);

  if (markerStage !== undefined) {
    if (markerStage === activeStage) {
      return "spectrum-cell border border-transparent bg-link-hover";
    }
    if (markerStage < activeStage) {
      return "spectrum-cell border border-transparent bg-headline";
    }
    return "spectrum-cell border border-rule bg-page";
  }

  if (index <= stopCell) {
    if (index <= 13) return "spectrum-cell bg-cell-3";
    if (index <= 27) return "spectrum-cell bg-cell-4";
    return "spectrum-cell bg-cell-5";
  }

  return "spectrum-cell bg-cell-1";
}

function getCellDelay(index: number, fromStage: number, toStage: number, instant: boolean): string {
  if (instant || fromStage === toStage) {
    return "0ms";
  }

  const fromStop = getStopCell(fromStage);
  const toStop = getStopCell(toStage);

  if (toStop > fromStop) {
    // Moving forward: light cells left to right starting after fromStop
    if (index > fromStop && index <= toStop) {
      return `calc(${index - fromStop} * var(--diagram-cell-stagger))`;
    }
    return "0ms";
  }

  // Scrolling back: unlight cells right to left from fromStop down to toStop + 1
  if (index > toStop && index <= fromStop) {
    return `calc(${fromStop - index} * var(--diagram-cell-stagger))`;
  }
  return "0ms";
}

function readDiagramStepMs(): number {
  const styles = getComputedStyle(document.documentElement);
  return parseCssDurationMs(styles.getPropertyValue("--diagram-step"), DEFAULT_STEP_MS);
}

export function DomSpectrum({
  caption,
  stage: controlledStage,
  scrolly = false,
  instant = false,
}: DiagramComponentProps) {
  const figureRef = useRef<HTMLElement>(null);
  const [inlineStage, setInlineStage] = useState<number>(controlledStage ?? DOM_SPECTRUM_STAGES);

  // Inline (non-scrolly) reveal behaviour: SSR complete; if off-screen on load and motion allowed,
  // reset to stage 1 and advance every --diagram-step once scrolled into view.
  useEffect(() => {
    if (controlledStage !== undefined || scrolly) {
      return;
    }

    const element = figureRef.current;
    if (!element) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setInlineStage(DOM_SPECTRUM_STAGES);
      return;
    }

    const rect = element.getBoundingClientRect();
    const alreadyVisible = rect.top < window.innerHeight && rect.bottom > 0;
    if (alreadyVisible) {
      setInlineStage(DOM_SPECTRUM_STAGES);
      return;
    }

    setInlineStage(1);

    let timerId: number | null = null;
    let started = false;

    const advance = () => {
      const stepMs = readDiagramStepMs();
      let current = 1;

      const scheduleNext = () => {
        if (current >= DOM_SPECTRUM_STAGES) return;
        timerId = window.setTimeout(() => {
          current += 1;
          setInlineStage(current);
          scheduleNext();
        }, stepMs);
      };

      scheduleNext();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (started) return;
        if (!entries.some((entry) => entry.isIntersecting)) return;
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
  }, [controlledStage, scrolly]);

  const activeStage = clampStage(controlledStage ?? inlineStage);

  const transitionRef = useRef<{ prev: number; current: number }>({
    prev: activeStage,
    current: activeStage,
  });

  if (transitionRef.current.current !== activeStage) {
    transitionRef.current = {
      prev: transitionRef.current.current,
      current: activeStage,
    };
  }

  const fromStage = instant ? activeStage : transitionRef.current.prev;
  const resolvedCaption = caption ?? DOM_SPECTRUM_DEFAULT_CAPTION;
  const upperTools = TOOL_LABELS.filter((tool) => tool.row === "upper");
  const lowerTools = TOOL_LABELS.filter((tool) => tool.row === "lower");
  const currentGroup = PROPERTY_GROUPS[activeStage - 1] ?? PROPERTY_GROUPS[2];

  const figureClassName = scrolly
    ? "diagram diagram-dom-spectrum diagram-scrolly-band sticky top-0 z-10 -mx-gutter border-b border-rule bg-page px-gutter pb-3 pt-4 md:mx-0 md:px-0"
    : "diagram diagram-dom-spectrum my-6 flex flex-col gap-4";

  return (
    <figure
      ref={figureRef}
      data-diagram="dom-spectrum"
      data-stages={DOM_SPECTRUM_STAGES}
      data-stage={activeStage}
      data-instant={instant ? "true" : undefined}
      className={figureClassName}
    >
      <div className="flex flex-col">
        <div className="relative h-6">
          {upperTools.map((tool) => (
            <span
              key={tool.name}
              data-spectrum-stage={tool.stage}
              style={tool.positionStyle ? { left: tool.positionStyle } : undefined}
              className={`diagram-reveal absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass} ${
                tool.stage > activeStage ? "opacity-0" : "opacity-100"
              }`}
            >
              {tool.name}
            </span>
          ))}
        </div>

        <div className="relative h-6">
          {lowerTools.map((tool) => (
            <span
              key={tool.name}
              data-spectrum-stage={tool.stage}
              style={tool.positionStyle ? { left: tool.positionStyle } : undefined}
              className={`diagram-reveal absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass} ${
                tool.stage > activeStage ? "opacity-0" : "opacity-100"
              }`}
            >
              {tool.name}
            </span>
          ))}
        </div>

        <div
          aria-hidden="true"
          className="mt-1.5 grid grid-cols-[repeat(41,minmax(0,1fr))] gap-[2px] sm:gap-cell-gap"
        >
          {CELL_INDICES.map((index) => (
            <span
              key={index}
              className={getCellClass(index, activeStage)}
              style={{
                transitionDelay: getCellDelay(index, fromStage, activeStage, instant),
              }}
            />
          ))}
        </div>

        <div
          className={
            scrolly
              ? "sr-only sm:not-sr-only sm:relative sm:mt-2.5 sm:block sm:h-12"
              : "relative mt-2.5 h-12"
          }
        >
          {PROPERTY_GROUPS.map((group) => (
            <div
              key={group.stage}
              data-spectrum-stage={group.stage}
              style={group.positionStyle ? { left: group.positionStyle } : undefined}
              className={`diagram-reveal absolute top-0 flex flex-col text-small ${group.positionClass} ${
                group.stage > activeStage ? "opacity-0" : "opacity-100"
              }`}
            >
              {group.properties.map((prop) => (
                <span
                  key={prop.label}
                  className={prop.real ? "font-medium text-headline" : undefined}
                >
                  {prop.label}
                </span>
              ))}
            </div>
          ))}
        </div>

        {scrolly ? (
          <div aria-hidden="true" className="mt-2 flex gap-3 text-small sm:hidden">
            {currentGroup.properties.map((prop) => (
              <span
                key={prop.label}
                className={prop.real ? "font-medium text-headline" : undefined}
              >
                {prop.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <figcaption className={scrolly ? "sr-only" : "text-small"}>{resolvedCaption}</figcaption>
    </figure>
  );
}

export function renderDomSpectrumHtml(options?: DiagramRenderHtmlOptions): string {
  const caption = options?.caption ?? DOM_SPECTRUM_DEFAULT_CAPTION;
  const stage = clampStage(options?.stage ?? DOM_SPECTRUM_STAGES);
  const scrollAttr = options?.scroll
    ? ` data-diagram-scroll="${escapeHtmlAttribute(options.scroll)}"`
    : "";

  const renderTool = (tool: ToolLabel) => {
    const styleAttr = tool.positionStyle ? ` style="left:${tool.positionStyle}"` : "";
    const opacityClass = tool.stage > stage ? "opacity-0" : "opacity-100";
    return `<span data-spectrum-stage="${tool.stage}"${styleAttr} class="diagram-reveal absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass} ${opacityClass}">${escapeHtmlText(tool.name)}</span>`;
  };

  const upperHtml = TOOL_LABELS.filter((t) => t.row === "upper")
    .map(renderTool)
    .join("");
  const lowerHtml = TOOL_LABELS.filter((t) => t.row === "lower")
    .map(renderTool)
    .join("");

  const cellsHtml = CELL_INDICES.map(
    (index) => `<span class="${getCellClass(index, stage)}"></span>`,
  ).join("");

  const propsHtml = PROPERTY_GROUPS.map((group) => {
    const styleAttr = group.positionStyle ? ` style="left:${group.positionStyle}"` : "";
    const opacityClass = group.stage > stage ? "opacity-0" : "opacity-100";
    const items = group.properties
      .map((prop) =>
        prop.real
          ? `<span class="font-medium text-headline">${escapeHtmlText(prop.label)}</span>`
          : `<span>${escapeHtmlText(prop.label)}</span>`,
      )
      .join("");
    return `<div data-spectrum-stage="${group.stage}"${styleAttr} class="diagram-reveal absolute top-0 flex flex-col text-small ${group.positionClass} ${opacityClass}">${items}</div>`;
  }).join("");

  return [
    `<figure data-diagram="dom-spectrum" data-stages="${DOM_SPECTRUM_STAGES}" data-stage="${stage}" data-diagram-caption="${escapeHtmlAttribute(caption)}"${scrollAttr} class="diagram diagram-dom-spectrum my-6 flex flex-col gap-4">`,
    `<div class="flex flex-col">`,
    `<div class="relative h-6">${upperHtml}</div>`,
    `<div class="relative h-6">${lowerHtml}</div>`,
    `<div aria-hidden="true" class="mt-1.5 grid grid-cols-[repeat(41,minmax(0,1fr))] gap-[2px] sm:gap-cell-gap">${cellsHtml}</div>`,
    `<div class="relative mt-2.5 h-12">${propsHtml}</div>`,
    `</div>`,
    `<figcaption class="text-small">${escapeHtmlText(caption)}</figcaption>`,
    `</figure>\n`,
  ].join("");
}

export const domSpectrumDiagram: DiagramDefinition = {
  name: "dom-spectrum",
  stages: DOM_SPECTRUM_STAGES,
  defaultCaption: DOM_SPECTRUM_DEFAULT_CAPTION,
  rssSummary: DOM_SPECTRUM_RSS_SUMMARY,
  Component: DomSpectrum,
  renderHtml: renderDomSpectrumHtml,
};
