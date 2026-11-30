export interface Point {
  x: number;
  y: number;
}

export type PropertyValue = string | number | boolean;
export type Properties = Readonly<Record<string, PropertyValue>>;

/** One sprite sheet that holds tiles. All sizes are in native pixels. */
export interface Tileset {
  /** The global id of the first tile in this tileset. */
  readonly firstGid: number;
  /** The URL that the browser loads. */
  readonly image: string;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly columns: number;
  readonly tileCount: number;
  /** The gap between the edge of the image and the first tile. */
  readonly margin: number;
  /** The gap between two tiles in the image. */
  readonly spacing: number;
}

export interface TileLayerData {
  readonly name: string;
  /** Global tile ids in row-major order. 0 means an empty cell. */
  readonly data: Uint32Array;
  readonly visible: boolean;
  readonly opacity: number;
  readonly properties: Properties;
}

export interface MapObject {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly properties: Properties;
}

export interface ObjectLayerData {
  readonly name: string;
  readonly objects: readonly MapObject[];
  readonly properties: Properties;
}

export interface TileMap {
  /** The map width in tiles. */
  readonly width: number;
  /** The map height in tiles. */
  readonly height: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly tileLayers: readonly TileLayerData[];
  readonly objectLayers: readonly ObjectLayerData[];
  /** Sorted by `firstGid`, ascending. */
  readonly tilesets: readonly Tileset[];
  readonly properties: Properties;
}
