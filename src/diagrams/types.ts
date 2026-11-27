import type { ComponentType } from "react";
import type { DiagramScrollMode } from "./directive";

export interface DiagramComponentProps {
  caption?: string;
  stage?: number;
  scrolly?: boolean;
  instant?: boolean;
}

export interface DiagramRenderHtmlOptions {
  caption?: string;
  stage?: number;
  scroll?: DiagramScrollMode;
}

export interface DiagramDefinition {
  name: string;
  stages: number;
  defaultCaption: string;
  rssSummary: string;
  Component: ComponentType<DiagramComponentProps>;
  renderHtml: (options?: DiagramRenderHtmlOptions) => string;
}
