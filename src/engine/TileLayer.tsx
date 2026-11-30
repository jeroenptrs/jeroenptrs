import { memo, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useCamera } from "./Camera";
import {
  extractTileFlags,
  findTileset,
  stripTileFlags,
  tileFlipTransform,
  tileSourcePosition,
  visibleChunks,
  type ChunkRange,
} from "./math";
import type { Point, TileLayerData, TileMap } from "./types";
import { useViewport } from "./Viewport";

export interface LayerProps {
  /** The stacking order. A higher layer covers a lower layer. */
  z?: number;
  children?: ReactNode;
}

/**
 * A plane inside the world. Put sprites in a layer, so that their y-sorted
 * `z-index` values stay between the tile layers below and above them.
 */
export function Layer({ z = 0, children }: LayerProps) {
  return (
    <div
      data-engine="layer"
      style={{ position: "absolute", inset: 0, zIndex: z, isolation: "isolate" }}
    >
      {children}
    </div>
  );
}

export interface TileLayerProps {
  map: TileMap;
  /** The tile layer to draw. */
  layer: TileLayerData;
  /** The stacking order. A higher layer covers a lower layer. */
  z?: number;
  /** The number of tiles per chunk side. Defaults to 16. */
  chunkSize?: number;
  /** The extra chunks to keep around the view. Defaults to 1. */
  margin?: number;
}

const TILE_STYLE: CSSProperties = {
  position: "absolute",
  backgroundRepeat: "no-repeat",
  imageRendering: "pixelated",
};

interface ChunkProps {
  map: TileMap;
  layer: TileLayerData;
  column: number;
  row: number;
  chunkSize: number;
}

/**
 * One block of tiles. The props of a chunk never change while the chunk is
 * visible, so `memo` skips the chunk when the visible range changes.
 */
const Chunk = memo(function Chunk({ map, layer, column, row, chunkSize }: ChunkProps) {
  const tiles: ReactNode[] = [];
  const x0 = column * chunkSize;
  const y0 = row * chunkSize;
  const x1 = Math.min(x0 + chunkSize, map.width);
  const y1 = Math.min(y0 + chunkSize, map.height);

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = y * map.width + x;
      const rawGid = layer.data[idx] ?? 0;
      const gid = stripTileFlags(rawGid);
      if (gid === 0) continue;
      const tileset = findTileset(map.tilesets, gid);
      if (tileset === undefined) continue;
      const source = tileSourcePosition(tileset, gid);
      const flags = (layer.flags?.[idx] ?? 0) | extractTileFlags(rawGid);
      const transform = tileFlipTransform(flags);
      tiles.push(
        <div
          key={idx}
          style={{
            ...TILE_STYLE,
            left: (x - x0) * map.tileWidth,
            // Tiled aligns a tile that is taller than the grid to the bottom.
            top: (y - y0 + 1) * map.tileHeight - tileset.tileHeight,
            width: tileset.tileWidth,
            height: tileset.tileHeight,
            backgroundImage: `url(${JSON.stringify(tileset.image)})`,
            backgroundPosition: `${-source.x}px ${-source.y}px`,
            ...(transform ? { transform, transformOrigin: "center" } : {}),
          }}
        />,
      );
    }
  }

  return (
    <div
      data-engine="chunk"
      style={{ position: "absolute", left: x0 * map.tileWidth, top: y0 * map.tileHeight }}
    >
      {tiles}
    </div>
  );
});

function rangeKey(range: ChunkRange): string {
  return `${range.c0},${range.c1},${range.r0},${range.r1}`;
}

/**
 * Draws one tile layer of a map. The layer renders only the chunks near the
 * camera, and it renders React only when the camera enters a new chunk.
 */
export function TileLayer(props: TileLayerProps) {
  const { map, layer, z = 0, chunkSize = 16, margin = 1 } = props;
  const camera = useCamera();
  const viewport = useViewport();

  const keyFor = (position: Point) =>
    rangeKey(
      visibleChunks({
        camera: position,
        view: viewport,
        chunkWidth: chunkSize * map.tileWidth,
        chunkHeight: chunkSize * map.tileHeight,
        chunkCols: Math.ceil(map.width / chunkSize),
        chunkRows: Math.ceil(map.height / chunkSize),
        margin,
      }),
    );

  // The snapshot is a string, so React compares it by value and skips the
  // render while the camera stays inside the same chunks.
  const key = useSyncExternalStore(
    camera.subscribe,
    () => keyFor(camera.get()),
    () => keyFor(camera.get()),
  );
  const [c0 = 0, c1 = 0, r0 = 0, r1 = 0] = key.split(",").map(Number);

  const chunks: ReactNode[] = [];
  if (layer.visible) {
    for (let row = r0; row <= r1; row++) {
      for (let column = c0; column <= c1; column++) {
        chunks.push(
          <Chunk
            key={`${column},${row}`}
            map={map}
            layer={layer}
            column={column}
            row={row}
            chunkSize={chunkSize}
          />,
        );
      }
    }
  }

  return (
    <div
      data-engine="tile-layer"
      data-layer={layer.name}
      style={{ position: "absolute", inset: 0, zIndex: z, opacity: layer.opacity }}
    >
      {chunks}
    </div>
  );
}
