import {
  findTileset,
  parseTiledMap,
  stripTileFlags,
  type Direction,
  type Point,
  type PropertyValue,
  type TileMap,
} from "../../engine";
import { SLUG_PATTERN } from "../content/registry";
import type { BakedMapManifest } from "./baked-manifest";

export const DEFAULT_TILE_SIZE = 16;
export const DEFAULT_MAP_WIDTH = 16;
export const DEFAULT_MAP_HEIGHT = 12;
export const MIN_MAP_DIMENSION = 4;
export const MAX_MAP_DIMENSION = 128;
export const DEFAULT_TILESET_ID = "starter-terrain";
export const DEFAULT_PLAYER_SPRITE_ID = "starter-player";

export const DIALOGUE_PAGE_SEPARATOR = "\n---\n";

// ---------------------------------------------------------------------------
// Tiled JSON (.tmj / .tsj) types
// ---------------------------------------------------------------------------

export interface TiledProperty {
  name: string;
  type: "string" | "int" | "float" | "bool";
  value: PropertyValue;
}

export interface TiledTilesetTileEntry {
  id: number;
  properties?: TiledProperty[];
}

export interface TiledTilesetJson {
  name: string;
  image: string;
  imagewidth: number;
  imageheight: number;
  tilewidth: number;
  tileheight: number;
  columns: number;
  tilecount: number;
  margin: number;
  spacing: number;
  type: "tileset";
  tiledversion?: string;
  version?: string;
  tiles?: TiledTilesetTileEntry[];
  properties?: TiledProperty[];
}

export interface TiledExternalTilesetRef {
  firstgid: number;
  source: string;
}

export interface TiledTileLayerJson {
  id: number;
  name: string;
  type: "tilelayer";
  width: number;
  height: number;
  x: number;
  y: number;
  visible: boolean;
  opacity: number;
  data: number[];
  properties?: TiledProperty[];
}

export interface TiledObjectJson {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  visible?: boolean;
  properties?: TiledProperty[];
}

export interface TiledObjectLayerJson {
  id: number;
  name: string;
  type: "objectgroup";
  x: number;
  y: number;
  visible: boolean;
  opacity: number;
  objects: TiledObjectJson[];
  properties?: TiledProperty[];
}

export type TiledLayerJson = TiledTileLayerJson | TiledObjectLayerJson;

export interface TiledMapJson {
  compressionlevel?: number;
  height: number;
  width: number;
  tileheight: number;
  tilewidth: number;
  infinite: false;
  orientation: "orthogonal";
  renderorder: "right-down";
  tiledversion?: string;
  type: "map";
  version?: string;
  nextlayerid: number;
  nextobjectid: number;
  tilesets: TiledExternalTilesetRef[];
  layers: TiledLayerJson[];
  properties?: TiledProperty[];
}

// ---------------------------------------------------------------------------
// Sprite sheet metadata (.json under content/sprites/)
// ---------------------------------------------------------------------------

export interface SpriteDirectionConfig {
  idle: number;
  walk: number[];
  flipX?: boolean;
}

export interface SpriteSheetDocument {
  version: 1;
  id: string;
  name: string;
  /** Relative path from `content/sprites/` (e.g. `../game/images/player.png` or `../../public/game/sprites/starter-player.png`). */
  image: string;
  imageWidth: number;
  imageHeight: number;
  frameWidth: number;
  frameHeight: number;
  columns: number;
  margin: number;
  spacing: number;
  chromaKey: string | null;
  directions: Record<Direction, SpriteDirectionConfig>;
}

// ---------------------------------------------------------------------------
// CMS summaries & API payloads
// ---------------------------------------------------------------------------

export interface MapSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  tilesetIds: string[];
  spawnCount: number;
  objectCount: number;
  hasCollision: boolean;
  filePath: string;
  note?: string;
}

export interface TilesetRecord {
  id: string;
  filePath: string;
  tileset: TiledTilesetJson;
  /** Resolved browser URL for dev preview/play. */
  imageUrl: string;
  solidTileIds: number[];
}

export interface SpriteRecord {
  id: string;
  filePath: string;
  sprite: SpriteSheetDocument;
  /** Resolved browser URL for dev preview/play. */
  imageUrl: string;
}

export interface LoadedMapBundle {
  id: string;
  filePath: string;
  map: TiledMapJson;
  tilesets: Record<string, TilesetRecord>;
  /** Verified fresh baked layer manifest for play mode, or null when missing/stale. */
  baked?: BakedMapManifest | null;
  /** Whether `baked` matched the live map/tileset source hashes. */
  bakedFresh?: boolean;
  /** Optional diagnostic note when baked layers were skipped or stale. */
  bakedReason?: string;
}

// ---------------------------------------------------------------------------
// Path resolution (Desktop Tiled relative paths <-> Dev CMS URLs)
// ---------------------------------------------------------------------------

export function tilesetIdFromSource(source: string): string {
  const base = source.split("/").pop() ?? source;
  return base.replace(/\.tsj$/i, "");
}

export function tilesetSourceForId(id: string): string {
  return `../tilesets/${id}.tsj`;
}

/**
 * Resolves an image path stored in a `.tsj` or sprite `.json` file to a browser URL.
 * - Private CMS assets (`../game/images/<file>`) -> `/__cms/assets/images/<file>` (dev-only)
 * - Public original starter art (`../../public/game/...`) -> `/game/...`
 */
export function resolveGameImageUrl(imagePath: string): string {
  const normalized = imagePath.replace(/\\/g, "/").trim();
  if (normalized.startsWith("/__cms/assets/images/") || normalized.startsWith("/game/")) {
    return normalized;
  }

  const publicMarker = "public/game/";
  const pubIndex = normalized.indexOf(publicMarker);
  if (pubIndex !== -1) {
    return `/game/${normalized.slice(pubIndex + publicMarker.length)}`;
  }

  const privateMarker = "game/images/";
  const privIndex = normalized.indexOf(privateMarker);
  if (privIndex !== -1) {
    return `/__cms/assets/images/${encodeURIComponent(normalized.slice(privIndex + privateMarker.length))}`;
  }

  const fileName = normalized.split("/").pop() ?? normalized;
  return `/__cms/assets/images/${encodeURIComponent(fileName)}`;
}

// ---------------------------------------------------------------------------
// Property helpers
// ---------------------------------------------------------------------------

export function getTiledProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
): PropertyValue | undefined {
  return properties?.find((prop) => prop.name === name)?.value;
}

export function getStringProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
  fallback = "",
): string {
  const val = getTiledProp(properties, name);
  return typeof val === "string" ? val : fallback;
}

export function getBoolProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
  fallback = false,
): boolean {
  const val = getTiledProp(properties, name);
  return typeof val === "boolean" ? val : fallback;
}

export function setTiledProp(
  properties: readonly TiledProperty[] | undefined,
  name: string,
  value: PropertyValue | undefined,
): TiledProperty[] {
  const filtered = (properties ?? []).filter((prop) => prop.name !== name);
  if (value === undefined || value === "") {
    return filtered;
  }
  const type: TiledProperty["type"] =
    typeof value === "boolean"
      ? "bool"
      : typeof value === "number"
        ? Number.isInteger(value)
          ? "int"
          : "float"
        : "string";
  return [...filtered, { name, type, value }];
}

export function getMapDisplayName(map: TiledMapJson, fallbackId: string): string {
  const name = getStringProp(map.properties, "name");
  return name.trim() || fallbackId;
}

export function getMapPlayerSpriteId(map: TiledMapJson): string {
  return getStringProp(map.properties, "playerSpriteId", DEFAULT_PLAYER_SPRITE_ID);
}

export function getMapNote(map: TiledMapJson): string {
  return getStringProp(map.properties, "note");
}

export function splitDialoguePages(raw: string): string[] {
  return raw
    .split(/\r?\n---\r?\n/)
    .map((page) => page.trim())
    .filter(Boolean);
}

export function joinDialoguePages(pages: readonly string[]): string {
  return pages
    .map((page) => page.trim())
    .filter(Boolean)
    .join(DIALOGUE_PAGE_SEPARATOR);
}

// ---------------------------------------------------------------------------
// Tileset solid-tile helpers
// ---------------------------------------------------------------------------

export function getTilesetSolidIds(tileset: TiledTilesetJson): number[] {
  const ids: number[] = [];
  for (const entry of tileset.tiles ?? []) {
    if (getTiledProp(entry.properties, "solid") === true) {
      ids.push(entry.id);
    }
  }
  return ids.sort((a, b) => a - b);
}

export function setTilesetSolidIds(
  tileset: TiledTilesetJson,
  solidIds: Iterable<number>,
): TiledTilesetJson {
  const solidSet = new Set(
    Array.from(solidIds).filter((id) => Number.isInteger(id) && id >= 0 && id < tileset.tilecount),
  );
  const existingById = new Map<number, TiledTilesetTileEntry>();
  for (const entry of tileset.tiles ?? []) {
    existingById.set(entry.id, entry);
  }

  const allIds = new Set<number>([...existingById.keys(), ...solidSet]);
  const nextTiles: TiledTilesetTileEntry[] = [];

  for (const id of Array.from(allIds).sort((a, b) => a - b)) {
    const existing = existingById.get(id);
    const otherProps = (existing?.properties ?? []).filter((prop) => prop.name !== "solid");
    if (solidSet.has(id)) {
      nextTiles.push({
        id,
        properties: [...otherProps, { name: "solid", type: "bool", value: true }],
      });
    } else if (otherProps.length > 0) {
      nextTiles.push({ id, properties: otherProps });
    }
  }

  const next: TiledTilesetJson = { ...tileset };
  if (nextTiles.length > 0) {
    next.tiles = nextTiles;
  } else {
    delete next.tiles;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Validation & defaults
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clampMapDimension(value: number): number {
  return Math.max(MIN_MAP_DIMENSION, Math.min(MAX_MAP_DIMENSION, Math.round(value)));
}

export function validateTilesetJson(input: unknown): TiledTilesetJson {
  if (!isRecord(input)) throw new Error("Tileset must be a JSON object.");
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : "";
  const image = typeof input.image === "string" && input.image.trim() ? input.image.trim() : "";
  if (!name) throw new Error('Tileset "name" is required.');
  if (!image) throw new Error('Tileset "image" is required.');

  const intField = (key: string, min: number, fallback?: number): number => {
    const v = input[key];
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min) {
      throw new Error(`Tileset "${key}" must be an integer >= ${min}.`);
    }
    return v;
  };

  const tilewidth = intField("tilewidth", 1);
  const tileheight = intField("tileheight", 1);
  const imagewidth = intField("imagewidth", 1);
  const imageheight = intField("imageheight", 1);
  const margin = intField("margin", 0, 0);
  const spacing = intField("spacing", 0, 0);
  const computedCols = Math.max(
    1,
    Math.floor((imagewidth - margin * 2 + spacing) / (tilewidth + spacing)),
  );
  const computedRows = Math.max(
    1,
    Math.floor((imageheight - margin * 2 + spacing) / (tileheight + spacing)),
  );
  const columns = intField("columns", 1, computedCols);
  const tilecount = intField("tilecount", 1, columns * computedRows);

  const tiles: TiledTilesetTileEntry[] = [];
  if (Array.isArray(input.tiles)) {
    for (const raw of input.tiles) {
      if (!isRecord(raw) || typeof raw.id !== "number" || !Number.isInteger(raw.id)) continue;
      const props: TiledProperty[] = [];
      if (Array.isArray(raw.properties)) {
        for (const p of raw.properties) {
          if (!isRecord(p) || typeof p.name !== "string") continue;
          if (
            typeof p.value === "string" ||
            typeof p.value === "number" ||
            typeof p.value === "boolean"
          ) {
            props.push({
              name: p.name,
              type:
                p.type === "bool" || p.type === "int" || p.type === "float" || p.type === "string"
                  ? p.type
                  : typeof p.value === "boolean"
                    ? "bool"
                    : typeof p.value === "number"
                      ? "int"
                      : "string",
              value: p.value,
            });
          }
        }
      }
      if (props.length > 0) {
        tiles.push({ id: raw.id, properties: props });
      }
    }
  }

  const properties: TiledProperty[] = [];
  if (Array.isArray(input.properties)) {
    for (const p of input.properties) {
      if (!isRecord(p) || typeof p.name !== "string") continue;
      if (
        typeof p.value === "string" ||
        typeof p.value === "number" ||
        typeof p.value === "boolean"
      ) {
        properties.push({
          name: p.name,
          type:
            p.type === "bool" || p.type === "int" || p.type === "float" || p.type === "string"
              ? p.type
              : typeof p.value === "boolean"
                ? "bool"
                : typeof p.value === "number"
                  ? "int"
                  : "string",
          value: p.value,
        });
      }
    }
  }

  return {
    name,
    image,
    imagewidth,
    imageheight,
    tilewidth,
    tileheight,
    columns,
    tilecount,
    margin,
    spacing,
    type: "tileset",
    tiledversion: typeof input.tiledversion === "string" ? input.tiledversion : "1.11.0",
    version: typeof input.version === "string" ? input.version : "1.10",
    ...(tiles.length > 0 ? { tiles } : {}),
    ...(properties.length > 0 ? { properties } : {}),
  };
}

export function validateTiledMapJson(input: unknown): TiledMapJson {
  if (!isRecord(input)) throw new Error("Map document must be a JSON object.");
  if (input.infinite === true) {
    throw new Error("Infinite maps are not supported.");
  }
  if (input.orientation !== undefined && input.orientation !== "orthogonal") {
    throw new Error("Only orthogonal maps are supported.");
  }

  const intField = (key: string, min: number, max?: number): number => {
    const v = input[key];
    if (
      typeof v !== "number" ||
      !Number.isInteger(v) ||
      v < min ||
      (max !== undefined && v > max)
    ) {
      throw new Error(`Map "${key}" is out of range.`);
    }
    return v;
  };

  const width = intField("width", MIN_MAP_DIMENSION, MAX_MAP_DIMENSION);
  const height = intField("height", MIN_MAP_DIMENSION, MAX_MAP_DIMENSION);
  const tilewidth = intField("tilewidth", 1, 128);
  const tileheight = intField("tileheight", 1, 128);
  const cellCount = width * height;

  if (!Array.isArray(input.tilesets) || input.tilesets.length === 0) {
    throw new Error("Map must reference at least one tileset.");
  }
  const tilesets: TiledExternalTilesetRef[] = input.tilesets.map((ref, idx) => {
    if (!isRecord(ref)) throw new Error(`Map tilesets[${idx}] must be an object.`);
    if (typeof ref.firstgid !== "number" || !Number.isInteger(ref.firstgid) || ref.firstgid < 1) {
      throw new Error(`Map tilesets[${idx}].firstgid must be a positive integer.`);
    }
    if (typeof ref.source !== "string" || !ref.source.trim()) {
      throw new Error(`Map tilesets[${idx}].source must reference an external .tsj tileset.`);
    }
    return { firstgid: ref.firstgid, source: ref.source.trim() };
  });

  if (!Array.isArray(input.layers) || input.layers.length === 0) {
    throw new Error("Map must contain at least one layer.");
  }

  const normalizeProps = (rawProps: unknown): TiledProperty[] | undefined => {
    if (!Array.isArray(rawProps)) return undefined;
    const out: TiledProperty[] = [];
    for (const p of rawProps) {
      if (!isRecord(p) || typeof p.name !== "string") continue;
      if (
        typeof p.value === "string" ||
        typeof p.value === "number" ||
        typeof p.value === "boolean"
      ) {
        out.push({
          name: p.name,
          type:
            p.type === "bool" || p.type === "int" || p.type === "float" || p.type === "string"
              ? p.type
              : typeof p.value === "boolean"
                ? "bool"
                : typeof p.value === "number"
                  ? "int"
                  : "string",
          value: p.value,
        });
      }
    }
    return out.length > 0 ? out : undefined;
  };

  let maxLayerId = 0;
  let maxObjectId = 0;
  const layers: TiledLayerJson[] = input.layers.map((raw, idx) => {
    if (!isRecord(raw)) throw new Error(`Map layers[${idx}] must be an object.`);
    const id = typeof raw.id === "number" && Number.isInteger(raw.id) ? raw.id : idx + 1;
    maxLayerId = Math.max(maxLayerId, id);
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `Layer ${id}`;
    const visible = raw.visible !== false;
    const opacity =
      typeof raw.opacity === "number" && Number.isFinite(raw.opacity)
        ? Math.max(0, Math.min(1, raw.opacity))
        : 1;
    const properties = normalizeProps(raw.properties);

    if (raw.type === "tilelayer") {
      if (!Array.isArray(raw.data) || raw.data.length !== cellCount) {
        throw new Error(`Tile layer "${name}" must have ${cellCount} CSV entries.`);
      }
      const data = raw.data.map((cell, ci) => {
        if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0) {
          throw new Error(`Tile layer "${name}" has invalid GID at index ${ci}.`);
        }
        return cell >>> 0;
      });
      return {
        id,
        name,
        type: "tilelayer",
        width,
        height,
        x: 0,
        y: 0,
        visible,
        opacity,
        data,
        ...(properties ? { properties } : {}),
      };
    }

    if (raw.type === "objectgroup") {
      const objects: TiledObjectJson[] = Array.isArray(raw.objects)
        ? raw.objects.map((o, oi) => {
            if (!isRecord(o)) throw new Error(`Object layer "${name}" object[${oi}] invalid.`);
            const oid = typeof o.id === "number" && Number.isInteger(o.id) ? o.id : oi + 1;
            maxObjectId = Math.max(maxObjectId, oid);
            const oProps = normalizeProps(o.properties);
            return {
              id: oid,
              name: typeof o.name === "string" ? o.name : "",
              type:
                typeof o.type === "string" ? o.type : typeof o.class === "string" ? o.class : "",
              x: typeof o.x === "number" && Number.isFinite(o.x) ? o.x : 0,
              y: typeof o.y === "number" && Number.isFinite(o.y) ? o.y : 0,
              width: typeof o.width === "number" && Number.isFinite(o.width) ? o.width : 0,
              height: typeof o.height === "number" && Number.isFinite(o.height) ? o.height : 0,
              visible: o.visible !== false,
              ...(oProps ? { properties: oProps } : {}),
            };
          })
        : [];
      return {
        id,
        name,
        type: "objectgroup",
        x: 0,
        y: 0,
        visible,
        opacity,
        objects,
        ...(properties ? { properties } : {}),
      };
    }

    throw new Error(`Unsupported layer type "${String(raw.type)}" in map.`);
  });

  const properties = normalizeProps(input.properties);

  return {
    compressionlevel: -1,
    width,
    height,
    tilewidth,
    tileheight,
    infinite: false,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: typeof input.tiledversion === "string" ? input.tiledversion : "1.11.0",
    type: "map",
    version: typeof input.version === "string" ? input.version : "1.10",
    nextlayerid: Math.max(
      typeof input.nextlayerid === "number" ? input.nextlayerid : 1,
      maxLayerId + 1,
    ),
    nextobjectid: Math.max(
      typeof input.nextobjectid === "number" ? input.nextobjectid : 1,
      maxObjectId + 1,
    ),
    tilesets,
    layers,
    ...(properties ? { properties } : {}),
  };
}

export function validateSpriteSheetDocument(input: unknown): SpriteSheetDocument {
  if (!isRecord(input)) throw new Error("Sprite sheet must be a JSON object.");
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!SLUG_PATTERN.test(id)) {
    throw new Error("Sprite id must be a valid slug (lowercase letters, numbers, hyphens).");
  }
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : id;
  const image = typeof input.image === "string" && input.image.trim() ? input.image.trim() : "";
  if (!image) throw new Error('Sprite "image" is required.');

  const intField = (key: string, min: number, fallback?: number): number => {
    const v = input[key];
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min) {
      throw new Error(`Sprite "${key}" must be an integer >= ${min}.`);
    }
    return v;
  };

  const frameWidth = intField("frameWidth", 1);
  const frameHeight = intField("frameHeight", 1);
  const imageWidth = intField("imageWidth", 1);
  const imageHeight = intField("imageHeight", 1);
  const margin = intField("margin", 0, 0);
  const spacing = intField("spacing", 0, 0);
  const computedCols = Math.max(
    1,
    Math.floor((imageWidth - margin * 2 + spacing) / (frameWidth + spacing)),
  );
  const columns = intField("columns", 1, computedCols);
  const chromaKey =
    typeof input.chromaKey === "string" && input.chromaKey.trim() ? input.chromaKey.trim() : null;

  const parseDir = (raw: unknown): SpriteDirectionConfig => {
    if (!isRecord(raw)) return { idle: 0, walk: [0] };
    const idle =
      typeof raw.idle === "number" && Number.isInteger(raw.idle) && raw.idle >= 0 ? raw.idle : 0;
    const walk = Array.isArray(raw.walk)
      ? raw.walk.filter((v): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0)
      : [idle];
    return {
      idle,
      walk: walk.length > 0 ? walk : [idle],
      ...(raw.flipX === true ? { flipX: true } : {}),
    };
  };

  const dirs = isRecord(input.directions) ? input.directions : {};
  return {
    version: 1,
    id,
    name,
    image,
    imageWidth,
    imageHeight,
    frameWidth,
    frameHeight,
    columns,
    margin,
    spacing,
    chromaKey,
    directions: {
      down: parseDir(dirs.down),
      up: parseDir(dirs.up),
      left: parseDir(dirs.left),
      right: parseDir(dirs.right),
    },
  };
}

export function createDefaultTiledMap(options: {
  id: string;
  name: string;
  width?: number;
  height?: number;
  tileSize?: number;
  tilesetId?: string;
  playerSpriteId?: string;
}): TiledMapJson {
  const width = clampMapDimension(options.width ?? DEFAULT_MAP_WIDTH);
  const height = clampMapDimension(options.height ?? DEFAULT_MAP_HEIGHT);
  const tileSize = options.tileSize ?? DEFAULT_TILE_SIZE;
  const tilesetId = options.tilesetId ?? DEFAULT_TILESET_ID;
  const playerSpriteId = options.playerSpriteId ?? DEFAULT_PLAYER_SPRITE_ID;
  const cellCount = width * height;

  const ground = Array.from({ length: cellCount }, () => 1);
  const midRow = Math.floor(height / 2);
  for (let x = 1; x < width - 1; x++) {
    ground[midRow * width + x] = 2;
  }

  const spawnTileX = Math.min(2, width - 1);
  const spawnTileY = Math.min(midRow, height - 1);

  return {
    compressionlevel: -1,
    width,
    height,
    tilewidth: tileSize,
    tileheight: tileSize,
    infinite: false,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: "1.11.0",
    type: "map",
    version: "1.10",
    nextlayerid: 5,
    nextobjectid: 2,
    tilesets: [{ firstgid: 1, source: tilesetSourceForId(tilesetId) }],
    layers: [
      {
        id: 1,
        name: "ground",
        type: "tilelayer",
        width,
        height,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: ground,
      },
      {
        id: 2,
        name: "overhead",
        type: "tilelayer",
        width,
        height,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: Array.from({ length: cellCount }, () => 0),
      },
      {
        id: 3,
        name: "collision",
        type: "tilelayer",
        width,
        height,
        x: 0,
        y: 0,
        visible: false,
        opacity: 1,
        data: Array.from({ length: cellCount }, () => 0),
      },
      {
        id: 4,
        name: "objects",
        type: "objectgroup",
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        objects: [
          {
            id: 1,
            name: "default",
            type: "spawn",
            x: spawnTileX * tileSize,
            y: spawnTileY * tileSize,
            width: 16,
            height: 16,
            visible: true,
            properties: [{ name: "facing", type: "string", value: "down" }],
          },
        ],
      },
    ],
    properties: [
      { name: "name", type: "string", value: options.name.trim() || options.id },
      { name: "playerSpriteId", type: "string", value: playerSpriteId },
    ],
  };
}

// ---------------------------------------------------------------------------
// Map manipulation helpers (editor + play)
// ---------------------------------------------------------------------------

export function getTiledObjectLayer(map: TiledMapJson): TiledObjectLayerJson | undefined {
  return map.layers.find((layer): layer is TiledObjectLayerJson => layer.type === "objectgroup");
}

export function getMapObjects(map: TiledMapJson): TiledObjectJson[] {
  return map.layers
    .filter((layer): layer is TiledObjectLayerJson => layer.type === "objectgroup")
    .flatMap((layer) => layer.objects);
}

export function getPrimarySpawnObject(
  map: TiledMapJson,
  preferredName?: string,
): TiledObjectJson | undefined {
  const spawns = getMapObjects(map).filter((obj) => obj.type === "spawn");
  if (preferredName) {
    const exact = spawns.find((obj) => obj.name === preferredName);
    if (exact) return exact;
  }
  return spawns.find((obj) => obj.name === "default") ?? spawns[0];
}

export function setPrimarySpawnTile(map: TiledMapJson, tileX: number, tileY: number): TiledMapJson {
  const clampedX = Math.max(0, Math.min(map.width - 1, tileX));
  const clampedY = Math.max(0, Math.min(map.height - 1, tileY));
  const px = clampedX * map.tilewidth;
  const py = clampedY * map.tileheight;

  const existing = getPrimarySpawnObject(map);
  const hasObjectLayer = map.layers.some((layer) => layer.type === "objectgroup");

  if (existing) {
    return {
      ...map,
      layers: map.layers.map((layer) =>
        layer.type !== "objectgroup"
          ? layer
          : {
              ...layer,
              objects: layer.objects.map((obj) =>
                obj.id === existing.id ? { ...obj, x: px, y: py } : obj,
              ),
            },
      ),
    };
  }

  const nextId = map.nextobjectid;
  const newSpawn: TiledObjectJson = {
    id: nextId,
    name: "default",
    type: "spawn",
    x: px,
    y: py,
    width: 16,
    height: 16,
    visible: true,
    properties: [{ name: "facing", type: "string", value: "down" }],
  };

  if (hasObjectLayer) {
    let added = false;
    return {
      ...map,
      nextobjectid: nextId + 1,
      layers: map.layers.map((layer) => {
        if (layer.type === "objectgroup" && !added) {
          added = true;
          return { ...layer, objects: [...layer.objects, newSpawn] };
        }
        return layer;
      }),
    };
  }

  return {
    ...map,
    nextlayerid: map.nextlayerid + 1,
    nextobjectid: nextId + 1,
    layers: [
      ...map.layers,
      {
        id: map.nextlayerid,
        name: "objects",
        type: "objectgroup",
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        objects: [newSpawn],
      },
    ],
  };
}

export function resizeTiledMap(
  map: TiledMapJson,
  nextWidthRaw: number,
  nextHeightRaw: number,
  groundFillGid = 0,
): TiledMapJson {
  const nextWidth = clampMapDimension(nextWidthRaw);
  const nextHeight = clampMapDimension(nextHeightRaw);
  if (nextWidth === map.width && nextHeight === map.height) return map;

  const resizeData = (source: readonly number[], fill: number): number[] => {
    const next = Array.from({ length: nextWidth * nextHeight }, () => fill);
    const copyW = Math.min(map.width, nextWidth);
    const copyH = Math.min(map.height, nextHeight);
    for (let y = 0; y < copyH; y++) {
      for (let x = 0; x < copyW; x++) {
        next[y * nextWidth + x] = source[y * map.width + x] ?? fill;
      }
    }
    return next;
  };

  const maxPixelX = Math.max(0, (nextWidth - 1) * map.tilewidth);
  const maxPixelY = Math.max(0, (nextHeight - 1) * map.tileheight);

  return {
    ...map,
    width: nextWidth,
    height: nextHeight,
    layers: map.layers.map((layer, index) => {
      if (layer.type === "tilelayer") {
        const fill = index === 0 && layer.name !== "collision" ? groundFillGid : 0;
        return {
          ...layer,
          width: nextWidth,
          height: nextHeight,
          data: resizeData(layer.data, fill),
        };
      }
      return {
        ...layer,
        objects: layer.objects.map((obj) => ({
          ...obj,
          x: Math.max(0, Math.min(maxPixelX, obj.x)),
          y: Math.max(0, Math.min(maxPixelY, obj.y)),
        })),
      };
    }),
  };
}

export function bundleToEngineTileMap(bundle: LoadedMapBundle): TileMap {
  return parseTiledMap(bundle.map, {
    resolveTileset: (source) => {
      const id = tilesetIdFromSource(source);
      const record = bundle.tilesets[id];
      if (!record) {
        throw new Error(`Missing external tileset "${id}" (referenced as "${source}").`);
      }
      return record.tileset;
    },
    resolveImage: (imagePath) => resolveGameImageUrl(imagePath),
  });
}

export function summarizeTiledMap(id: string, map: TiledMapJson, filePath: string): MapSummary {
  const objects = getMapObjects(map);
  const hasCollision = map.layers.some(
    (layer) =>
      layer.type === "tilelayer" && layer.name === "collision" && layer.data.some((v) => v !== 0),
  );
  const note = getMapNote(map);
  return {
    id,
    name: getMapDisplayName(map, id),
    width: map.width,
    height: map.height,
    tileWidth: map.tilewidth,
    tileHeight: map.tileheight,
    tilesetIds: map.tilesets.map((ref) => tilesetIdFromSource(ref.source)),
    spawnCount: objects.filter((o) => o.type === "spawn").length,
    objectCount: objects.length,
    hasCollision,
    filePath,
    ...(note ? { note } : {}),
  };
}

// ---------------------------------------------------------------------------
// Collision, bounds, and warp checks for Play Mode
// ---------------------------------------------------------------------------

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Hitbox {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

/**
 * Feet/body collision box for a solid sprite object (e.g. NPC).
 * Leaves the top ~6px passable for authentic 2.5D Y-sorted overlap while
 * preventing the player from walking through the entity.
 */
export function solidObjectHitbox(obj: {
  x: number;
  y: number;
  width?: number;
  height?: number;
}): Rect {
  const w = Math.max(8, obj.width || 16);
  const h = Math.max(8, obj.height || 16);
  const padX = w >= 12 ? 2 : 0;
  const topInset = h >= 12 ? 6 : 0;
  return {
    x: obj.x + padX,
    y: obj.y + topInset,
    width: Math.max(4, w - padX * 2),
    height: Math.max(4, h - topInset),
  };
}

/**
 * Feet hitbox for a 16×16 character sprite.
 * On 8×8 GB Studio maps, uses a 12×6 feet box so the player passes cleanly
 * through 8px-tall corridors and 16px-wide doorways.
 */
export function playerHitboxForTileSize(tileWidth: number, tileHeight: number): Hitbox {
  if (tileWidth <= 8 || tileHeight <= 8) {
    return { offsetX: 2, offsetY: 9, width: 12, height: 6 };
  }
  return { offsetX: 2, offsetY: 6, width: 12, height: 9 };
}

export function isTileSolid(map: TileMap, tileX: number, tileY: number): boolean {
  if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) {
    return true;
  }
  const idx = tileY * map.width + tileX;

  const collisionLayer = map.tileLayers.find((layer) => layer.name === "collision");
  if (collisionLayer && (collisionLayer.data[idx] ?? 0) !== 0) {
    return true;
  }

  for (const layer of map.tileLayers) {
    if (!layer.visible || layer.name === "collision") continue;
    const rawGid = layer.data[idx] ?? 0;
    const gid = stripTileFlags(rawGid);
    if (gid === 0) continue;
    const tileset = findTileset(map.tilesets, gid);
    if (!tileset?.tileProperties) continue;
    const localId = gid - tileset.firstGid;
    if (tileset.tileProperties[localId]?.solid === true) {
      return true;
    }
  }

  return false;
}

export function hitboxCollides(
  map: TileMap,
  pos: Point,
  hitbox: Hitbox,
  solidObjects?: readonly Rect[],
): boolean {
  const left = pos.x + hitbox.offsetX;
  const top = pos.y + hitbox.offsetY;
  const right = left + hitbox.width - 0.001;
  const bottom = top + hitbox.height - 0.001;

  const minTx = Math.floor(left / map.tileWidth);
  const maxTx = Math.floor(right / map.tileWidth);
  const minTy = Math.floor(top / map.tileHeight);
  const maxTy = Math.floor(bottom / map.tileHeight);

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (isTileSolid(map, tx, ty)) return true;
    }
  }

  if (solidObjects && solidObjects.length > 0) {
    const playerBox: Rect = {
      x: left,
      y: top,
      width: hitbox.width,
      height: hitbox.height,
    };
    for (const solid of solidObjects) {
      if (rectanglesOverlap(playerBox, solid)) return true;
    }
  }

  return false;
}

/**
 * Advances `current` by `(dx, dy)` with axis-separated collision sliding and map-bounds clamping.
 */
export function moveWithCollision(
  map: TileMap,
  current: Point,
  dx: number,
  dy: number,
  spriteSize: { width: number; height: number },
  hitbox: Hitbox,
  solidObjects?: readonly Rect[],
): Point {
  const maxX = Math.max(0, map.width * map.tileWidth - spriteSize.width);
  const maxY = Math.max(0, map.height * map.tileHeight - spriteSize.height);

  let nextX = current.x;
  let nextY = current.y;

  if (dx !== 0) {
    const candidateX = Math.max(0, Math.min(maxX, nextX + dx));
    if (!hitboxCollides(map, { x: candidateX, y: nextY }, hitbox, solidObjects)) {
      nextX = candidateX;
    }
  }

  if (dy !== 0) {
    const candidateY = Math.max(0, Math.min(maxY, nextY + dy));
    if (!hitboxCollides(map, { x: nextX, y: candidateY }, hitbox, solidObjects)) {
      nextY = candidateY;
    }
  }

  return { x: nextX, y: nextY };
}

export function rectanglesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
