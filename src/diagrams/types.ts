import type { ComponentType } from "react";

export interface DiagramComponentProps {
  caption?: string;
  stage?: number;
}

export interface DiagramDefinition {
  name: string;
  stages: number;
  defaultCaption: string;
  rssSummary: string;
  Component: ComponentType<DiagramComponentProps>;
  renderHtml: (options?: { caption?: string; stage?: number }) => string;
}
