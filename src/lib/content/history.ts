import { parseMarkdownDocument, serializeMarkdownDocument } from "./frontmatter";
import { SLUG_PATTERN, slugify } from "./registry";
import type { FrontmatterRecord } from "./types";

export const HISTORY_DIRECTORY = "content/history" as const;

export interface HistoryLink {
  label: string;
  url: string;
}

export interface HistoryEntry {
  slug: string;
  filePath: string;
  company: string;
  title: string;
  startDate: string;
  endDate: string;
  location: string;
  order: number;
  links: HistoryLink[];
  /** Optional short line for later in-game NPC/sign dialogue. */
  dialogue: string;
  /** Markdown description and highlights. */
  body: string;
}

export interface HistoryWriteInput {
  slug?: string;
  company?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  location?: string;
  order?: number | string;
  links?: HistoryLink[] | string;
  dialogue?: string;
  body?: string;
}

const HISTORY_FIELD_ORDER = [
  "company",
  "title",
  "startDate",
  "endDate",
  "location",
  "order",
  "links",
  "dialogue",
  "slug",
] as const;

const DATE_PATTERN = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

function expandStartDateBound(value: string): string {
  if (/^\d{4}$/.test(value)) return `${value}-01-01`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-01`;
  return value;
}

function expandEndDateBound(value: string): string {
  if (/^\d{4}$/.test(value)) return `${value}-12-31`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-31`;
  return value;
}

export function parseHistoryLinks(raw: unknown): HistoryLink[] {
  if (Array.isArray(raw)) {
    const parsed: HistoryLink[] = [];
    for (const item of raw) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const url = typeof record.url === "string" ? record.url.trim() : "";
      const label = typeof record.label === "string" ? record.label.trim() : "";
      if (!url) continue;
      parsed.push({ label: label || url, url });
    }
    return parsed;
  }

  if (typeof raw !== "string" || !raw.trim()) {
    return [];
  }

  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const pipe = part.indexOf("|");
      if (pipe === -1) {
        return { label: part, url: part };
      }
      const label = part.slice(0, pipe).trim();
      const url = part.slice(pipe + 1).trim();
      return { label: label || url, url };
    })
    .filter((link) => Boolean(link.url));
}

export function serializeHistoryLinks(links: readonly HistoryLink[]): string {
  return links
    .map((link) => {
      const label = link.label.replace(/[|;]/g, " ").trim();
      const url = link.url.replace(/[|;]/g, "").trim();
      if (!url) return "";
      return label && label !== url ? `${label} | ${url}` : url;
    })
    .filter(Boolean)
    .join(" ; ");
}

function parseOrder(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function validateHistoryInput(
  input: HistoryWriteInput,
  fallbackSlug?: string,
): Omit<HistoryEntry, "filePath"> {
  const company = typeof input.company === "string" ? input.company.trim() : "";
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const startDate = typeof input.startDate === "string" ? input.startDate.trim() : "";
  const endDate = typeof input.endDate === "string" ? input.endDate.trim() : "";
  const location = typeof input.location === "string" ? input.location.trim() : "";
  const dialogue = typeof input.dialogue === "string" ? input.dialogue.trim() : "";
  const body = typeof input.body === "string" ? input.body.replace(/\r\n/g, "\n").trimEnd() : "";
  const order = parseOrder(input.order);
  const links = parseHistoryLinks(input.links);

  if (!company) {
    throw new Error("Company is required.");
  }
  if (!title) {
    throw new Error("Title is required.");
  }
  if (!startDate || !DATE_PATTERN.test(startDate)) {
    throw new Error("Start date must use YYYY, YYYY-MM, or YYYY-MM-DD format.");
  }
  if (endDate && !DATE_PATTERN.test(endDate)) {
    throw new Error("End date must be empty or use YYYY, YYYY-MM, or YYYY-MM-DD format.");
  }
  if (endDate && expandEndDateBound(endDate) < expandStartDateBound(startDate)) {
    throw new Error("End date cannot be earlier than start date.");
  }

  for (const link of links) {
    if (!/^https?:\/\/\S+$/i.test(link.url)) {
      throw new Error(`Link URL "${link.url}" must start with http:// or https://.`);
    }
  }

  const rawSlug = typeof input.slug === "string" && input.slug.trim() ? input.slug : "";
  const slug = slugify(rawSlug || fallbackSlug || `${company}-${title}`);
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error("A valid slug (lowercase letters, numbers, hyphens) is required.");
  }

  return {
    slug,
    company,
    title,
    startDate,
    endDate,
    location,
    order,
    links,
    dialogue,
    body,
  };
}

export function parseHistoryMarkdown(
  raw: string,
  fileSlug: string,
  filePath: string,
): HistoryEntry {
  const { frontmatter, body } = parseMarkdownDocument(raw);

  const str = (key: string): string => {
    const value = frontmatter[key];
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  };

  const slug = slugify(str("slug")) || fileSlug;

  return {
    slug,
    filePath,
    company: str("company"),
    title: str("title") || slug,
    startDate: str("startDate"),
    endDate: str("endDate"),
    location: str("location"),
    order: parseOrder(frontmatter.order),
    links: parseHistoryLinks(frontmatter.links),
    dialogue: str("dialogue"),
    body: body.trimEnd(),
  };
}

export function serializeHistoryMarkdown(entry: Omit<HistoryEntry, "filePath">): string {
  const frontmatter: FrontmatterRecord = {
    company: entry.company,
    title: entry.title,
    startDate: entry.startDate,
    endDate: entry.endDate,
    location: entry.location,
    order: String(entry.order),
    links: serializeHistoryLinks(entry.links),
    dialogue: entry.dialogue,
    slug: entry.slug,
  };

  return serializeMarkdownDocument(frontmatter, entry.body, HISTORY_FIELD_ORDER);
}

export function compareHistoryEntries(a: HistoryEntry, b: HistoryEntry): number {
  if (a.order !== b.order) return a.order - b.order;
  const dateCmp = b.startDate.localeCompare(a.startDate);
  if (dateCmp !== 0) return dateCmp;
  return a.slug.localeCompare(b.slug);
}

const monthYearFormatter = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatHistoryDatePart(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}$/.test(trimmed)) return trimmed;
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const parsed = new Date(Date.UTC(year, month, 1));
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return monthYearFormatter.format(parsed);
}

export function formatHistoryDateRange(startDate: string, endDate: string): string {
  if (!startDate) return "";
  return endDate ? `${startDate} – ${endDate}` : `${startDate} – Present`;
}

/**
 * Formats a history date range for public display (e.g. "2021 – 2025",
 * "2021 – Present", or "Jan 2025 – Present").
 */
export function formatHistoryDisplayRange(startDate: string, endDate: string): string {
  if (!startDate) return "";
  const start = formatHistoryDatePart(startDate);
  const end = endDate ? formatHistoryDatePart(endDate) : "Present";
  return `${start} – ${end}`;
}
