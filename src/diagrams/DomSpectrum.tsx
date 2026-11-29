import type { CSSProperties } from "react";
import { escapeHtmlAttribute, escapeHtmlText } from "../lib/content/twitter";
import type {
  DiagramCheckpointState,
  DiagramComponentProps,
  DiagramDefinition,
  DiagramRenderHtmlOptions,
} from "./types";

const CELL_COUNT = 41;
const CELL_INDICES = Array.from({ length: CELL_COUNT }, (_, index) => index);

/**
 * Named slider states and their marker cell positions at round(p * 40).
 * Single source of truth referenced by inline :checkpoint{step=...} markers.
 */
export const DOM_SPECTRUM_STATES: readonly DiagramCheckpointState[] = [
  { id: "sketch", label: "Sketch", cellIndex: 0, p: 0 },
  { id: "figma", label: "Figma", cellIndex: 5, p: 0.125 },
  { id: "paper", label: "Paper", cellIndex: 21, p: 0.525 },
  { id: "trickroom", label: "Trickroom", cellIndex: 28, p: 0.7 },
  { id: "auto-ui", label: "Auto-UI", cellIndex: 40, p: 1 },
];

const CHECKPOINT_CELLS = new Set(DOM_SPECTRUM_STATES.map((state) => state.cellIndex));

interface ToolLabel {
  name: string;
  row: "upper" | "lower";
  positionClass: string;
  positionStyle?: string;
}

/**
 * Tool name labels stay at the measured sketch positions from design/tokens.css
 * (0%, 13.6%, 51.5%, 69.2%, 100%).
 */
const TOOL_LABELS: readonly ToolLabel[] = [
  {
    name: "Figma",
    row: "upper",
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-figma)",
  },
  {
    name: "Trickroom",
    row: "upper",
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-trickroom)",
  },
  {
    name: "Sketch",
    row: "lower",
    positionClass: "left-0",
  },
  {
    name: "Paper",
    row: "lower",
    positionClass: "-translate-x-1/2",
    positionStyle: "var(--spectrum-paper)",
  },
  {
    name: "Auto-UI",
    row: "lower",
    positionClass: "right-0",
  },
];

export const DOM_SPECTRUM_STAGES = 3;

export const DOM_SPECTRUM_DEFAULT_CAPTION =
  "Design tools on a spectrum, from a fake DOM in a fake app to the real DOM in the real app.";

export const DOM_SPECTRUM_RSS_SUMMARY =
  "Sketch, Figma: fake DOM, fake app; Paper, Trickroom: real DOM, fake app; Auto-UI: real DOM, real app";

const UPPER_TOOLS = TOOL_LABELS.filter((tool) => tool.row === "upper");
const LOWER_TOOLS = TOOL_LABELS.filter((tool) => tool.row === "lower");

export function DomSpectrum({ caption, scrolly = false, initialP }: DiagramComponentProps) {
  const resolvedCaption = caption ?? DOM_SPECTRUM_DEFAULT_CAPTION;

  const figureClassName = scrolly
    ? "diagram diagram-dom-spectrum diagram-scrolly-band sticky top-0 z-10 -mx-gutter border-b border-rule bg-page px-gutter pb-3 pt-4 md:mx-0 md:px-0"
    : "diagram diagram-dom-spectrum my-6 flex flex-col gap-4";

  const figureStyle =
    initialP !== undefined ? ({ "--p": String(initialP) } as CSSProperties) : undefined;

  return (
    <figure
      data-diagram="dom-spectrum"
      data-stages={DOM_SPECTRUM_STAGES}
      style={figureStyle}
      className={figureClassName}
    >
      <div className="flex flex-col">
        <div className="relative h-6">
          {UPPER_TOOLS.map((tool) => (
            <span
              key={tool.name}
              style={tool.positionStyle ? { left: tool.positionStyle } : undefined}
              className={`absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass}`}
            >
              {tool.name}
            </span>
          ))}
        </div>

        <div className="relative h-6">
          {LOWER_TOOLS.map((tool) => (
            <span
              key={tool.name}
              style={tool.positionStyle ? { left: tool.positionStyle } : undefined}
              className={`absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass}`}
            >
              {tool.name}
            </span>
          ))}
        </div>

        <div className="relative mt-1.5">
          <div
            aria-hidden="true"
            className="spectrum-track grid grid-cols-[repeat(41,minmax(0,1fr))] gap-[2px] sm:gap-cell-gap"
          >
            {CELL_INDICES.map((index) => (
              <span
                key={index}
                className={
                  CHECKPOINT_CELLS.has(index)
                    ? "spectrum-cell-p spectrum-checkpoint"
                    : "spectrum-cell-p"
                }
              />
            ))}
          </div>
          <div aria-hidden="true" className="spectrum-handle" />
        </div>

        <div aria-hidden="true" className="relative mt-2.5 h-12">
          <div className="spectrum-follow flex flex-col text-small">
            <div className="grid">
              <span className="col-start-1 row-start-1 spectrum-dom-fake">Fake DOM</span>
              <span className="col-start-1 row-start-1 spectrum-dom-real font-medium text-headline">
                Real DOM
              </span>
            </div>
            <div className="grid">
              <span className="col-start-1 row-start-1 spectrum-app-fake">Fake app</span>
              <span className="col-start-1 row-start-1 spectrum-app-real font-medium text-headline">
                Real app
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="sr-only">{DOM_SPECTRUM_RSS_SUMMARY}.</p>
      <figcaption className={scrolly ? "sr-only" : "text-small"}>{resolvedCaption}</figcaption>
    </figure>
  );
}

export function renderDomSpectrumHtml(options?: DiagramRenderHtmlOptions): string {
  const caption = options?.caption ?? DOM_SPECTRUM_DEFAULT_CAPTION;
  const scrollAttr = options?.scroll
    ? ` data-diagram-scroll="${escapeHtmlAttribute(options.scroll)}"`
    : "";
  const styleAttr =
    options?.initialP !== undefined
      ? ` style="--p:${escapeHtmlAttribute(String(options.initialP))}"`
      : "";

  const renderTool = (tool: ToolLabel) => {
    const toolStyle = tool.positionStyle ? ` style="left:${tool.positionStyle}"` : "";
    return `<span${toolStyle} class="absolute top-0 whitespace-nowrap text-small font-medium ${tool.positionClass}">${escapeHtmlText(tool.name)}</span>`;
  };

  const upperHtml = UPPER_TOOLS.map(renderTool).join("");
  const lowerHtml = LOWER_TOOLS.map(renderTool).join("");
  const cellsHtml = CELL_INDICES.map((index) =>
    CHECKPOINT_CELLS.has(index)
      ? `<span class="spectrum-cell-p spectrum-checkpoint"></span>`
      : `<span class="spectrum-cell-p"></span>`,
  ).join("");

  return [
    `<figure data-diagram="dom-spectrum" data-stages="${DOM_SPECTRUM_STAGES}" data-diagram-caption="${escapeHtmlAttribute(caption)}"${scrollAttr}${styleAttr} class="diagram diagram-dom-spectrum my-6 flex flex-col gap-4">`,
    `<div class="flex flex-col">`,
    `<div class="relative h-6">${upperHtml}</div>`,
    `<div class="relative h-6">${lowerHtml}</div>`,
    `<div class="relative mt-1.5">`,
    `<div aria-hidden="true" class="spectrum-track grid grid-cols-[repeat(41,minmax(0,1fr))] gap-[2px] sm:gap-cell-gap">${cellsHtml}</div>`,
    `<div aria-hidden="true" class="spectrum-handle"></div>`,
    `</div>`,
    `<div aria-hidden="true" class="relative mt-2.5 h-12">`,
    `<div class="spectrum-follow flex flex-col text-small">`,
    `<div class="grid"><span class="col-start-1 row-start-1 spectrum-dom-fake">Fake DOM</span><span class="col-start-1 row-start-1 spectrum-dom-real font-medium text-headline">Real DOM</span></div>`,
    `<div class="grid"><span class="col-start-1 row-start-1 spectrum-app-fake">Fake app</span><span class="col-start-1 row-start-1 spectrum-app-real font-medium text-headline">Real app</span></div>`,
    `</div>`,
    `</div>`,
    `</div>`,
    `<p class="sr-only">${escapeHtmlText(DOM_SPECTRUM_RSS_SUMMARY)}.</p>`,
    `<figcaption class="text-small">${escapeHtmlText(caption)}</figcaption>`,
    `</figure>\n`,
  ].join("");
}

export const domSpectrumDiagram: DiagramDefinition = {
  name: "dom-spectrum",
  stages: DOM_SPECTRUM_STAGES,
  defaultCaption: DOM_SPECTRUM_DEFAULT_CAPTION,
  rssSummary: DOM_SPECTRUM_RSS_SUMMARY,
  checkpoints: DOM_SPECTRUM_STATES,
  Component: DomSpectrum,
  renderHtml: renderDomSpectrumHtml,
};
