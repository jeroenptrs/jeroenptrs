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

/** Returns the tileset that owns a global tile id. */
export function findTileset(tilesets: readonly Tileset[], gid: number): Tileset | undefined {
  let found: Tileset | undefined;
  for (const tileset of tilesets) {
    if (tileset.firstGid > gid) break;
    found = tileset;
  }
  if (found === undefined || gid >= found.firstGid + found.tileCount) return undefined;
  return found;
}

/** Returns the top-left corner of a tile inside the image of its tileset. */
export function tileSourcePosition(tileset: Tileset, gid: number): Point {
  const local = gid - tileset.firstGid;
  const column = local % tileset.columns;
  const row = Math.floor(local / tileset.columns);
  return {
    x: tileset.margin + column * (tileset.tileWidth + tileset.spacing),
    y: tileset.margin + row * (tileset.tileHeight + tileset.spacing),
  };
}
