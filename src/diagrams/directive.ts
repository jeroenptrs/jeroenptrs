export type DiagramScrollMode = "h2";

export interface ParsedDiagramDirective {
  name: string;
  caption?: string;
  scroll?: DiagramScrollMode;
}

export interface ParsedCheckpointDirective {
  step: string;
}

const DIAGRAM_LINE_RE = /^[ \t]*::diagram\{([^}\r\n]+)\}[ \t]*(?:\r?\n|$)/;
const CHECKPOINT_INLINE_RE = /^:checkpoint\{([^}\r\n]+)\}/;
const ATTR_RE = /([a-zA-Z][a-zA-Z0-9_-]*)=(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s}]+))/g;
const VALID_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseDirectiveAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  ATTR_RE.lastIndex = 0;

  let attrMatch = ATTR_RE.exec(attrText);
  while (attrMatch !== null) {
    const key = attrMatch[1];
    const doubleQuoted = attrMatch[2];
    const singleQuoted = attrMatch[3];
    const bare = attrMatch[4];
    const rawValue = doubleQuoted ?? singleQuoted ?? bare ?? "";
    attrs[key] = rawValue.replace(/\\(["'\\])/g, "$1");
    attrMatch = ATTR_RE.exec(attrText);
  }

  return attrs;
}

export function normalizeCheckpointId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
}

export function parseDiagramDirective(rawLine: string): ParsedDiagramDirective | null {
  const match = DIAGRAM_LINE_RE.exec(rawLine);
  if (!match) return null;

  const attrText = match[1].trim();
  if (!attrText) return null;

  const attrs = parseDirectiveAttrs(attrText);

  const name = attrs.name?.trim();
  if (!name || !VALID_NAME_RE.test(name)) {
    return null;
  }

  const result: ParsedDiagramDirective = { name };

  const caption = attrs.caption?.trim();
  if (caption) {
    result.caption = caption;
  }

  const scroll = attrs.scroll?.trim();
  if (scroll === "h2") {
    result.scroll = "h2";
  }

  return result;
}

export function matchDiagramDirectiveAtStart(
  src: string,
): { raw: string; directive: ParsedDiagramDirective } | null {
  const match = DIAGRAM_LINE_RE.exec(src);
  if (!match) return null;

  const directive = parseDiagramDirective(match[0]);
  if (!directive) return null;

  return { raw: match[0], directive };
}

export function parseCheckpointDirective(raw: string): ParsedCheckpointDirective | null {
  const match = CHECKPOINT_INLINE_RE.exec(raw);
  if (!match) return null;

  const attrText = match[1].trim();
  if (!attrText) return null;

  const attrs = parseDirectiveAttrs(attrText);
  const rawStep = attrs.step ?? attrs.state ?? attrs.name;
  if (!rawStep) return null;

  const step = normalizeCheckpointId(rawStep);
  if (!step || !VALID_NAME_RE.test(step)) {
    return null;
  }

  return { step };
}

export function matchCheckpointDirectiveAtStart(
  src: string,
): { raw: string; directive: ParsedCheckpointDirective } | null {
  const match = CHECKPOINT_INLINE_RE.exec(src);
  if (!match) return null;

  const directive = parseCheckpointDirective(match[0]);
  if (!directive) return null;

  return { raw: match[0], directive };
}
