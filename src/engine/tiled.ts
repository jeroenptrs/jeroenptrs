import type {
  MapObject,
  ObjectLayerData,
  Properties,
  PropertyValue,
  TileLayerData,
  TileMap,
  Tileset,
} from "./types";

/**
 * Tiled stores flip and rotation flags in the top four bits of a tile id.
 * The engine does not draw flipped tiles, so the parser removes the flags.
 */
const GID_MASK = 0x0fffffff;

export interface ParseTiledOptions {
  /**
   * Maps the image path from the Tiled file to a URL that the browser loads.
   * Tiled writes the path relative to the map file.
   */
  resolveImage: (path: string) => string;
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

function parseTileset(source: Json, options: ParseTiledOptions): Tileset {
  if (typeof source.source === "string") {
    throw new Error(
      `Tiled map: the tileset "${source.source}" is an external file. ` +
        "In Tiled, select the tileset and choose Embed Tileset, then export again.",
    );
  }
  const image = source.image;
  if (typeof image !== "string") {
    throw new Error(
      `Tiled map: the tileset "${str(source, "name")}" has no single image. ` +
        "Image-collection tilesets are not supported.",
    );
  }
  return {
    firstGid: num(source, "firstgid"),
    image: options.resolveImage(image),
    tileWidth: num(source, "tilewidth"),
    tileHeight: num(source, "tileheight"),
    columns: num(source, "columns"),
    tileCount: num(source, "tilecount"),
    margin: num(source, "margin", 0),
    spacing: num(source, "spacing", 0),
  };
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
  for (let index = 0; index < cellCount; index++) {
    const gid: unknown = data[index];
    cells[index] = typeof gid === "number" ? (gid & GID_MASK) >>> 0 : 0;
  }
  return {
    name,
    data: cells,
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
 * Converts a Tiled JSON map into a `TileMap`.
 *
 * Supported: orthogonal maps of a fixed size, CSV tile layers, object layers,
 * and embedded tilesets that use one image. Group layers are flattened.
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
    .map((tileset) => parseTileset(tileset, options))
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
