import { domSpectrumDiagram } from "./DomSpectrum";
import type { DiagramDefinition } from "./types";

const DIAGRAMS: ReadonlyMap<string, DiagramDefinition> = new Map([
  [domSpectrumDiagram.name, domSpectrumDiagram],
]);

export function getDiagram(name: string): DiagramDefinition | undefined {
  return DIAGRAMS.get(name);
}

export function listDiagrams(): readonly DiagramDefinition[] {
  return Array.from(DIAGRAMS.values());
}
