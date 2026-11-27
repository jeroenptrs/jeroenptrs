import type { FrontmatterRecord, FrontmatterValue } from "./types";

export interface ParsedMarkdownDocument {
  frontmatter: FrontmatterRecord;
  body: string;
}

const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function parseScalarValue(rawValue: string): FrontmatterValue {
  const trimmed = rawValue.trim();

  if (trimmed === "true") return true;
  if (trimmed === "false") return false;

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    const quote = trimmed[0];
    const inner = trimmed.slice(1, -1);
    if (quote === '"') {
      return inner.replace(/\\(["\\])/g, "$1");
    }
    return inner.replace(/''/g, "'");
  }

  return trimmed;
}

export function parseMarkdownDocument(raw: string): ParsedMarkdownDocument {
  const normalized = raw.replace(/^\uFEFF/, "");
  const match = FRONTMATTER_BLOCK_RE.exec(normalized);

  if (!match) {
    return {
      frontmatter: {},
      body: normalized.trimStart(),
    };
  }

  const frontmatter: FrontmatterRecord = {};
  const lines = match[1].split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;

    const key = line.slice(0, colonIndex).trim();
    const rawValue = line.slice(colonIndex + 1);
    if (!key) continue;

    frontmatter[key] = parseScalarValue(rawValue);
  }

  const body = normalized.slice(match[0].length).replace(/^\r?\n/, "");
  return { frontmatter, body };
}

function serializeScalarValue(value: FrontmatterValue): string {
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  const str = String(value);
  if (str === "") {
    return '""';
  }

  const needsQuotes =
    str === "true" ||
    str === "false" ||
    str === "null" ||
    /^[\s]|[\s]$/.test(str) ||
    /[:#{}[\],&*?|>!%@`"'\\]/.test(str);

  if (needsQuotes) {
    const escaped = str.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}"`;
  }

  return str;
}

export function serializeMarkdownDocument(
  frontmatter: FrontmatterRecord,
  body: string,
  fieldOrder?: readonly string[],
): string {
  const orderedKeys: string[] = [];

  if (fieldOrder) {
    for (const key of fieldOrder) {
      if (key in frontmatter) {
        orderedKeys.push(key);
      }
    }
  }

  for (const key of Object.keys(frontmatter)) {
    if (!orderedKeys.includes(key)) {
      orderedKeys.push(key);
    }
  }

  const lines = orderedKeys.map((key) => `${key}: ${serializeScalarValue(frontmatter[key])}`);

  const normalizedBody = body.replace(/\r\n/g, "\n").trimEnd();
  if (!normalizedBody) {
    return `---\n${lines.join("\n")}\n---\n`;
  }

  return `---\n${lines.join("\n")}\n---\n\n${normalizedBody}\n`;
}
