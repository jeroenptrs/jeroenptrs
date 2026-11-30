import type { BakedChunk, BakedLayerAnimation } from "../../engine";
import { slugify } from "../content/registry";
import type {
  TiledLayerJson,
  TiledMapJson,
  TiledProperty,
  TiledTileLayerJson,
} from "./tiled-schema";

export const BAKER_VERSION = 1 as const;
/**
 * Safe maximum baked image edge in native pixels (kept <= 2048px, well below
 * Safari's ~4096px GPU layer texture limit documented in `docs/engine.md`).
 */
export const DEFAULT_MAX_BAKED_CHUNK_PX = 2048;

/** Stacking z-index of the sprite plane between `below` and `above` tile layers. */
export const SPRITE_LAYER_Z = 100;

export type LayerDepthBand = "below" | "above";

export interface LayerAnimationMeta extends BakedLayerAnimation {
  animated: boolean;
}

export interface ResolvedLayerPlan {
  /** Position of this layer within `map.layers` (for deterministic stacking & file naming). */
  layerIndex: number;
  name: string;
  /** Safe filesystem slug unique within the map. */
  slug: string;
  /** True when the layer should be baked to static PNG(s); false keeps it as live `<TileLayer>`. */
  bake: boolean;
  depthBand: LayerDepthBand;
  /** Resolved CSS z-index inside `<Camera>` (`below` < `SPRITE_LAYER_Z` < `above`, or explicit int). */
  z: number;
  opacity: number;
  /** Preserved & validated animation metadata (if configured via Tiled custom props). */
  animation: LayerAnimationMeta | null;
}

export interface BakedChunkEntry extends BakedChunk {
  /** File name inside `content/game/baked/<mapId>/`. */
  file: string;
}

export interface BakedLayerEntry {
  layerIndex: number;
  name: string;
  slug: string;
  depthBand: LayerDepthBand;
  z: number;
  opacity: number;
  width: number;
  height: number;
  chunks: BakedChunkEntry[];
  animation: LayerAnimationMeta | null;
}

export interface BakedMapManifest {
  version: number;
  mapId: string;
  sourceHash: string;
  /** Relative source file paths (`content/...` or `public/...`) mapped to SHA-256 hex digests. */
  sources: Record<string, string>;
  chunkMaxPx: number;
  mapWidthPx: number;
  mapHeightPx: number;
  layers: BakedLayerEntry[];
  bakedAt: string;
}

const ABOVE_NAME_PATTERN = /\b(overhead|roof|roofs|foliage|canopy|foreground|above)\b/i;

function findProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
): TiledProperty | undefined {
  return properties?.find((prop) => prop.name === name);
}

function getBoolProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
): boolean | undefined {
  const prop = findProp(properties, name);
  return prop && typeof prop.value === "boolean" ? prop.value : undefined;
}

function getIntProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
): number | undefined {
  const prop = findProp(properties, name);
  if (!prop || typeof prop.value !== "number" || !Number.isInteger(prop.value)) return undefined;
  return prop.value;
}

/**
 * Parses and validates optional future-animation custom properties (`animated`, `frames`, `clockMs`)
 * on a tile layer so they are preserved cleanly instead of silently dropped.
 */
export function parseLayerAnimationProps(
  properties: readonly TiledProperty[] | undefined,
): LayerAnimationMeta | null {
  const animated = getBoolProp(properties, "animated");
  const frames = getIntProp(properties, "frames");
  const clockMs = getIntProp(properties, "clockMs");

  if (animated === undefined && frames === undefined && clockMs === undefined) {
    return null;
  }

  const resolvedFrames = frames ?? 1;
  const resolvedClockMs = clockMs ?? 250;
  if (resolvedFrames < 1 || resolvedFrames > 64) {
    throw new Error(
      `Layer "frames" property must be an integer between 1 and 64, got ${resolvedFrames}.`,
    );
  }
  if (resolvedClockMs < 16 || resolvedClockMs > 60_000) {
    throw new Error(
      `Layer "clockMs" property must be an integer between 16 and 60000, got ${resolvedClockMs}.`,
    );
  }

  return {
    animated: animated ?? resolvedFrames > 1,
    frames: resolvedFrames,
    clockMs: resolvedClockMs,
  };
}

function isSpritePlaneLayer(layer: TiledLayerJson): boolean {
  if (layer.type !== "objectgroup") return false;
  // Any objectgroup acts as the character/object plane; prefer ones with actors/spawns/signs.
  return true;
}

/**
 * Computes the baking & depth-stacking plan for every visible non-collision tile layer
 * in a Tiled map, honoring `bake`, `dynamic`, `depth`, and animation custom properties.
 */
export function resolveMapLayerPlans(map: TiledMapJson): ResolvedLayerPlan[] {
  const firstSpritePlaneIdx = map.layers.findIndex(isSpritePlaneLayer);
  const usedSlugs = new Set<string>();
  const plans: ResolvedLayerPlan[] = [];

  for (let i = 0; i < map.layers.length; i++) {
    const layer = map.layers[i];
    if (layer.type !== "tilelayer") continue;
    if (!layer.visible || layer.name === "collision") continue;

    const tileLayer: TiledTileLayerJson = layer;
    const bakeProp = getBoolProp(tileLayer.properties, "bake");
    const dynamicProp = getBoolProp(tileLayer.properties, "dynamic");
    const bake = dynamicProp === true ? false : bakeProp !== false;

    const depthProp = findProp(tileLayer.properties, "depth");
    let depthBand: LayerDepthBand;
    let z: number;

    if (depthProp && typeof depthProp.value === "number" && Number.isInteger(depthProp.value)) {
      z = depthProp.value;
      depthBand = z >= SPRITE_LAYER_Z ? "above" : "below";
    } else if (depthProp && depthProp.value === "above") {
      depthBand = "above";
      z = 200 + i;
    } else if (depthProp && depthProp.value === "below") {
      depthBand = "below";
      z = 10 + i;
    } else if (ABOVE_NAME_PATTERN.test(tileLayer.name)) {
      depthBand = "above";
      z = 200 + i;
    } else if (firstSpritePlaneIdx !== -1 && i > firstSpritePlaneIdx) {
      depthBand = "above";
      z = 200 + i;
    } else {
      depthBand = "below";
      z = 10 + i;
    }

    const baseSlug = slugify(tileLayer.name) || `layer-${i}`;
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);

    const animation = parseLayerAnimationProps(tileLayer.properties);

    plans.push({
      layerIndex: i,
      name: tileLayer.name,
      slug,
      bake,
      depthBand,
      z,
      opacity: tileLayer.opacity,
      animation,
    });
  }

  return plans;
}

/**
 * Maps a source pixel `(sx, sy)` inside a tile of size `width x height` to its
 * destination pixel `(dx, dy)` under Tiled's 3-bit flip/rotation mask (`H=4, V=2, D=1`).
 * Matches `tileFlipTransform` in `src/engine/math.ts` bit-for-bit.
 */
export function mapFlippedTilePixel(
  sx: number,
  sy: number,
  width: number,
  height: number,
  flags: number,
): { dx: number; dy: number } {
  switch (flags & 0x7) {
    case 1: // D (transpose)
      return { dx: sy, dy: sx };
    case 2: // V (flip vertical)
      return { dx: sx, dy: height - 1 - sy };
    case 3: // V | D (90° CCW / 270° CW)
      return { dx: sy, dy: width - 1 - sx };
    case 4: // H (flip horizontal)
      return { dx: width - 1 - sx, dy: sy };
    case 5: // H | D (90° CW)
      return { dx: height - 1 - sy, dy: sx };
    case 6: // H | V (180°)
      return { dx: width - 1 - sx, dy: height - 1 - sy };
    case 7: // H | V | D (anti-transpose)
      return { dx: height - 1 - sy, dy: width - 1 - sx };
    default:
      return { dx: sx, dy: sy };
  }
}

export interface ChunkRect {
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Partitions a baked layer into integer-aligned chunks that never exceed `maxChunkPx`
 * on either axis. Small maps produce a single `(0, 0, widthPx, heightPx)` chunk.
 */
export function computeBakedChunkRects(
  widthPx: number,
  heightPx: number,
  maxChunkPx: number = DEFAULT_MAX_BAKED_CHUNK_PX,
): ChunkRect[] {
  const w = Math.max(1, Math.floor(widthPx));
  const h = Math.max(1, Math.floor(heightPx));
  const maxEdge = Math.max(1, Math.floor(maxChunkPx));

  const rects: ChunkRect[] = [];
  let row = 0;
  for (let y = 0; y < h; y += maxEdge) {
    const ch = Math.min(maxEdge, h - y);
    let col = 0;
    for (let x = 0; x < w; x += maxEdge) {
      const cw = Math.min(maxEdge, w - x);
      rects.push({ col, row, x, y, width: cw, height: ch });
      col += 1;
    }
    row += 1;
  }
  return rects;
}

/**
 * Collects every baked chunk image URL from a manifest so play mode and warp
 * transitions can preload and decode them before swapping scenes.
 */
export function collectBakedManifestImageUrls(
  manifest: BakedMapManifest | null | undefined,
): string[] {
  if (!manifest) return [];
  const urls = new Set<string>();
  for (const layer of manifest.layers) {
    for (const chunk of layer.chunks) {
      if (chunk.src) urls.add(chunk.src);
    }
  }
  return Array.from(urls);
}
