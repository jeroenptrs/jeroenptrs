import type { Direction, MapObject, Point, Properties, TileLayerData, TileMap } from "../../engine";
import { SLUG_PATTERN } from "../content/registry";
import { DEFAULT_TILESET_ID, resolveTileset, toEngineTileset } from "./tilesets";

export const MAP_SCHEMA_VERSION = 1 as const;
export const DEFAULT_TILE_SIZE = 16;
export const DEFAULT_MAP_WIDTH = 16;
export const DEFAULT_MAP_HEIGHT = 12;
export const MIN_MAP_DIMENSION = 4;
export const MAX_MAP_DIMENSION = 128;

/**
 * Tiled stores flip/rotation flags in the top four bits of a GID.
 * The engine strips flip bits, so saved maps never allow non-zero flag bits.
 */
const GID_FLAG_MASK = 0xf0000000;

export type WarpTrigger = "step" | "interact";

/** 0 = walkable, 1 = solid; integer grid kept extensible for future terrain flags. */
export type CollisionValue = 0 | 1;

export interface ResumeMapTileLayer {
  name: string;
  visible: boolean;
  opacity: number;
  /** Row-major global tile ids (Tiled-CSV compatible). 0 = empty. Never carries flip bits. */
  data: number[];
}

export interface ResumeMapCollisionLayer {
  /** Dedicated collision grid decoupled from visual tile art. 0 = walkable, 1 = solid. */
  data: number[];
}

export interface SpawnMapObject {
  id: number;
  type: "spawn";
  name: string;
  /** Top-left coordinate in native pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  facing?: Direction;
}

export interface NpcMapObject {
  id: number;
  type: "npc";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Optional reference to a professional history slug or dialogue id (v2). */
  dialogueId?: string;
  text?: string;
  facing?: Direction;
  spriteId?: string;
}

export interface SignMapObject {
  id: number;
  type: "sign";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  dialogueId?: string;
  text?: string;
}

export interface WarpMapObject {
  id: number;
  type: "warp";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Destination map id (never raw destination pixel coordinates). */
  targetMap: string;
  /** Named spawn object on the destination map. */
  targetSpawn: string;
  facing?: Direction;
  trigger: WarpTrigger;
}

export type ResumeMapObject = SpawnMapObject | NpcMapObject | SignMapObject | WarpMapObject;

export interface ResumeMapDocument {
  version: typeof MAP_SCHEMA_VERSION;
  id: string;
  name: string;
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  /** Logical tileset id resolved at runtime to a static URL. */
  tilesetId: string;
  layers: ResumeMapTileLayer[];
  collision: ResumeMapCollisionLayer;
  objects: ResumeMapObject[];
}

export interface ResumeMapSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  tilesetId: string;
  spawnCount: number;
  objectCount: number;
  filePath: string;
}

const VALID_DIRECTIONS = new Set<Direction>(["up", "down", "left", "right"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`Map "${field}" must be an integer.`);
  }
  return value;
}

function asFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Map "${field}" must be a finite number.`);
  }
  return value;
}

function asOptionalDirection(value: unknown, field: string): Direction | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value === "string" && VALID_DIRECTIONS.has(value as Direction)) {
    return value as Direction;
  }
  throw new Error(`Map "${field}" must be one of up, down, left, right.`);
}

function filledArray(length: number, fill: number): number[] {
  return Array.from({ length }, () => fill);
}

export function clampMapDimension(value: number): number {
  return Math.max(MIN_MAP_DIMENSION, Math.min(MAX_MAP_DIMENSION, Math.round(value)));
}

export function createDefaultMap(options: {
  id: string;
  name: string;
  width?: number;
  height?: number;
  tilesetId?: string;
}): ResumeMapDocument {
  const width = clampMapDimension(options.width ?? DEFAULT_MAP_WIDTH);
  const height = clampMapDimension(options.height ?? DEFAULT_MAP_HEIGHT);
  const tileset = resolveTileset(options.tilesetId ?? DEFAULT_TILESET_ID);
  const cellCount = width * height;

  const ground = filledArray(cellCount, 1);
  const midRow = Math.floor(height / 2);
  for (let x = 1; x < width - 1; x++) {
    ground[midRow * width + x] = 2;
  }

  const spawnTileX = Math.min(2, width - 1);
  const spawnTileY = Math.min(midRow, height - 1);

  return {
    version: MAP_SCHEMA_VERSION,
    id: options.id,
    name: options.name.trim() || options.id,
    width,
    height,
    tileWidth: tileset.tileWidth,
    tileHeight: tileset.tileHeight,
    tilesetId: tileset.id,
    layers: [
      {
        name: "ground",
        visible: true,
        opacity: 1,
        data: ground,
      },
      {
        name: "overhead",
        visible: true,
        opacity: 1,
        data: filledArray(cellCount, 0),
      },
    ],
    collision: {
      data: filledArray(cellCount, 0),
    },
    objects: [
      {
        id: 1,
        type: "spawn",
        name: "default",
        x: spawnTileX * tileset.tileWidth,
        y: spawnTileY * tileset.tileHeight,
        width: tileset.tileWidth,
        height: tileset.tileHeight,
        facing: "down",
      },
    ],
  };
}

function validateTileArray(data: unknown, expectedLength: number, field: string): number[] {
  if (!Array.isArray(data)) {
    throw new Error(`Map "${field}" must be an array of tile ids.`);
  }
  if (data.length !== expectedLength) {
    throw new Error(`Map "${field}" must have ${expectedLength} entries, got ${data.length}.`);
  }
  const result: number[] = [];
  for (let i = 0; i < expectedLength; i++) {
    const raw = data[i];
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
      throw new Error(`Map "${field}[${i}]" must be a non-negative integer.`);
    }
    if ((raw & GID_FLAG_MASK) !== 0) {
      throw new Error(`Map "${field}[${i}]" contains unsupported flip/rotation flags.`);
    }
    result.push(raw);
  }
  return result;
}

function validateCollisionArray(data: unknown, expectedLength: number): number[] {
  if (!Array.isArray(data)) {
    throw new Error('Map "collision.data" must be an array.');
  }
  if (data.length !== expectedLength) {
    throw new Error(
      `Map "collision.data" must have ${expectedLength} entries, got ${data.length}.`,
    );
  }
  const result: number[] = [];
  for (let i = 0; i < expectedLength; i++) {
    const raw = data[i];
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
      throw new Error(`Map "collision.data[${i}]" must be a non-negative integer.`);
    }
    result.push(raw);
  }
  return result;
}

function validateObject(raw: unknown, index: number): ResumeMapObject {
  if (!isRecord(raw)) {
    throw new Error(`Map "objects[${index}]" must be an object.`);
  }

  const id = asInt(raw.id, `objects[${index}].id`);
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const type = raw.type;
  const x = asFiniteNumber(raw.x, `objects[${index}].x`);
  const y = asFiniteNumber(raw.y, `objects[${index}].y`);
  const width = asFiniteNumber(raw.width ?? DEFAULT_TILE_SIZE, `objects[${index}].width`);
  const height = asFiniteNumber(raw.height ?? DEFAULT_TILE_SIZE, `objects[${index}].height`);

  if (type === "spawn") {
    const facing = asOptionalDirection(raw.facing, `objects[${index}].facing`);
    return {
      id,
      type: "spawn",
      name: name || "default",
      x,
      y,
      width,
      height,
      ...(facing ? { facing } : {}),
    };
  }

  if (type === "npc") {
    const facing = asOptionalDirection(raw.facing, `objects[${index}].facing`);
    const dialogueId = typeof raw.dialogueId === "string" ? raw.dialogueId.trim() : "";
    const text = typeof raw.text === "string" ? raw.text : "";
    const spriteId = typeof raw.spriteId === "string" ? raw.spriteId.trim() : "";
    return {
      id,
      type: "npc",
      name,
      x,
      y,
      width,
      height,
      ...(dialogueId ? { dialogueId } : {}),
      ...(text ? { text } : {}),
      ...(facing ? { facing } : {}),
      ...(spriteId ? { spriteId } : {}),
    };
  }

  if (type === "sign") {
    const dialogueId = typeof raw.dialogueId === "string" ? raw.dialogueId.trim() : "";
    const text = typeof raw.text === "string" ? raw.text : "";
    return {
      id,
      type: "sign",
      name,
      x,
      y,
      width,
      height,
      ...(dialogueId ? { dialogueId } : {}),
      ...(text ? { text } : {}),
    };
  }

  if (type === "warp") {
    const targetMap = typeof raw.targetMap === "string" ? raw.targetMap.trim() : "";
    const targetSpawn = typeof raw.targetSpawn === "string" ? raw.targetSpawn.trim() : "";
    if (!targetMap) {
      throw new Error(`Map "objects[${index}].targetMap" is required for warp objects.`);
    }
    if (!targetSpawn) {
      throw new Error(`Map "objects[${index}].targetSpawn" is required for warp objects.`);
    }
    const trigger = raw.trigger;
    if (trigger !== "step" && trigger !== "interact") {
      throw new Error(`Map "objects[${index}].trigger" must be "step" or "interact".`);
    }
    const facing = asOptionalDirection(raw.facing, `objects[${index}].facing`);
    return {
      id,
      type: "warp",
      name,
      x,
      y,
      width,
      height,
      targetMap,
      targetSpawn,
      trigger,
      ...(facing ? { facing } : {}),
    };
  }

  throw new Error(`Map "objects[${index}].type" has unsupported type "${String(type)}".`);
}

export function validateResumeMap(input: unknown): ResumeMapDocument {
  if (!isRecord(input)) {
    throw new Error("Map document must be a JSON object.");
  }

  if (input.version !== MAP_SCHEMA_VERSION) {
    throw new Error(`Unsupported map schema version: ${String(input.version)}. Expected 1.`);
  }

  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!SLUG_PATTERN.test(id)) {
    throw new Error("Map id must be a valid slug (lowercase letters, numbers, hyphens).");
  }

  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : id;
  const width = asInt(input.width, "width");
  const height = asInt(input.height, "height");
  if (width < MIN_MAP_DIMENSION || width > MAX_MAP_DIMENSION) {
    throw new Error(`Map width must be between ${MIN_MAP_DIMENSION} and ${MAX_MAP_DIMENSION}.`);
  }
  if (height < MIN_MAP_DIMENSION || height > MAX_MAP_DIMENSION) {
    throw new Error(`Map height must be between ${MIN_MAP_DIMENSION} and ${MAX_MAP_DIMENSION}.`);
  }

  const tileWidth = asInt(input.tileWidth ?? DEFAULT_TILE_SIZE, "tileWidth");
  const tileHeight = asInt(input.tileHeight ?? DEFAULT_TILE_SIZE, "tileHeight");
  if (tileWidth <= 0 || tileHeight <= 0) {
    throw new Error("Map tile dimensions must be positive integers.");
  }

  const tilesetId =
    typeof input.tilesetId === "string" && input.tilesetId.trim()
      ? input.tilesetId.trim()
      : DEFAULT_TILESET_ID;

  if (!Array.isArray(input.layers) || input.layers.length === 0) {
    throw new Error("Map must contain at least one visual tile layer.");
  }

  const expectedLength = width * height;
  const layers: ResumeMapTileLayer[] = input.layers.map((rawLayer, index) => {
    if (!isRecord(rawLayer)) {
      throw new Error(`Map "layers[${index}]" must be an object.`);
    }
    const layerName = typeof rawLayer.name === "string" ? rawLayer.name.trim() : "";
    if (!layerName) {
      throw new Error(`Map "layers[${index}].name" must be a non-empty string.`);
    }
    const visible = typeof rawLayer.visible === "boolean" ? rawLayer.visible : true;
    const opacity =
      typeof rawLayer.opacity === "number" && Number.isFinite(rawLayer.opacity)
        ? Math.max(0, Math.min(1, rawLayer.opacity))
        : 1;
    const data = validateTileArray(rawLayer.data, expectedLength, `layers[${index}].data`);
    return { name: layerName, visible, opacity, data };
  });

  const collisionData = isRecord(input.collision)
    ? validateCollisionArray(input.collision.data, expectedLength)
    : filledArray(expectedLength, 0);

  if (!Array.isArray(input.objects)) {
    throw new Error('Map "objects" must be an array.');
  }
  const seenIds = new Set<number>();
  const objects = input.objects.map((rawObject, index) => {
    const validated = validateObject(rawObject, index);
    if (seenIds.has(validated.id)) {
      throw new Error(`Map contains duplicate object id ${validated.id}.`);
    }
    seenIds.add(validated.id);
    return validated;
  });

  return {
    version: MAP_SCHEMA_VERSION,
    id,
    name,
    width,
    height,
    tileWidth,
    tileHeight,
    tilesetId,
    layers,
    collision: { data: collisionData },
    objects,
  };
}

export function resizeResumeMap(
  map: ResumeMapDocument,
  nextWidthRaw: number,
  nextHeightRaw: number,
  groundFillGid = 1,
): ResumeMapDocument {
  const nextWidth = clampMapDimension(nextWidthRaw);
  const nextHeight = clampMapDimension(nextHeightRaw);
  if (nextWidth === map.width && nextHeight === map.height) {
    return map;
  }

  const resizeGrid = (source: readonly number[], fill: number): number[] => {
    const next = filledArray(nextWidth * nextHeight, fill);
    const copyW = Math.min(map.width, nextWidth);
    const copyH = Math.min(map.height, nextHeight);
    for (let y = 0; y < copyH; y++) {
      for (let x = 0; x < copyW; x++) {
        next[y * nextWidth + x] = source[y * map.width + x] ?? fill;
      }
    }
    return next;
  };

  const maxPixelX = Math.max(0, (nextWidth - 1) * map.tileWidth);
  const maxPixelY = Math.max(0, (nextHeight - 1) * map.tileHeight);

  return {
    ...map,
    width: nextWidth,
    height: nextHeight,
    layers: map.layers.map((layer, index) => ({
      ...layer,
      data: resizeGrid(layer.data, index === 0 ? groundFillGid : 0),
    })),
    collision: {
      data: resizeGrid(map.collision.data, 0),
    },
    objects: map.objects.map((obj) => ({
      ...obj,
      x: Math.max(0, Math.min(maxPixelX, obj.x)),
      y: Math.max(0, Math.min(maxPixelY, obj.y)),
    })),
  };
}

export function getPrimarySpawn(map: ResumeMapDocument): SpawnMapObject | undefined {
  const spawns = map.objects.filter((obj): obj is SpawnMapObject => obj.type === "spawn");
  return spawns.find((item) => item.name === "default") ?? spawns[0];
}

export function setPrimarySpawn(
  map: ResumeMapDocument,
  tileX: number,
  tileY: number,
): ResumeMapDocument {
  const clampedTileX = Math.max(0, Math.min(map.width - 1, tileX));
  const clampedTileY = Math.max(0, Math.min(map.height - 1, tileY));
  const x = clampedTileX * map.tileWidth;
  const y = clampedTileY * map.tileHeight;

  const existing = getPrimarySpawn(map);
  if (existing) {
    return {
      ...map,
      objects: map.objects.map((obj) => (obj.id === existing.id ? { ...obj, x, y } : obj)),
    };
  }

  const nextId = map.objects.reduce((max, obj) => Math.max(max, obj.id), 0) + 1;
  return {
    ...map,
    objects: [
      ...map.objects,
      {
        id: nextId,
        type: "spawn",
        name: "default",
        x,
        y,
        width: map.tileWidth,
        height: map.tileHeight,
        facing: "down",
      },
    ],
  };
}

function objectToEngineProperties(obj: ResumeMapObject): Properties {
  const props: Record<string, string | number | boolean> = {};
  if (obj.type === "spawn") {
    if (obj.facing) props.facing = obj.facing;
  } else if (obj.type === "npc") {
    if (obj.dialogueId) props.dialogueId = obj.dialogueId;
    if (obj.text) props.text = obj.text;
    if (obj.facing) props.facing = obj.facing;
    if (obj.spriteId) props.spriteId = obj.spriteId;
  } else if (obj.type === "sign") {
    if (obj.dialogueId) props.dialogueId = obj.dialogueId;
    if (obj.text) props.text = obj.text;
  } else if (obj.type === "warp") {
    props.targetMap = obj.targetMap;
    props.targetSpawn = obj.targetSpawn;
    props.trigger = obj.trigger;
    if (obj.facing) props.facing = obj.facing;
  }
  return props;
}

function engineObjectToResumeObject(obj: MapObject, index: number): ResumeMapObject {
  const base = {
    id: obj.id,
    name: obj.name,
    type: obj.type,
    x: obj.x,
    y: obj.y,
    width: obj.width,
    height: obj.height,
    ...obj.properties,
  };
  return validateObject(base, index);
}

/**
 * Losslessly adapts a saved `ResumeMapDocument` into the DOM engine's `TileMap`.
 * Converts `number[]` tile grids into `Uint32Array` and resolves `tilesetId` to a static URL.
 */
export function toEngineTileMap(doc: ResumeMapDocument): TileMap {
  const tileset = resolveTileset(doc.tilesetId);

  const tileLayers: TileLayerData[] = doc.layers.map((layer) => ({
    name: layer.name,
    data: Uint32Array.from(layer.data),
    visible: layer.visible,
    opacity: layer.opacity,
    properties: {},
  }));

  const engineObjects: MapObject[] = doc.objects.map((obj) => ({
    id: obj.id,
    name: obj.name,
    type: obj.type,
    x: obj.x,
    y: obj.y,
    width: obj.width,
    height: obj.height,
    properties: objectToEngineProperties(obj),
  }));

  return {
    width: doc.width,
    height: doc.height,
    tileWidth: doc.tileWidth,
    tileHeight: doc.tileHeight,
    tileLayers,
    objectLayers: [
      {
        name: "objects",
        objects: engineObjects,
        properties: {},
      },
    ],
    tilesets: [toEngineTileset(tileset, 1)],
    properties: {
      version: doc.version,
      id: doc.id,
      name: doc.name,
      tilesetId: doc.tilesetId,
    },
  };
}

/**
 * Reverses `toEngineTileMap` back into a serializable `ResumeMapDocument`.
 */
export function fromEngineTileMap(
  tileMap: TileMap,
  meta: {
    id: string;
    name: string;
    tilesetId: string;
    collision?: readonly number[];
  },
): ResumeMapDocument {
  const expectedLength = tileMap.width * tileMap.height;
  const collisionData = meta.collision
    ? Array.from(meta.collision)
    : filledArray(expectedLength, 0);

  const objects: ResumeMapObject[] = tileMap.objectLayers
    .flatMap((layer) => layer.objects)
    .map((obj, index) => engineObjectToResumeObject(obj, index));

  return validateResumeMap({
    version: MAP_SCHEMA_VERSION,
    id: meta.id,
    name: meta.name,
    width: tileMap.width,
    height: tileMap.height,
    tileWidth: tileMap.tileWidth,
    tileHeight: tileMap.tileHeight,
    tilesetId: meta.tilesetId,
    layers: tileMap.tileLayers.map((layer) => ({
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      data: Array.from(layer.data),
    })),
    collision: {
      data: collisionData,
    },
    objects,
  });
}

export function summarizeResumeMap(doc: ResumeMapDocument, filePath: string): ResumeMapSummary {
  return {
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    tileWidth: doc.tileWidth,
    tileHeight: doc.tileHeight,
    tilesetId: doc.tilesetId,
    spawnCount: doc.objects.filter((obj) => obj.type === "spawn").length,
    objectCount: doc.objects.length,
    filePath,
  };
}

export function clampPlayerPosition(
  position: Point,
  map: Pick<ResumeMapDocument, "width" | "height" | "tileWidth" | "tileHeight">,
  sprite: { width: number; height: number },
): Point {
  const maxX = Math.max(0, map.width * map.tileWidth - sprite.width);
  const maxY = Math.max(0, map.height * map.tileHeight - sprite.height);
  return {
    x: Math.max(0, Math.min(maxX, position.x)),
    y: Math.max(0, Math.min(maxY, position.y)),
  };
}
