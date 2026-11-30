import type { Point, Tileset } from "./types";

export interface PixelRatioInput {
  /** The CSS pixels that the viewport can use. */
  availableWidth: number;
  availableHeight?: number;
  /** The size of the game screen in native pixels, for example 160 by 144. */
  nativeWidth: number;
  nativeHeight: number;
  devicePixelRatio: number;
  /** The upper limit for the CSS scale. */
  maxScale?: number;
}

export interface PixelRatio {
  /** The whole number of device pixels that one native pixel covers. */
  devicePixels: number;
  /** The CSS scale factor that produces `devicePixels`. */
  scale: number;
}

/**
 * Picks the largest scale at which one native pixel covers a whole number of
 * device pixels. Tile edges then never land on a fraction of a device pixel,
 * so the browser has nothing to anti-alias.
 */
export function pickPixelRatio(input: PixelRatioInput): PixelRatio {
  const dpr = input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  let fit = (input.availableWidth * dpr) / input.nativeWidth;
  if (input.availableHeight !== undefined) {
    fit = Math.min(fit, (input.availableHeight * dpr) / input.nativeHeight);
  }
  if (input.maxScale !== undefined) {
    fit = Math.min(fit, input.maxScale * dpr);
  }
  // The small epsilon absorbs float error such as 2.9999999996.
  const devicePixels = Math.max(1, Math.floor(fit + 1e-6));
  return { devicePixels, scale: devicePixels / dpr };
}

/** Rounds a native-pixel value to the nearest device pixel. */
export function snap(value: number, devicePixels: number): number {
  return Math.round(value * devicePixels) / devicePixels;
}

function clampAxis(center: number, view: number, bounds: number): number {
  // A map that is smaller than the view stays centered.
  if (bounds <= view) return (bounds - view) / 2;
  return Math.min(Math.max(center - view / 2, 0), bounds - view);
}

/**
 * Returns the top-left corner of the camera for a target that the camera
 * centers on. The camera does not leave the bounds.
 */
export function clampCamera(target: Point, view: Size, bounds: Size): Point {
  return {
    x: clampAxis(target.x, view.width, bounds.width),
    y: clampAxis(target.y, view.height, bounds.height),
  };
}

export interface Size {
  width: number;
  height: number;
}

export interface ChunkRange {
  /** First and last chunk column, both inclusive. */
  c0: number;
  c1: number;
  /** First and last chunk row, both inclusive. */
  r0: number;
  r1: number;
}

export interface ChunkRangeInput {
  camera: Point;
  view: Size;
  /** The chunk size in native pixels per axis. */
  chunkWidth: number;
  chunkHeight: number;
  /** The number of chunks in the map per axis. */
  chunkCols: number;
  chunkRows: number;
  /** The extra chunks to render around the view. */
  margin: number;
}

/** Returns the chunks that intersect the view, plus the margin. */
export function visibleChunks(input: ChunkRangeInput): ChunkRange {
  const { camera, view, chunkWidth, chunkHeight, chunkCols, chunkRows, margin } = input;
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  return {
    c0: clamp(Math.floor(camera.x / chunkWidth) - margin, chunkCols - 1),
    c1: clamp(Math.ceil((camera.x + view.width) / chunkWidth) - 1 + margin, chunkCols - 1),
    r0: clamp(Math.floor(camera.y / chunkHeight) - margin, chunkRows - 1),
    r1: clamp(Math.ceil((camera.y + view.height) / chunkHeight) - 1 + margin, chunkRows - 1),
  };
}

/** Bit flags used by Tiled in the top 3 bits of a 32-bit global tile id. */
export const TILED_FLIP_HORIZONTAL = 0x80000000;
export const TILED_FLIP_VERTICAL = 0x40000000;
export const TILED_FLIP_DIAGONAL = 0x20000000;
export const TILED_GID_MASK = 0x0fffffff;

/** Strips Tiled flip/rotation flags from a raw global tile id. */
export function stripTileFlags(rawGid: number): number {
  return (rawGid & TILED_GID_MASK) >>> 0;
}

/** Extracts the compact 3-bit flip/rotation mask (H=4, V=2, D=1) from a raw Tiled GID. */
export function extractTileFlags(rawGid: number): number {
  return (rawGid >>> 29) & 0x7;
}

/**
 * Returns the CSS transform for a 3-bit Tiled flip/rotation mask (`H=4, V=2, D=1`),
 * or `undefined` when unflipped.
 */
export function tileFlipTransform(flags: number): string | undefined {
  switch (flags & 0x7) {
    case 0:
      return undefined;
    case 1: // D
      return "matrix(0, 1, 1, 0, 0, 0)";
    case 2: // V
      return "scale(1, -1)";
    case 3: // V | D (270° CW / 90° CCW)
      return "matrix(0, -1, 1, 0, 0, 0)";
    case 4: // H
      return "scale(-1, 1)";
    case 5: // H | D (90° CW)
      return "matrix(0, 1, -1, 0, 0, 0)";
    case 6: // H | V (180°)
      return "scale(-1, -1)";
    case 7: // H | V | D
      return "matrix(0, -1, -1, 0, 0, 0)";
    default:
      return undefined;
  }
}

/** Returns the tileset that owns a global tile id. */
export function findTileset(tilesets: readonly Tileset[], rawGid: number): Tileset | undefined {
  const gid = stripTileFlags(rawGid);
  let found: Tileset | undefined;
  for (const tileset of tilesets) {
    if (tileset.firstGid > gid) break;
    found = tileset;
  }
  if (found === undefined || gid >= found.firstGid + found.tileCount) return undefined;
  return found;
}

/** Returns the top-left corner of a tile inside the image of its tileset. */
export function tileSourcePosition(tileset: Tileset, rawGid: number): Point {
  const local = stripTileFlags(rawGid) - tileset.firstGid;
  const column = local % tileset.columns;
  const row = Math.floor(local / tileset.columns);
  return {
    x: tileset.margin + column * (tileset.tileWidth + tileset.spacing),
    y: tileset.margin + row * (tileset.tileHeight + tileset.spacing),
  };
}
