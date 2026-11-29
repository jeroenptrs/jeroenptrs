import type { ComponentType } from "react";
import type { DiagramScrollMode } from "./directive";

export interface DiagramCheckpointState {
  readonly id: string;
  readonly label: string;
  readonly cellIndex: number;
  readonly p: number;
}

export interface DiagramComponentProps {
  caption?: string;
  stage?: number;
  scrolly?: boolean;
  initialP?: number;
}

export interface DiagramRenderHtmlOptions {
  caption?: string;
  stage?: number;
  scroll?: DiagramScrollMode;
  initialP?: number;
}

export interface DiagramDefinition {
  name: string;
  stages: number;
  defaultCaption: string;
  rssSummary: string;
  checkpoints?: readonly DiagramCheckpointState[];
  Component: ComponentType<DiagramComponentProps>;
  renderHtml: (options?: DiagramRenderHtmlOptions) => string;
}
