import { escapeHtmlAttribute, escapeHtmlText } from "../lib/content/twitter";
import { DiagramFigure } from "./DiagramFigure";
import type { DiagramComponentProps, DiagramDefinition } from "./types";

interface SpectrumProperty {
  label: string;
  real: boolean;
}

interface SpectrumStation {
  step: 1 | 2 | 3;
  tools: readonly string[];
  properties: readonly SpectrumProperty[];
}

export const DOM_SPECTRUM_STAGES = 3;

export const DOM_SPECTRUM_DEFAULT_CAPTION =
  "Design tools on a spectrum, from a fake DOM in a fake app to the real DOM in the real app.";

export const DOM_SPECTRUM_RSS_SUMMARY =
  "Sketch, Figma: fake DOM, fake app; Paper, Trickroom: real DOM, fake app; Auto-UI: real DOM, real app";

const STATIONS: readonly SpectrumStation[] = [
  {
    step: 1,
    tools: ["Figma", "Sketch"],
    properties: [
      { label: "Fake DOM", real: false },
      { label: "Fake app", real: false },
    ],
  },
  {
    step: 2,
    tools: ["Trickroom", "Paper"],
    properties: [
      { label: "Real DOM", real: true },
      { label: "Fake app", real: false },
    ],
  },
  {
    step: 3,
    tools: ["Auto-UI"],
    properties: [
      { label: "Real DOM", real: true },
      { label: "Real app", real: true },
    ],
  },
] as const;

export function DomSpectrum({ caption, stage }: DiagramComponentProps) {
  return (
    <DiagramFigure
      name="dom-spectrum"
      stages={DOM_SPECTRUM_STAGES}
      caption={caption ?? DOM_SPECTRUM_DEFAULT_CAPTION}
      controlledStage={stage}
      className="diagram-dom-spectrum"
    >
      <ol className="diagram-list grid grid-cols-3">
        {STATIONS.map((station) => (
          <li
            key={station.step}
            data-station={station.step}
            className="diagram-station flex flex-col items-center text-center"
          >
            <div className="diagram-reveal flex h-14 flex-col items-center justify-end font-medium leading-snug">
              {station.tools.map((tool) => (
                <span key={tool}>{tool}</span>
              ))}
            </div>

            <div
              aria-hidden="true"
              className="relative mt-3 flex h-4 w-full items-center justify-center"
            >
              {station.step > 1 ? (
                <span className="diagram-track diagram-track-before absolute left-0 right-1/2 top-1/2 h-0.5 -translate-y-1/2" />
              ) : null}
              {station.step < DOM_SPECTRUM_STAGES ? (
                <span className="diagram-track diagram-track-after absolute left-1/2 right-0 top-1/2 h-0.5 -translate-y-1/2" />
              ) : null}
              <span className="diagram-dot relative size-3 rounded-full" />
            </div>

            <div className="diagram-reveal mt-3 flex flex-col text-small">
              {station.properties.map((prop) => (
                <span
                  key={prop.label}
                  className={prop.real ? "font-medium text-headline" : undefined}
                >
                  {prop.label}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </DiagramFigure>
  );
}

export function renderDomSpectrumHtml(options?: { caption?: string; stage?: number }): string {
  const caption = options?.caption ?? DOM_SPECTRUM_DEFAULT_CAPTION;
  const stage = options?.stage ?? DOM_SPECTRUM_STAGES;

  const itemsHtml = STATIONS.map((station) => {
    const toolsHtml = station.tools.map((tool) => `<span>${escapeHtmlText(tool)}</span>`).join("");
    const trackBefore =
      station.step > 1
        ? `<span class="diagram-track diagram-track-before absolute left-0 right-1/2 top-1/2 h-0.5 -translate-y-1/2"></span>`
        : "";
    const trackAfter =
      station.step < DOM_SPECTRUM_STAGES
        ? `<span class="diagram-track diagram-track-after absolute left-1/2 right-0 top-1/2 h-0.5 -translate-y-1/2"></span>`
        : "";
    const propsHtml = station.properties
      .map((prop) =>
        prop.real
          ? `<span class="font-medium text-headline">${escapeHtmlText(prop.label)}</span>`
          : `<span>${escapeHtmlText(prop.label)}</span>`,
      )
      .join("");

    return [
      `<li data-station="${station.step}" class="diagram-station flex flex-col items-center text-center">`,
      `<div class="diagram-reveal flex h-14 flex-col items-center justify-end font-medium leading-snug">${toolsHtml}</div>`,
      `<div aria-hidden="true" class="relative mt-3 flex h-4 w-full items-center justify-center">${trackBefore}${trackAfter}<span class="diagram-dot relative size-3 rounded-full"></span></div>`,
      `<div class="diagram-reveal mt-3 flex flex-col text-small">${propsHtml}</div>`,
      `</li>`,
    ].join("");
  }).join("");

  return [
    `<figure data-diagram="dom-spectrum" data-stages="${DOM_SPECTRUM_STAGES}" data-stage="${stage}" data-diagram-caption="${escapeHtmlAttribute(caption)}" class="diagram my-6 flex flex-col gap-6 diagram-dom-spectrum">`,
    `<ol class="diagram-list grid grid-cols-3">${itemsHtml}</ol>`,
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
