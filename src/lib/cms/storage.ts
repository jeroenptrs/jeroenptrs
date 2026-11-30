import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  HISTORY_DIRECTORY,
  compareHistoryEntries,
  parseHistoryMarkdown,
  serializeHistoryMarkdown,
  validateHistoryInput,
  type HistoryEntry,
  type HistoryWriteInput,
} from "../content/history";
import { SLUG_PATTERN, slugify } from "../content/registry";
import {
  createDefaultMap,
  summarizeResumeMap,
  validateResumeMap,
  type ResumeMapDocument,
  type ResumeMapSummary,
} from "../game/map-schema";

export const MAPS_DIRECTORY = "content/maps" as const;

export class CmsStorageError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "CmsStorageError";
    this.statusCode = statusCode;
  }
}

export interface SafeFilePath {
  absDir: string;
  absFile: string;
  relFile: string;
}

export function resolveSafeCmsFile(
  rootDir: string,
  directory: string,
  slug: string,
  extension: ".json" | ".md",
): SafeFilePath | null {
  if (!SLUG_PATTERN.test(slug)) {
    return null;
  }
  const absDir = path.resolve(rootDir, directory);
  const absFile = path.resolve(absDir, `${slug}${extension}`);
  if (!absFile.startsWith(`${absDir}${path.sep}`)) {
    return null;
  }
  return {
    absDir,
    absFile,
    relFile: path.posix.join(directory, `${slug}${extension}`),
  };
}

// ---------------------------------------------------------------------------
// Maps JSON storage (content/maps/<id>.json)
// ---------------------------------------------------------------------------

export async function listMaps(rootDir: string): Promise<ResumeMapSummary[]> {
  const absDir = path.resolve(rootDir, MAPS_DIRECTORY);
  let files: string[];
  try {
    files = await readdir(absDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const summaries: ResumeMapSummary[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const raw = await readFile(path.join(absDir, file), "utf-8");
    const parsed = validateResumeMap(JSON.parse(raw));
    summaries.push(summarizeResumeMap(parsed, path.posix.join(MAPS_DIRECTORY, file)));
  }

  return summaries.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export async function readMap(
  rootDir: string,
  id: string,
): Promise<{ map: ResumeMapDocument; filePath: string } | null> {
  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".json");
  if (!resolved) return null;

  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    const map = validateResumeMap(JSON.parse(raw));
    return { map, filePath: resolved.relFile };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export interface CreateMapPayload {
  id?: string;
  name?: string;
  width?: number;
  height?: number;
  tilesetId?: string;
  duplicateFrom?: string;
}

export async function createMap(
  rootDir: string,
  payload: CreateMapPayload,
): Promise<{ map: ResumeMapDocument; filePath: string }> {
  let baseMap: ResumeMapDocument | null = null;
  if (typeof payload.duplicateFrom === "string" && payload.duplicateFrom.trim()) {
    const source = await readMap(rootDir, payload.duplicateFrom.trim());
    if (!source) {
      throw new CmsStorageError(404, `Source map "${payload.duplicateFrom}" not found.`);
    }
    baseMap = source.map;
  }

  const rawName =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim()
      : baseMap
        ? `${baseMap.name} Copy`
        : "";
  const rawId = typeof payload.id === "string" && payload.id.trim() ? payload.id.trim() : rawName;
  const id = slugify(rawId);

  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".json");
  if (!resolved) {
    throw new CmsStorageError(
      400,
      "A valid map id (lowercase letters, numbers, hyphens) is required.",
    );
  }

  const existing = await readMap(rootDir, id);
  if (existing) {
    throw new CmsStorageError(409, `A map with id "${id}" already exists.`);
  }

  const nextMap = baseMap
    ? validateResumeMap({
        ...baseMap,
        id,
        name: rawName || id,
      })
    : createDefaultMap({
        id,
        name: rawName || id,
        width: typeof payload.width === "number" ? payload.width : undefined,
        height: typeof payload.height === "number" ? payload.height : undefined,
        tilesetId: typeof payload.tilesetId === "string" ? payload.tilesetId : undefined,
      });

  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, `${JSON.stringify(nextMap, null, 2)}\n`, "utf-8");

  return { map: nextMap, filePath: resolved.relFile };
}

export async function updateMap(
  rootDir: string,
  currentId: string,
  payload: unknown,
): Promise<{ map: ResumeMapDocument; filePath: string }> {
  const currentResolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, currentId, ".json");
  if (!currentResolved) {
    throw new CmsStorageError(400, "Invalid map id.");
  }

  const existing = await readMap(rootDir, currentId);
  if (!existing) {
    throw new CmsStorageError(404, "Map not found.");
  }

  let validated: ResumeMapDocument;
  try {
    validated = validateResumeMap(payload);
  } catch (error) {
    throw new CmsStorageError(400, error instanceof Error ? error.message : "Invalid map payload.");
  }

  const nextResolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, validated.id, ".json");
  if (!nextResolved) {
    throw new CmsStorageError(400, "Invalid target map id.");
  }

  if (validated.id !== currentId) {
    const conflict = await readMap(rootDir, validated.id);
    if (conflict) {
      throw new CmsStorageError(409, `A map with id "${validated.id}" already exists.`);
    }
  }

  await mkdir(nextResolved.absDir, { recursive: true });
  await writeFile(nextResolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");

  if (validated.id !== currentId) {
    await unlink(currentResolved.absFile);
  }

  return { map: validated, filePath: nextResolved.relFile };
}

export async function deleteMap(
  rootDir: string,
  id: string,
): Promise<{ deleted: true; id: string }> {
  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".json");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid map id.");
  }

  try {
    await unlink(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CmsStorageError(404, "Map not found.");
    }
    throw error;
  }

  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Professional History Markdown storage (content/history/<slug>.md)
// ---------------------------------------------------------------------------

export async function listHistoryEntries(rootDir: string): Promise<HistoryEntry[]> {
  const absDir = path.resolve(rootDir, HISTORY_DIRECTORY);
  let files: string[];
  try {
    files = await readdir(absDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const entries: HistoryEntry[] = [];
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    const fileSlug = file.slice(0, -3);
    const raw = await readFile(path.join(absDir, file), "utf-8");
    entries.push(parseHistoryMarkdown(raw, fileSlug, path.posix.join(HISTORY_DIRECTORY, file)));
  }

  return entries.sort(compareHistoryEntries);
}

export async function readHistoryEntry(
  rootDir: string,
  slug: string,
): Promise<HistoryEntry | null> {
  const resolved = resolveSafeCmsFile(rootDir, HISTORY_DIRECTORY, slug, ".md");
  if (!resolved) return null;

  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    return parseHistoryMarkdown(raw, slug, resolved.relFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function createHistoryEntry(
  rootDir: string,
  payload: HistoryWriteInput,
): Promise<HistoryEntry> {
  let validated: Omit<HistoryEntry, "filePath">;
  try {
    validated = validateHistoryInput(payload);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid history entry.",
    );
  }

  const resolved = resolveSafeCmsFile(rootDir, HISTORY_DIRECTORY, validated.slug, ".md");
  if (!resolved) {
    throw new CmsStorageError(
      400,
      "A valid slug (lowercase letters, numbers, hyphens) is required.",
    );
  }

  const existing = await readHistoryEntry(rootDir, validated.slug);
  if (existing) {
    throw new CmsStorageError(409, `A history entry with slug "${validated.slug}" already exists.`);
  }

  const markdown = serializeHistoryMarkdown(validated);
  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, markdown, "utf-8");

  return { ...validated, filePath: resolved.relFile };
}

export async function updateHistoryEntry(
  rootDir: string,
  currentSlug: string,
  payload: HistoryWriteInput,
): Promise<HistoryEntry> {
  const currentResolved = resolveSafeCmsFile(rootDir, HISTORY_DIRECTORY, currentSlug, ".md");
  if (!currentResolved) {
    throw new CmsStorageError(400, "Invalid slug.");
  }

  const existing = await readHistoryEntry(rootDir, currentSlug);
  if (!existing) {
    throw new CmsStorageError(404, "History entry not found.");
  }

  let validated: Omit<HistoryEntry, "filePath">;
  try {
    validated = validateHistoryInput(payload, currentSlug);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid history entry.",
    );
  }

  const nextResolved = resolveSafeCmsFile(rootDir, HISTORY_DIRECTORY, validated.slug, ".md");
  if (!nextResolved) {
    throw new CmsStorageError(400, "Invalid target slug.");
  }

  if (validated.slug !== currentSlug) {
    const conflict = await readHistoryEntry(rootDir, validated.slug);
    if (conflict) {
      throw new CmsStorageError(
        409,
        `A history entry with slug "${validated.slug}" already exists.`,
      );
    }
  }

  const markdown = serializeHistoryMarkdown(validated);
  await mkdir(nextResolved.absDir, { recursive: true });
  await writeFile(nextResolved.absFile, markdown, "utf-8");

  if (validated.slug !== currentSlug) {
    await unlink(currentResolved.absFile);
  }

  return { ...validated, filePath: nextResolved.relFile };
}

export async function deleteHistoryEntry(
  rootDir: string,
  slug: string,
): Promise<{ deleted: true; slug: string }> {
  const resolved = resolveSafeCmsFile(rootDir, HISTORY_DIRECTORY, slug, ".md");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid slug.");
  }

  try {
    await unlink(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CmsStorageError(404, "History entry not found.");
    }
    throw error;
  }

  return { deleted: true, slug };
}
