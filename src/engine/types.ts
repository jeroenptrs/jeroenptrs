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
  /** Optional per-tile custom properties keyed by local tile id (`0..tileCount-1`). */
  readonly tileProperties?: Readonly<Record<number, Properties>>;
}

export interface TileLayerData {
  readonly name: string;
  /** Global tile ids in row-major order (flip bits cleared). 0 means an empty cell. */
  readonly data: Uint32Array;
  /**
   * Optional per-cell 3-bit Tiled flip/rotation flags in row-major order:
   * bit 2 (4) = horizontal flip, bit 1 (2) = vertical flip, bit 0 (1) = diagonal flip.
   */
  readonly flags?: Uint8Array;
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
