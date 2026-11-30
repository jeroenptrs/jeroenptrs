import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractTileFlags, stripTileFlags } from "../../engine";
import { SLUG_PATTERN } from "../content/registry";
import {
  BAKER_VERSION,
  DEFAULT_MAX_BAKED_CHUNK_PX,
  computeBakedChunkRects,
  mapFlippedTilePixel,
  resolveMapLayerPlans,
  type BakedChunkEntry,
  type BakedLayerEntry,
  type BakedMapManifest,
} from "./baked-manifest";
import { decodePng, encodePng, type DecodedPng } from "./png-chroma";
import {
  tilesetIdFromSource,
  validateTiledMapJson,
  validateTilesetJson,
  type TiledMapJson,
  type TiledTileLayerJson,
  type TilesetRecord,
} from "./tiled-schema";

export const BAKED_MAPS_DIRECTORY = "content/game/baked" as const;

const SAFE_BAKED_PNG = /^[a-z0-9]+(?:-[a-z0-9]+)*\.png$/;

export interface MapSourceFingerprint {
  sourceHash: string;
  sources: Record<string, string>;
}

export interface FreshnessResult {
  fresh: boolean;
  manifest: BakedMapManifest | null;
  reason?: string;
}

export interface BakeMapResult {
  mapId: string;
  status: "baked" | "up-to-date";
  manifest: BakedMapManifest;
  writtenFiles: number;
}

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Resolves a tileset's `image` path (relative to `content/tilesets/<id>.tsj`)
 * to a repository-relative file path under `content/` or `public/`.
 */
export function resolveTilesetImageDiskPath(
  rootDir: string,
  tilesetImage: string,
): {
  absPath: string;
  relPath: string;
} {
  const tilesetsDir = path.resolve(rootDir, "content/tilesets");
  const absPath = path.resolve(tilesetsDir, tilesetImage);
  const absRoot = path.resolve(rootDir);
  if (!absPath.startsWith(`${absRoot}${path.sep}`)) {
    throw new Error(`Tileset image "${tilesetImage}" escapes repository root.`);
  }
  const relPath = path.relative(absRoot, absPath).replace(/\\/g, "/");
  return { absPath, relPath };
}

export function resolveSafeBakedDir(
  rootDir: string,
  mapId: string,
): {
  absDir: string;
  relDir: string;
} | null {
  if (!SLUG_PATTERN.test(mapId)) return null;
  const baseDir = path.resolve(rootDir, BAKED_MAPS_DIRECTORY);
  const absDir = path.resolve(baseDir, mapId);
  if (!absDir.startsWith(`${baseDir}${path.sep}`)) return null;
  return {
    absDir,
    relDir: path.posix.join(BAKED_MAPS_DIRECTORY, mapId),
  };
}

export function resolveSafeBakedFile(
  rootDir: string,
  mapId: string,
  fileName: string,
): { absFile: string; relFile: string } | null {
  if (!SAFE_BAKED_PNG.test(fileName)) return null;
  const dir = resolveSafeBakedDir(rootDir, mapId);
  if (!dir) return null;
  const absFile = path.resolve(dir.absDir, fileName);
  if (!absFile.startsWith(`${dir.absDir}${path.sep}`)) return null;
  return {
    absFile,
    relFile: path.posix.join(dir.relDir, fileName),
  };
}

/**
 * Computes a deterministic content-addressed SHA-256 fingerprint across the baker
 * version, the `.tmj` map file, every referenced `.tsj` tileset, and every tileset PNG.
 */
export async function computeMapSourceFingerprint(
  rootDir: string,
  mapId: string,
  map: TiledMapJson,
  tilesets: Readonly<Record<string, TilesetRecord>>,
): Promise<MapSourceFingerprint> {
  const sources: Record<string, string> = {};
  const mapRel = path.posix.join("content/maps", `${mapId}.tmj`);
  const mapBuf = await readFile(path.resolve(rootDir, mapRel));
  sources[mapRel] = sha256(mapBuf);

  const seenTilesets = new Set<string>();
  for (const ref of map.tilesets) {
    const tsId = tilesetIdFromSource(ref.source);
    if (seenTilesets.has(tsId)) continue;
    seenTilesets.add(tsId);

    const tsRel = path.posix.join("content/tilesets", `${tsId}.tsj`);
    const tsBuf = await readFile(path.resolve(rootDir, tsRel));
    sources[tsRel] = sha256(tsBuf);

    const tsRec = tilesets[tsId];
    const imageField =
      tsRec?.tileset.image ?? validateTilesetJson(JSON.parse(tsBuf.toString("utf-8"))).image;
    const { absPath, relPath } = resolveTilesetImageDiskPath(rootDir, imageField);
    const imgBuf = await readFile(absPath);
    sources[relPath] = sha256(imgBuf);
  }

  const orderedEntries = Object.entries(sources).sort(([a], [b]) => a.localeCompare(b));
  const composite = `baker-v${BAKER_VERSION}\n${orderedEntries.map(([k, v]) => `${k}=${v}`).join("\n")}\n`;
  return {
    sourceHash: sha256(composite),
    sources,
  };
}

async function fileExists(absPath: string): Promise<boolean> {
  try {
    const info = await stat(absPath);
    return info.isFile();
  } catch {
    return false;
  }
}

/**
 * Reads `content/game/baked/<mapId>/manifest.json` and verifies that:
 * 1. `version` matches `BAKER_VERSION`,
 * 2. `sourceHash` matches the live `.tmj`, `.tsj`, and tileset PNG bytes, and
 * 3. every chunk PNG referenced by the manifest exists on disk.
 */
export async function readFreshBakedManifest(
  rootDir: string,
  mapId: string,
  map: TiledMapJson,
  tilesets: Readonly<Record<string, TilesetRecord>>,
): Promise<FreshnessResult> {
  const bakedDir = resolveSafeBakedDir(rootDir, mapId);
  if (!bakedDir) {
    return { fresh: false, manifest: null, reason: `Invalid map id "${mapId}".` };
  }

  const manifestAbs = path.join(bakedDir.absDir, "manifest.json");
  let manifest: BakedMapManifest;
  try {
    const raw = await readFile(manifestAbs, "utf-8");
    manifest = JSON.parse(raw) as BakedMapManifest;
  } catch {
    return { fresh: false, manifest: null, reason: "Baked manifest missing or unreadable." };
  }

  if (manifest.version !== BAKER_VERSION) {
    return {
      fresh: false,
      manifest: null,
      reason: `Baked manifest version ${String(manifest.version)} !== ${BAKER_VERSION}.`,
    };
  }
  if (manifest.mapId !== mapId || !Array.isArray(manifest.layers)) {
    return { fresh: false, manifest: null, reason: "Baked manifest structure invalid." };
  }

  let fingerprint: MapSourceFingerprint;
  try {
    fingerprint = await computeMapSourceFingerprint(rootDir, mapId, map, tilesets);
  } catch (error) {
    return {
      fresh: false,
      manifest: null,
      reason: error instanceof Error ? error.message : "Could not hash map sources.",
    };
  }

  if (manifest.sourceHash !== fingerprint.sourceHash) {
    return { fresh: false, manifest: null, reason: "Baked manifest source hash is stale." };
  }

  for (const layer of manifest.layers) {
    for (const chunk of layer.chunks) {
      const resolved = resolveSafeBakedFile(rootDir, mapId, chunk.file);
      if (!resolved || !(await fileExists(resolved.absFile))) {
        return {
          fresh: false,
          manifest: null,
          reason: `Baked chunk file "${chunk.file}" is missing.`,
        };
      }
    }
  }

  return { fresh: true, manifest };
}

interface LoadedTilesetPixels {
  firstgid: number;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  tileCount: number;
  margin: number;
  spacing: number;
  png: DecodedPng;
}

function findTilesetPixels(
  tilesets: readonly LoadedTilesetPixels[],
  gid: number,
): LoadedTilesetPixels | undefined {
  let found: LoadedTilesetPixels | undefined;
  for (const ts of tilesets) {
    if (ts.firstgid > gid) break;
    found = ts;
  }
  if (!found || gid >= found.firstgid + found.tileCount) return undefined;
  return found;
}

/**
 * Alpha-blits one tile from `ts.png` onto `dst` at `(dstX, dstY)` with exact
 * nearest-neighbour integer pixel alignment and Tiled 3-bit flip/rotation support.
 */
function blitTileToLayerBuffer(
  ts: LoadedTilesetPixels,
  gid: number,
  flags: number,
  dst: DecodedPng,
  dstX: number,
  dstY: number,
): void {
  const local = gid - ts.firstgid;
  const col = local % ts.columns;
  const row = Math.floor(local / ts.columns);
  const srcOriginX = ts.margin + col * (ts.tileWidth + ts.spacing);
  const srcOriginY = ts.margin + row * (ts.tileHeight + ts.spacing);

  for (let sy = 0; sy < ts.tileHeight; sy++) {
    const py = srcOriginY + sy;
    if (py < 0 || py >= ts.png.height) continue;
    for (let sx = 0; sx < ts.tileWidth; sx++) {
      const px = srcOriginX + sx;
      if (px < 0 || px >= ts.png.width) continue;

      const si = (py * ts.png.width + px) * 4;
      const sa = ts.png.rgba[si + 3];
      if (sa === 0) continue;

      const { dx, dy } = mapFlippedTilePixel(sx, sy, ts.tileWidth, ts.tileHeight, flags);
      const tx = dstX + dx;
      const ty = dstY + dy;
      if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;

      const di = (ty * dst.width + tx) * 4;
      const sr = ts.png.rgba[si];
      const sg = ts.png.rgba[si + 1];
      const sb = ts.png.rgba[si + 2];

      if (sa === 255 || dst.rgba[di + 3] === 0) {
        dst.rgba[di] = sr;
        dst.rgba[di + 1] = sg;
        dst.rgba[di + 2] = sb;
        dst.rgba[di + 3] = sa;
      } else {
        // Straight Porter-Duff source-over for semi-transparent pixels
        const inv = 255 - sa;
        const da = dst.rgba[di + 3];
        const outA = sa + Math.round((da * inv) / 255);
        if (outA > 0) {
          dst.rgba[di] = Math.round((sr * sa + dst.rgba[di] * da * (inv / 255)) / outA);
          dst.rgba[di + 1] = Math.round((sg * sa + dst.rgba[di + 1] * da * (inv / 255)) / outA);
          dst.rgba[di + 2] = Math.round((sb * sa + dst.rgba[di + 2] * da * (inv / 255)) / outA);
          dst.rgba[di + 3] = outA;
        }
      }
    }
  }
}

function cropRgba(
  src: DecodedPng,
  x: number,
  y: number,
  width: number,
  height: number,
): DecodedPng {
  const rgba = new Uint8Array(width * height * 4);
  const srcRowBytes = src.width * 4;
  const dstRowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    const sOff = (y + row) * srcRowBytes + x * 4;
    const dOff = row * dstRowBytes;
    rgba.set(src.rgba.subarray(sOff, sOff + dstRowBytes), dOff);
  }
  return { width, height, rgba };
}

/**
 * Renders one tile layer into a native-resolution RGBA buffer (1:1 integer pixels).
 */
export function renderTileLayerToRgba(
  map: TiledMapJson,
  layer: TiledTileLayerJson,
  loadedTilesets: readonly LoadedTilesetPixels[],
): DecodedPng {
  const width = map.width * map.tilewidth;
  const height = map.height * map.tileheight;
  const dst: DecodedPng = {
    width,
    height,
    rgba: new Uint8Array(width * height * 4),
  };

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const rawGid = layer.data[idx] ?? 0;
      const gid = stripTileFlags(rawGid);
      if (gid === 0) continue;
      const ts = findTilesetPixels(loadedTilesets, gid);
      if (!ts) continue;
      const flags = extractTileFlags(rawGid);
      const dstX = x * map.tilewidth;
      // Match Tiled & TileLayer.tsx: tiles taller than the map grid align to the bottom.
      const dstY = (y + 1) * map.tileheight - ts.tileHeight;
      blitTileToLayerBuffer(ts, gid, flags, dst, dstX, dstY);
    }
  }

  return dst;
}

/**
 * Bakes all static visual tile layers of `mapId` to `content/game/baked/<mapId>/`
 * along with `manifest.json`. Idempotent: skips writing when the existing manifest
 * is already fresh (unless `force: true`).
 */
export async function bakeMapLayers(
  rootDir: string,
  mapId: string,
  options: { force?: boolean; maxChunkPx?: number } = {},
): Promise<BakeMapResult> {
  const { force = false, maxChunkPx = DEFAULT_MAX_BAKED_CHUNK_PX } = options;
  const bakedDir = resolveSafeBakedDir(rootDir, mapId);
  if (!bakedDir) {
    throw new Error(`Invalid map id "${mapId}".`);
  }

  const mapAbs = path.resolve(rootDir, "content/maps", `${mapId}.tmj`);
  const mapRaw = await readFile(mapAbs, "utf-8");
  const map = validateTiledMapJson(JSON.parse(mapRaw));

  // Load tileset JSON records for hashing and pixel decoding
  const tilesetRecords: Record<string, TilesetRecord> = {};
  const loadedTilesets: LoadedTilesetPixels[] = [];

  for (const ref of map.tilesets) {
    const tsId = tilesetIdFromSource(ref.source);
    const tsRel = path.posix.join("content/tilesets", `${tsId}.tsj`);
    const tsRaw = await readFile(path.resolve(rootDir, tsRel), "utf-8");
    const tsJson = validateTilesetJson(JSON.parse(tsRaw));
    tilesetRecords[tsId] = {
      id: tsId,
      filePath: tsRel,
      tileset: tsJson,
      imageUrl: "",
      solidTileIds: [],
    };
    const { absPath } = resolveTilesetImageDiskPath(rootDir, tsJson.image);
    const imgBuf = await readFile(absPath);
    const decoded = decodePng(imgBuf);
    loadedTilesets.push({
      firstgid: ref.firstgid,
      tileWidth: tsJson.tilewidth,
      tileHeight: tsJson.tileheight,
      columns: tsJson.columns,
      tileCount: tsJson.tilecount,
      margin: tsJson.margin,
      spacing: tsJson.spacing,
      png: decoded,
    });
  }
  loadedTilesets.sort((a, b) => a.firstgid - b.firstgid);

  if (!force) {
    const existing = await readFreshBakedManifest(rootDir, mapId, map, tilesetRecords);
    if (existing.fresh && existing.manifest && existing.manifest.chunkMaxPx === maxChunkPx) {
      return {
        mapId,
        status: "up-to-date",
        manifest: existing.manifest,
        writtenFiles: 0,
      };
    }
  }

  const fingerprint = await computeMapSourceFingerprint(rootDir, mapId, map, tilesetRecords);
  const shortHash = fingerprint.sourceHash.slice(0, 10);
  const plans = resolveMapLayerPlans(map);

  const mapWidthPx = map.width * map.tilewidth;
  const mapHeightPx = map.height * map.tileheight;
  const chunkRects = computeBakedChunkRects(mapWidthPx, mapHeightPx, maxChunkPx);
  const isChunked = chunkRects.length > 1;

  await mkdir(bakedDir.absDir, { recursive: true });

  const bakedLayers: BakedLayerEntry[] = [];
  const keepFiles = new Set<string>(["manifest.json"]);
  let writtenFiles = 0;

  for (const plan of plans) {
    if (!plan.bake) continue;
    const layer = map.layers[plan.layerIndex];
    if (!layer || layer.type !== "tilelayer") continue;

    const fullRgba = renderTileLayerToRgba(map, layer, loadedTilesets);
    const chunks: BakedChunkEntry[] = [];

    for (const rect of chunkRects) {
      const fileName = isChunked
        ? `${plan.slug}-c${rect.col}-r${rect.row}.png`
        : `${plan.slug}.png`;
      const chunkRgba = isChunked
        ? cropRgba(fullRgba, rect.x, rect.y, rect.width, rect.height)
        : fullRgba;
      const pngBuf = encodePng(chunkRgba);
      await writeFile(path.join(bakedDir.absDir, fileName), pngBuf);
      keepFiles.add(fileName);
      writtenFiles += 1;

      chunks.push({
        file: fileName,
        src: `/__cms/assets/baked/${encodeURIComponent(mapId)}/${encodeURIComponent(fileName)}?h=${shortHash}`,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      });
    }

    bakedLayers.push({
      layerIndex: plan.layerIndex,
      name: plan.name,
      slug: plan.slug,
      depthBand: plan.depthBand,
      z: plan.z,
      opacity: plan.opacity,
      width: mapWidthPx,
      height: mapHeightPx,
      chunks,
      animation: plan.animation,
    });
  }

  const manifest: BakedMapManifest = {
    version: BAKER_VERSION,
    mapId,
    sourceHash: fingerprint.sourceHash,
    sources: fingerprint.sources,
    chunkMaxPx: maxChunkPx,
    mapWidthPx,
    mapHeightPx,
    layers: bakedLayers,
    bakedAt: new Date().toISOString(),
  };

  await writeFile(
    path.join(bakedDir.absDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf-8",
  );
  writtenFiles += 1;

  // Remove orphaned PNGs left over from renamed/removed layers or old chunking
  const existingEntries = await readdir(bakedDir.absDir);
  for (const entry of existingEntries) {
    if (!keepFiles.has(entry) && entry.endsWith(".png")) {
      await unlink(path.join(bakedDir.absDir, entry));
    }
  }

  return {
    mapId,
    status: "baked",
    manifest,
    writtenFiles,
  };
}

/**
 * Bakes all `.tmj` maps under `content/maps/`.
 */
export async function bakeAllMaps(
  rootDir: string,
  options: { force?: boolean; maxChunkPx?: number } = {},
): Promise<BakeMapResult[]> {
  const mapsDir = path.resolve(rootDir, "content/maps");
  let files: string[];
  try {
    files = await readdir(mapsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const mapIds = files
    .filter((f) => f.endsWith(".tmj"))
    .map((f) => f.slice(0, -4))
    .sort();

  const results: BakeMapResult[] = [];
  for (const id of mapIds) {
    results.push(await bakeMapLayers(rootDir, id, options));
  }
  return results;
}
