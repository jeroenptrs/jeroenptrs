import { extractTileFlags, stripTileFlags } from "./math";
import type {
  MapObject,
  ObjectLayerData,
  Properties,
  PropertyValue,
  TileLayerData,
  TileMap,
  Tileset,
} from "./types";

export interface ParseTiledOptions {
  /**
   * Maps the image path from the Tiled file to a URL that the browser loads.
   * Tiled writes the path relative to the map or external tileset file.
   */
  resolveImage: (path: string, context?: { tilesetSource?: string }) => string;
  /**
   * Resolves an external Tiled JSON tileset (`.tsj`) referenced by `source`.
   * When omitted, external tilesets throw an error explaining how to embed them.
   */
  resolveTileset?: (source: string) => unknown;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(source: Json, key: string, fallback?: number): number {
  const value = source[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Tiled map: expected a number at "${key}".`);
}

function str(source: Json, key: string, fallback = ""): string {
  const value = source[key];
  return typeof value === "string" ? value : fallback;
}

function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function parseProperties(source: Json): Properties {
  const result: Record<string, PropertyValue> = {};
  for (const property of records(source.properties)) {
    const name = property.name;
    const value = property.value;
    if (typeof name !== "string") continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      result[name] = value;
    }
  }
  return result;
}

function parseTileProperties(source: Json): Readonly<Record<number, Properties>> | undefined {
  const tileEntries = records(source.tiles);
  if (tileEntries.length === 0) return undefined;
  const map: Record<number, Properties> = {};
  let hasAny = false;
  for (const entry of tileEntries) {
    const id = entry.id;
    if (typeof id !== "number" || !Number.isInteger(id) || id < 0) continue;
    const props = parseProperties(entry);
    if (Object.keys(props).length > 0) {
      map[id] = props;
      hasAny = true;
    }
  }
  return hasAny ? map : undefined;
}

/** Parses a Tiled JSON tileset (`.tsj` or embedded) into an engine `Tileset`. */
export function parseTiledTileset(
  source: unknown,
  firstGid: number,
  resolveImage: (path: string, context?: { tilesetSource?: string }) => string,
  tilesetSource?: string,
): Tileset {
  if (!isRecord(source)) {
    throw new Error(
      `Tiled map: external tileset "${tilesetSource ?? ""}" did not resolve to a JSON object.`,
    );
  }
  const image = source.image;
  if (typeof image !== "string") {
    throw new Error(
      `Tiled map: the tileset "${str(source, "name")}" has no single image. ` +
        "Image-collection tilesets are not supported.",
    );
  }
  const tileProperties = parseTileProperties(source);
  return {
    firstGid,
    image: resolveImage(image, tilesetSource ? { tilesetSource } : undefined),
    tileWidth: num(source, "tilewidth"),
    tileHeight: num(source, "tileheight"),
    columns: num(source, "columns"),
    tileCount: num(source, "tilecount"),
    margin: num(source, "margin", 0),
    spacing: num(source, "spacing", 0),
    ...(tileProperties ? { tileProperties } : {}),
  };
}

function parseTilesetRef(source: Json, options: ParseTiledOptions): Tileset {
  const firstGid = num(source, "firstgid");
  if (typeof source.source === "string") {
    if (!options.resolveTileset) {
      throw new Error(
        `Tiled map: the tileset "${source.source}" is an external file. ` +
          "In Tiled, select the tileset and choose Embed Tileset, then export again.",
      );
    }
    const external = options.resolveTileset(source.source);
    return parseTiledTileset(external, firstGid, options.resolveImage, source.source);
  }
  return parseTiledTileset(source, firstGid, options.resolveImage);
}

function parseTileLayer(source: Json, cellCount: number): TileLayerData {
  const name = str(source, "name");
  const data = source.data;
  if (!Array.isArray(data)) {
    throw new Error(
      `Tiled map: the layer "${name}" is not stored as CSV. ` +
        "In the map properties, set Tile Layer Format to CSV.",
    );
  }
  if (data.length !== cellCount) {
    throw new Error(
      `Tiled map: the layer "${name}" has ${data.length} cells, expected ${cellCount}.`,
    );
  }
  const cells = new Uint32Array(cellCount);
  let flags: Uint8Array | undefined;
  for (let index = 0; index < cellCount; index++) {
    const raw: unknown = data[index];
    if (typeof raw !== "number") {
      cells[index] = 0;
      continue;
    }
    cells[index] = stripTileFlags(raw);
    const tileFlags = extractTileFlags(raw);
    if (tileFlags !== 0) {
      flags ??= new Uint8Array(cellCount);
      flags[index] = tileFlags;
    }
  }
  return {
    name,
    data: cells,
    ...(flags ? { flags } : {}),
    visible: source.visible !== false,
    opacity: num(source, "opacity", 1),
    properties: parseProperties(source),
  };
}

function parseObject(source: Json): MapObject {
  return {
    id: num(source, "id", 0),
    name: str(source, "name"),
    // Tiled 1.9 wrote "class". Every other version writes "type".
    type: str(source, "type", str(source, "class")),
    x: num(source, "x", 0),
    y: num(source, "y", 0),
    width: num(source, "width", 0),
    height: num(source, "height", 0),
    properties: parseProperties(source),
  };
}

function parseObjectLayer(source: Json): ObjectLayerData {
  return {
    name: str(source, "name"),
    objects: records(source.objects).map(parseObject),
    properties: parseProperties(source),
  };
}

/**
 * Converts a Tiled JSON map (`.tmj`) into a `TileMap`.
 *
 * Supported: orthogonal maps of a fixed size, CSV tile layers with flip/rotation
 * flags, object layers, embedded single-image tilesets, and external `.tsj`
 * tilesets (when `resolveTileset` is provided). Group layers are flattened.
 */
export function parseTiledMap(json: unknown, options: ParseTiledOptions): TileMap {
  if (!isRecord(json)) throw new Error("Tiled map: the input is not an object.");
  if (str(json, "orientation", "orthogonal") !== "orthogonal") {
    throw new Error("Tiled map: only orthogonal maps are supported.");
  }
  if (json.infinite === true) {
    throw new Error(
      "Tiled map: infinite maps are not supported. In the map properties, clear Infinite.",
    );
  }

  const width = num(json, "width");
  const height = num(json, "height");
  const tileLayers: TileLayerData[] = [];
  const objectLayers: ObjectLayerData[] = [];

  const visit = (layers: Json[]) => {
    for (const layer of layers) {
      if (layer.type === "tilelayer") tileLayers.push(parseTileLayer(layer, width * height));
      else if (layer.type === "objectgroup") objectLayers.push(parseObjectLayer(layer));
      else if (layer.type === "group") visit(records(layer.layers));
    }
  };
  visit(records(json.layers));

  const tilesets = records(json.tilesets)
    .map((tileset) => parseTilesetRef(tileset, options))
    .sort((a, b) => a.firstGid - b.firstGid);

  return {
    width,
    height,
    tileWidth: num(json, "tilewidth"),
    tileHeight: num(json, "tileheight"),
    tileLayers,
    objectLayers,
    tilesets,
    properties: parseProperties(json),
  };
}

/** Returns a tile layer by name, or throws with the names that exist. */
export function getTileLayer(map: TileMap, name: string): TileLayerData {
  const layer = map.tileLayers.find((candidate) => candidate.name === name);
  if (layer === undefined) {
    const names = map.tileLayers.map((candidate) => candidate.name).join(", ");
    throw new Error(`The map has no tile layer "${name}". It has: ${names}.`);
  }
  return layer;
}

/** Returns every object in the map that has the given type. */
export function getObjects(map: TileMap, type: string): MapObject[] {
  return map.objectLayers.flatMap((layer) => layer.objects.filter((item) => item.type === type));
}
