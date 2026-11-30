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
  DIALOGUE_CONFIG_PATH,
  createDefaultDialogueStyleConfig,
  resolveDialogueBitmapFontUrl,
  validateDialogueStyleConfig,
  type DialogueStyleConfig,
  type LoadedDialogueConfig,
} from "../game/dialogue-schema";
import { preprocessPngChromaKey } from "../game/png-chroma";
import { bakeMapLayers, readFreshBakedManifest, resolveSafeBakedFile } from "../game/tilemap-baker";
import {
  DEFAULT_PLAYER_SPRITE_ID,
  DEFAULT_TILESET_ID,
  createDefaultTiledMap,
  getMapDisplayName,
  getTilesetSolidIds,
  resolveGameImageUrl,
  setTiledProp,
  summarizeTiledMap,
  tilesetIdFromSource,
  tilesetSourceForId,
  validateSpriteSheetDocument,
  validateTiledMapJson,
  validateTilesetJson,
  type LoadedMapBundle,
  type MapSummary,
  type SpriteRecord,
  type SpriteSheetDocument,
  type TiledMapJson,
  type TiledTilesetJson,
  type TilesetRecord,
} from "../game/tiled-schema";

export const MAPS_DIRECTORY = "content/maps" as const;
export const TILESETS_DIRECTORY = "content/tilesets" as const;
export const SPRITES_DIRECTORY = "content/sprites" as const;
export const PRIVATE_IMAGES_DIRECTORY = "content/game/images" as const;

const SAFE_PNG_FILENAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.png$/;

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
  extension: ".json" | ".md" | ".tmj" | ".tsj",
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

export function resolveSafeImageFile(rootDir: string, fileName: string): SafeFilePath | null {
  if (!SAFE_PNG_FILENAME.test(fileName)) {
    return null;
  }
  const absDir = path.resolve(rootDir, PRIVATE_IMAGES_DIRECTORY);
  const absFile = path.resolve(absDir, fileName);
  if (!absFile.startsWith(`${absDir}${path.sep}`)) {
    return null;
  }
  return {
    absDir,
    absFile,
    relFile: path.posix.join(PRIVATE_IMAGES_DIRECTORY, fileName),
  };
}

// ---------------------------------------------------------------------------
// Private dev PNG image storage (content/game/images/<slug>.png)
// ---------------------------------------------------------------------------

export interface UploadedImageResult {
  fileName: string;
  /** Relative path usable inside content/tilesets/*.tsj and content/sprites/*.json */
  relativePath: string;
  imageUrl: string;
  width: number;
  height: number;
  keyedPixels: number;
}

export async function listPrivateImages(rootDir: string): Promise<string[]> {
  const absDir = path.resolve(rootDir, PRIVATE_IMAGES_DIRECTORY);
  try {
    const files = await readdir(absDir);
    return files.filter((f) => SAFE_PNG_FILENAME.test(f)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

export async function readPrivateImage(rootDir: string, fileName: string): Promise<Buffer | null> {
  const resolved = resolveSafeImageFile(rootDir, fileName);
  if (!resolved) return null;
  try {
    return await readFile(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function readBakedMapImage(
  rootDir: string,
  mapId: string,
  fileName: string,
): Promise<Buffer | null> {
  const resolved = resolveSafeBakedFile(rootDir, mapId, fileName);
  if (!resolved) return null;
  try {
    return await readFile(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export interface SaveImagePayload {
  fileName: string;
  dataBase64: string;
  chromaKey?: string | null;
}

export async function savePrivateImage(
  rootDir: string,
  payload: SaveImagePayload,
): Promise<UploadedImageResult> {
  const rawBase = (payload.fileName ?? "").replace(/\.png$/i, "");
  const slug = slugify(rawBase);
  const fileName = slug ? `${slug}.png` : "";
  const resolved = resolveSafeImageFile(rootDir, fileName);
  if (!resolved) {
    throw new CmsStorageError(400, "A valid PNG file name is required.");
  }

  const base64Clean = (payload.dataBase64 ?? "").replace(/^data:image\/png;base64,/i, "").trim();
  if (!base64Clean) {
    throw new CmsStorageError(400, "PNG image data is required.");
  }

  let inputBuf: Buffer;
  try {
    inputBuf = Buffer.from(base64Clean, "base64");
  } catch {
    throw new CmsStorageError(400, "Invalid base64 image payload.");
  }

  let processed: { buffer: Buffer; width: number; height: number; keyedPixels: number };
  try {
    processed = preprocessPngChromaKey(inputBuf, payload.chromaKey ?? null);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Could not process PNG image.",
    );
  }

  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, processed.buffer);

  const relativePath = `../game/images/${fileName}`;
  return {
    fileName,
    relativePath,
    imageUrl: resolveGameImageUrl(relativePath),
    width: processed.width,
    height: processed.height,
    keyedPixels: processed.keyedPixels,
  };
}

// ---------------------------------------------------------------------------
// Tilesets (.tsj under content/tilesets/<id>.tsj)
// ---------------------------------------------------------------------------

function toTilesetRecord(id: string, filePath: string, tileset: TiledTilesetJson): TilesetRecord {
  return {
    id,
    filePath,
    tileset,
    imageUrl: resolveGameImageUrl(tileset.image),
    solidTileIds: getTilesetSolidIds(tileset),
  };
}

export async function listTilesets(rootDir: string): Promise<TilesetRecord[]> {
  const absDir = path.resolve(rootDir, TILESETS_DIRECTORY);
  let files: string[];
  try {
    files = await readdir(absDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const records: TilesetRecord[] = [];
  for (const file of files) {
    if (!file.endsWith(".tsj")) continue;
    const id = file.slice(0, -4);
    const raw = await readFile(path.join(absDir, file), "utf-8");
    const parsed = validateTilesetJson(JSON.parse(raw));
    records.push(toTilesetRecord(id, path.posix.join(TILESETS_DIRECTORY, file), parsed));
  }

  return records.sort(
    (a, b) => a.tileset.name.localeCompare(b.tileset.name) || a.id.localeCompare(b.id),
  );
}

export async function readTileset(rootDir: string, id: string): Promise<TilesetRecord | null> {
  const resolved = resolveSafeCmsFile(rootDir, TILESETS_DIRECTORY, id, ".tsj");
  if (!resolved) return null;
  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    const parsed = validateTilesetJson(JSON.parse(raw));
    return toTilesetRecord(id, resolved.relFile, parsed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function createTileset(
  rootDir: string,
  payload: { id?: string; tileset: unknown },
): Promise<TilesetRecord> {
  let validated: TiledTilesetJson;
  try {
    validated = validateTilesetJson(payload.tileset);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid tileset payload.",
    );
  }

  const id = slugify(payload.id || validated.name);
  const resolved = resolveSafeCmsFile(rootDir, TILESETS_DIRECTORY, id, ".tsj");
  if (!resolved) {
    throw new CmsStorageError(
      400,
      "A valid tileset id (lowercase letters, numbers, hyphens) is required.",
    );
  }

  const existing = await readTileset(rootDir, id);
  if (existing) {
    throw new CmsStorageError(409, `A tileset with id "${id}" already exists.`);
  }

  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
  return toTilesetRecord(id, resolved.relFile, validated);
}

export async function updateTileset(
  rootDir: string,
  id: string,
  payload: unknown,
): Promise<TilesetRecord> {
  const resolved = resolveSafeCmsFile(rootDir, TILESETS_DIRECTORY, id, ".tsj");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid tileset id.");
  }
  const existing = await readTileset(rootDir, id);
  if (!existing) {
    throw new CmsStorageError(404, "Tileset not found.");
  }

  let validated: TiledTilesetJson;
  try {
    validated = validateTilesetJson(payload);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid tileset payload.",
    );
  }

  await writeFile(resolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
  return toTilesetRecord(id, resolved.relFile, validated);
}

export async function deleteTileset(
  rootDir: string,
  id: string,
): Promise<{ deleted: true; id: string }> {
  const resolved = resolveSafeCmsFile(rootDir, TILESETS_DIRECTORY, id, ".tsj");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid tileset id.");
  }
  try {
    await unlink(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CmsStorageError(404, "Tileset not found.");
    }
    throw error;
  }
  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Sprite sheets (.json under content/sprites/<id>.json)
// ---------------------------------------------------------------------------

function toSpriteRecord(filePath: string, sprite: SpriteSheetDocument): SpriteRecord {
  return {
    id: sprite.id,
    filePath,
    sprite,
    imageUrl: resolveGameImageUrl(sprite.image),
  };
}

export async function listSprites(rootDir: string): Promise<SpriteRecord[]> {
  const absDir = path.resolve(rootDir, SPRITES_DIRECTORY);
  let files: string[];
  try {
    files = await readdir(absDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const records: SpriteRecord[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const raw = await readFile(path.join(absDir, file), "utf-8");
    const parsed = validateSpriteSheetDocument(JSON.parse(raw));
    records.push(toSpriteRecord(path.posix.join(SPRITES_DIRECTORY, file), parsed));
  }

  return records.sort(
    (a, b) => a.sprite.name.localeCompare(b.sprite.name) || a.id.localeCompare(b.id),
  );
}

export async function readSprite(rootDir: string, id: string): Promise<SpriteRecord | null> {
  const resolved = resolveSafeCmsFile(rootDir, SPRITES_DIRECTORY, id, ".json");
  if (!resolved) return null;
  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    const parsed = validateSpriteSheetDocument(JSON.parse(raw));
    return toSpriteRecord(resolved.relFile, parsed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function createSprite(rootDir: string, payload: unknown): Promise<SpriteRecord> {
  let validated: SpriteSheetDocument;
  try {
    validated = validateSpriteSheetDocument(payload);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid sprite sheet payload.",
    );
  }

  const resolved = resolveSafeCmsFile(rootDir, SPRITES_DIRECTORY, validated.id, ".json");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid sprite id.");
  }
  const existing = await readSprite(rootDir, validated.id);
  if (existing) {
    throw new CmsStorageError(409, `A sprite sheet with id "${validated.id}" already exists.`);
  }

  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
  return toSpriteRecord(resolved.relFile, validated);
}

export async function updateSprite(
  rootDir: string,
  id: string,
  payload: unknown,
): Promise<SpriteRecord> {
  const currentResolved = resolveSafeCmsFile(rootDir, SPRITES_DIRECTORY, id, ".json");
  if (!currentResolved) {
    throw new CmsStorageError(400, "Invalid sprite id.");
  }
  const existing = await readSprite(rootDir, id);
  if (!existing) {
    throw new CmsStorageError(404, "Sprite sheet not found.");
  }

  let validated: SpriteSheetDocument;
  try {
    validated = validateSpriteSheetDocument(payload);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid sprite sheet payload.",
    );
  }

  const nextResolved = resolveSafeCmsFile(rootDir, SPRITES_DIRECTORY, validated.id, ".json");
  if (!nextResolved) {
    throw new CmsStorageError(400, "Invalid target sprite id.");
  }
  if (validated.id !== id) {
    const conflict = await readSprite(rootDir, validated.id);
    if (conflict) {
      throw new CmsStorageError(409, `A sprite sheet with id "${validated.id}" already exists.`);
    }
  }

  await mkdir(nextResolved.absDir, { recursive: true });
  await writeFile(nextResolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
  if (validated.id !== id) {
    await unlink(currentResolved.absFile);
  }

  return toSpriteRecord(nextResolved.relFile, validated);
}

export async function deleteSprite(
  rootDir: string,
  id: string,
): Promise<{ deleted: true; id: string }> {
  const resolved = resolveSafeCmsFile(rootDir, SPRITES_DIRECTORY, id, ".json");
  if (!resolved) {
    throw new CmsStorageError(400, "Invalid sprite id.");
  }
  try {
    await unlink(resolved.absFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CmsStorageError(404, "Sprite sheet not found.");
    }
    throw error;
  }
  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Tiled JSON Maps (.tmj under content/maps/<id>.tmj)
// ---------------------------------------------------------------------------

export async function listMaps(rootDir: string): Promise<MapSummary[]> {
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

  const summaries: MapSummary[] = [];
  for (const file of files) {
    if (!file.endsWith(".tmj")) continue;
    const id = file.slice(0, -4);
    const raw = await readFile(path.join(absDir, file), "utf-8");
    const parsed = validateTiledMapJson(JSON.parse(raw));
    summaries.push(summarizeTiledMap(id, parsed, path.posix.join(MAPS_DIRECTORY, file)));
  }

  return summaries.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export async function readMap(rootDir: string, id: string): Promise<LoadedMapBundle | null> {
  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".tmj");
  if (!resolved) return null;

  let map: TiledMapJson;
  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    map = validateTiledMapJson(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }

  const tilesets: Record<string, TilesetRecord> = {};
  for (const ref of map.tilesets) {
    const tsId = tilesetIdFromSource(ref.source);
    const found = await readTileset(rootDir, tsId);
    if (found) {
      tilesets[tsId] = found;
    }
  }

  const freshness = await readFreshBakedManifest(rootDir, id, map, tilesets);

  return {
    id,
    filePath: resolved.relFile,
    map,
    tilesets,
    baked: freshness.fresh ? freshness.manifest : null,
    bakedFresh: freshness.fresh,
    ...(freshness.reason ? { bakedReason: freshness.reason } : {}),
  };
}

export interface CreateMapPayload {
  id?: string;
  name?: string;
  width?: number;
  height?: number;
  tileSize?: number;
  tilesetId?: string;
  playerSpriteId?: string;
  duplicateFrom?: string;
}

export async function createMap(
  rootDir: string,
  payload: CreateMapPayload,
): Promise<LoadedMapBundle> {
  let baseBundle: LoadedMapBundle | null = null;
  if (typeof payload.duplicateFrom === "string" && payload.duplicateFrom.trim()) {
    baseBundle = await readMap(rootDir, payload.duplicateFrom.trim());
    if (!baseBundle) {
      throw new CmsStorageError(404, `Source map "${payload.duplicateFrom}" not found.`);
    }
  }

  const baseName = baseBundle ? getMapDisplayName(baseBundle.map, baseBundle.id) : "";
  const rawName =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim()
      : baseName
        ? `${baseName} Copy`
        : "";
  const rawId = typeof payload.id === "string" && payload.id.trim() ? payload.id.trim() : rawName;
  const id = slugify(rawId);

  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".tmj");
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

  let nextMap: TiledMapJson;
  if (baseBundle) {
    nextMap = validateTiledMapJson({
      ...baseBundle.map,
      properties: setTiledProp(baseBundle.map.properties, "name", rawName || id),
    });
  } else {
    const tilesetId =
      typeof payload.tilesetId === "string" && payload.tilesetId.trim()
        ? payload.tilesetId.trim()
        : DEFAULT_TILESET_ID;
    const tilesetRec = await readTileset(rootDir, tilesetId);
    const tileSize =
      typeof payload.tileSize === "number" && Number.isInteger(payload.tileSize)
        ? payload.tileSize
        : (tilesetRec?.tileset.tilewidth ?? 16);
    nextMap = createDefaultTiledMap({
      id,
      name: rawName || id,
      width: typeof payload.width === "number" ? payload.width : undefined,
      height: typeof payload.height === "number" ? payload.height : undefined,
      tileSize,
      tilesetId: tilesetRec ? tilesetRec.id : tilesetId,
      playerSpriteId:
        typeof payload.playerSpriteId === "string" && payload.playerSpriteId.trim()
          ? payload.playerSpriteId.trim()
          : DEFAULT_PLAYER_SPRITE_ID,
    });
  }

  await mkdir(resolved.absDir, { recursive: true });
  await writeFile(resolved.absFile, `${JSON.stringify(nextMap, null, 2)}\n`, "utf-8");

  try {
    await bakeMapLayers(rootDir, id);
  } catch (error) {
    console.warn(`[cms] Could not bake created map "${id}":`, error);
  }

  const loaded = await readMap(rootDir, id);
  if (!loaded) {
    throw new CmsStorageError(500, "Created map could not be read back.");
  }
  return loaded;
}

export async function updateMap(
  rootDir: string,
  currentId: string,
  payload: unknown,
): Promise<LoadedMapBundle> {
  const currentResolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, currentId, ".tmj");
  if (!currentResolved) {
    throw new CmsStorageError(400, "Invalid map id.");
  }

  const existing = await readMap(rootDir, currentId);
  if (!existing) {
    throw new CmsStorageError(404, "Map not found.");
  }

  let validated: TiledMapJson;
  try {
    validated = validateTiledMapJson(payload);
  } catch (error) {
    throw new CmsStorageError(400, error instanceof Error ? error.message : "Invalid map payload.");
  }

  // Ensure every referenced tileset uses the canonical relative path `../tilesets/<id>.tsj`
  validated = {
    ...validated,
    tilesets: validated.tilesets.map((ref) => ({
      firstgid: ref.firstgid,
      source: tilesetSourceForId(tilesetIdFromSource(ref.source)),
    })),
  };

  await writeFile(currentResolved.absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");

  try {
    await bakeMapLayers(rootDir, currentId);
  } catch (error) {
    console.warn(`[cms] Could not bake updated map "${currentId}":`, error);
  }

  const reloaded = await readMap(rootDir, currentId);
  if (!reloaded) {
    throw new CmsStorageError(500, "Saved map could not be read back.");
  }
  return reloaded;
}

export async function deleteMap(
  rootDir: string,
  id: string,
): Promise<{ deleted: true; id: string }> {
  const resolved = resolveSafeCmsFile(rootDir, MAPS_DIRECTORY, id, ".tmj");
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

// ---------------------------------------------------------------------------
// Dialogue Overlay UI Config (content/ui/dialogue.json)
// ---------------------------------------------------------------------------

async function hydrateDialogueConfig(
  rootDir: string,
  config: DialogueStyleConfig,
): Promise<LoadedDialogueConfig> {
  const tilesetId = tilesetIdFromSource(config.tileset);
  const tileset = await readTileset(rootDir, tilesetId);
  const arrowSprite = config.arrow.spriteId
    ? await readSprite(rootDir, config.arrow.spriteId)
    : null;
  return {
    filePath: DIALOGUE_CONFIG_PATH,
    config,
    tileset,
    bitmapFontUrl: resolveDialogueBitmapFontUrl(config),
    arrowSprite,
  };
}

export async function readDialogueConfig(rootDir: string): Promise<LoadedDialogueConfig> {
  const absFile = path.resolve(rootDir, DIALOGUE_CONFIG_PATH);
  let config: DialogueStyleConfig;
  try {
    const raw = await readFile(absFile, "utf-8");
    config = validateDialogueStyleConfig(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      config = createDefaultDialogueStyleConfig();
    } else {
      throw error;
    }
  }
  return hydrateDialogueConfig(rootDir, config);
}

export async function writeDialogueConfig(
  rootDir: string,
  payload: unknown,
): Promise<LoadedDialogueConfig> {
  let validated: DialogueStyleConfig;
  try {
    validated = validateDialogueStyleConfig(payload);
  } catch (error) {
    throw new CmsStorageError(
      400,
      error instanceof Error ? error.message : "Invalid dialogue config.",
    );
  }

  const absFile = path.resolve(rootDir, DIALOGUE_CONFIG_PATH);
  await mkdir(path.dirname(absFile), { recursive: true });
  await writeFile(absFile, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
  return hydrateDialogueConfig(rootDir, validated);
}
