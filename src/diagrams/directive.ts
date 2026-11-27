export type DiagramScrollMode = "h2";

export interface ParsedDiagramDirective {
  name: string;
  caption?: string;
  scroll?: DiagramScrollMode;
}

const DIAGRAM_LINE_RE = /^[ \t]*::diagram\{([^}\r\n]+)\}[ \t]*(?:\r?\n|$)/;
const ATTR_RE = /([a-zA-Z][a-zA-Z0-9_-]*)=(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s}]+))/g;
const VALID_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseDiagramDirective(rawLine: string): ParsedDiagramDirective | null {
  const match = DIAGRAM_LINE_RE.exec(rawLine);
  if (!match) return null;

  const attrText = match[1].trim();
  if (!attrText) return null;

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

/**
 * Extracts all ::diagram{...} directives outside fenced code blocks.
 */
export function extractDiagramDirectives(markdown: string): ParsedDiagramDirective[] {
  const lines = markdown.split(/\r?\n/);
  const directives: ParsedDiagramDirective[] = [];
  let inCodeFence = false;

  for (const line of lines) {
    if (/^[ \t]*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const parsed = parseDiagramDirective(line);
    if (parsed) {
      directives.push(parsed);
    }
  }

  return directives;
}
