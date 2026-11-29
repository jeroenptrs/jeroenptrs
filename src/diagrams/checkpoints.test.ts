import { describe, expect, it } from "vite-plus/test";
import { renderMarkdown } from "../lib/content/markdown";
import { buildRssItemDescription } from "../lib/content/rss";
import { parseCheckpointDirective } from "./directive";
import { DOM_SPECTRUM_STATES } from "./DomSpectrum";
import {
  MIN_CHECKPOINT_SPAN_PX,
  computeCheckpointProgress,
  computeCheckpointReadingLine,
  extractInitialCheckpointP,
  resolveDiagramCheckpoint,
} from "./ScrollyDiagramRegion";

describe("inline checkpoint directive parsing and markdown rendering", () => {
  it("parses :checkpoint{step=...} and normalizes case and separators", () => {
    expect(parseCheckpointDirective(":checkpoint{step=sketch}")).toEqual({ step: "sketch" });
    expect(parseCheckpointDirective(":checkpoint{step=Figma}")).toEqual({ step: "figma" });
    expect(parseCheckpointDirective(':checkpoint{step="Auto-UI"}')).toEqual({ step: "auto-ui" });
    expect(parseCheckpointDirective(":checkpoint{state=paper}")).toEqual({ step: "paper" });
    expect(parseCheckpointDirective(":checkpoint{}")).toBeNull();
    expect(parseCheckpointDirective("plain text")).toBeNull();
  });

  it("renders inline zero-width spans mid-paragraph without altering prose or code spans", () => {
    const md = [
      "::diagram{name=dom-spectrum scroll=h2}",
      "",
      "## Design as an approximation",
      "",
      "To me, :checkpoint{step=sketch}Sketch was a gateway.",
      "",
      "Seeing :checkpoint{step=figma}Figma in the browser, with `:checkpoint{step=paper}` in code.",
    ].join("\n");

    const html = renderMarkdown(md);

    expect(html).toContain(
      '<p>To me, <span class="diagram-checkpoint" data-checkpoint="sketch" aria-hidden="true"></span>Sketch was a gateway.</p>',
    );
    expect(html).toContain(
      '<p>Seeing <span class="diagram-checkpoint" data-checkpoint="figma" aria-hidden="true"></span>Figma in the browser, with <code>:checkpoint{step=paper}</code> in code.</p>',
    );
    expect(html).toContain('data-diagram-scrolly="dom-spectrum"');

    // Visible text with tags stripped matches the prose with markers omitted.
    const visibleParagraph = html.match(/<p>To me,[\s\S]*?<\/p>/)?.[0].replace(/<[^>]+>/g, "");
    expect(visibleParagraph).toBe("To me, Sketch was a gateway.");

    // RSS description uses only the plain subtitle (no inline markers or diagram summary).
    const rss = buildRssItemDescription({
      title: "Design must become code",
      subtitle: "Design tools are shifting.",
    });
    expect(rss).toBe("Design tools are shifting.");
    expect(rss).not.toContain(":checkpoint");
    expect(rss).not.toContain("Sketch, Figma: fake DOM");
  });
});

describe("checkpoint state resolution", () => {
  it("resolves DomSpectrum states by name and index from the component definition", () => {
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "sketch")).toBe(0);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "Figma")).toBe(0.125);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "paper")).toBe(0.525);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "trickroom")).toBe(0.7);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "Auto-UI")).toBe(1);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "1")).toBe(0.125);
    expect(resolveDiagramCheckpoint(DOM_SPECTRUM_STATES, "unknown")).toBeNull();
  });

  it("extracts initial SSR/no-JS progress from the first valid marker in section HTML", () => {
    expect(
      extractInitialCheckpointP(
        DOM_SPECTRUM_STATES,
        '<p><span data-checkpoint="sketch"></span>To me</p>',
      ),
    ).toBe(0);
    expect(
      extractInitialCheckpointP(
        DOM_SPECTRUM_STATES,
        '<p><span data-checkpoint="figma"></span>Seeing Figma</p>',
      ),
    ).toBe(0.125);
    expect(
      extractInitialCheckpointP(DOM_SPECTRUM_STATES, "<p>No markers here</p>"),
    ).toBeUndefined();
  });
});

describe("computeCheckpointProgress", () => {
  const sketchToFigma = [
    { top: 400, p: 0 }, // Sketch
    { top: 600, p: 0.125 }, // Figma
  ];

  it("holds at initial state before the first marker and interpolates smoothly between markers", () => {
    // Before first marker
    expect(computeCheckpointProgress(sketchToFigma, 300)).toEqual({ p: 0, activeIndex: -1 });
    // Exactly at first marker
    expect(computeCheckpointProgress(sketchToFigma, 400)).toEqual({ p: 0, activeIndex: 0 });
    // Quarter way
    expect(computeCheckpointProgress(sketchToFigma, 450).p).toBeCloseTo(0.03125, 6);
    // Halfway
    expect(computeCheckpointProgress(sketchToFigma, 500).p).toBeCloseTo(0.0625, 6);
    // Three-quarters
    expect(computeCheckpointProgress(sketchToFigma, 550).p).toBeCloseTo(0.09375, 6);
    // At last marker (Figma)
    expect(computeCheckpointProgress(sketchToFigma, 600)).toEqual({ p: 0.125, activeIndex: 1 });
  });

  it("clamps at the final marked state after the last marker (never runs ahead into later tools)", () => {
    expect(computeCheckpointProgress(sketchToFigma, 700)).toEqual({ p: 0.125, activeIndex: 1 });
    expect(computeCheckpointProgress(sketchToFigma, 2000)).toEqual({ p: 0.125, activeIndex: 1 });
  });

  it("snaps cleanly to the current checkpoint under prefers-reduced-motion", () => {
    expect(computeCheckpointProgress(sketchToFigma, 300, { reducedMotion: true })).toEqual({
      p: 0,
      activeIndex: -1,
    });
    expect(computeCheckpointProgress(sketchToFigma, 450, { reducedMotion: true })).toEqual({
      p: 0,
      activeIndex: 0,
    });
    expect(computeCheckpointProgress(sketchToFigma, 599, { reducedMotion: true })).toEqual({
      p: 0,
      activeIndex: 0,
    });
    expect(computeCheckpointProgress(sketchToFigma, 600, { reducedMotion: true })).toEqual({
      p: 0.125,
      activeIndex: 1,
    });
  });

  it("avoids jitter when two markers are very close together or share the same line", () => {
    const closeMarkers = [
      { top: 400, p: 0 },
      { top: 400 + MIN_CHECKPOINT_SPAN_PX - 12, p: 0.125 },
    ];
    // Inside the narrow interval, holds prev.p cleanly instead of spiking.
    expect(computeCheckpointProgress(closeMarkers, 415)).toEqual({ p: 0, activeIndex: 0 });
    // Once the second marker crosses the reading line, snaps cleanly to its state.
    expect(computeCheckpointProgress(closeMarkers, 440)).toEqual({ p: 0.125, activeIndex: 1 });

    // Same-line markers (span === 0): never produces NaN.
    const sameLine = [
      { top: 400, p: 0 },
      { top: 400, p: 0.125 },
    ];
    expect(computeCheckpointProgress(sameLine, 399)).toEqual({ p: 0, activeIndex: -1 });
    expect(computeCheckpointProgress(sameLine, 400)).toEqual({ p: 0.125, activeIndex: 1 });
  });

  it("keeps the reading line at max(bandHeight + 24, 72% vh) to clear the top band and respond promptly", () => {
    expect(computeCheckpointReadingLine(800, 150)).toBeCloseTo(576, 6);
    expect(computeCheckpointReadingLine(844, 150)).toBeCloseTo(607.68, 6);
    expect(computeCheckpointReadingLine(560, 150)).toBeCloseTo(403.2, 6);
    expect(computeCheckpointReadingLine(240, 180)).toBe(204);
  });
});
