import type { Tileset } from "../../engine";

export interface PaletteTile {
  readonly gid: number;
  readonly id: string;
  readonly label: string;
  /** Hint for future collision layer painting (not enforced in v1 gameplay). */
  readonly defaultSolid: boolean;
}

export interface TilesetDefinition {
  readonly id: string;
  readonly label: string;
  /** Static public URL resolved at runtime (never a build-hashed asset URL). */
  readonly image: string;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly columns: number;
  readonly tileCount: number;
  readonly margin: number;
  readonly spacing: number;
  readonly palette: readonly PaletteTile[];
}

export const DEFAULT_TILESET_ID = "starter-terrain" as const;

export const TILESETS: readonly TilesetDefinition[] = [
  {
    id: DEFAULT_TILESET_ID,
    label: "Starter Terrain",
    image: "/game/tiles/starter-terrain.png",
    tileWidth: 16,
    tileHeight: 16,
    columns: 4,
    tileCount: 8,
    margin: 1,
    spacing: 2,
    palette: [
      { gid: 1, id: "grass", label: "Grass", defaultSolid: false },
      { gid: 2, id: "path", label: "Path", defaultSolid: false },
      { gid: 3, id: "water", label: "Water", defaultSolid: true },
      { gid: 4, id: "wall", label: "Stone wall", defaultSolid: true },
      { gid: 5, id: "tree", label: "Tree", defaultSolid: true },
      { gid: 6, id: "wood", label: "Wood floor", defaultSolid: false },
      { gid: 7, id: "flowers", label: "Flowers", defaultSolid: false },
      { gid: 8, id: "door", label: "Doorway", defaultSolid: false },
    ],
  },
] as const;

export const PLAYER_SPRITE = {
  sheet: "/game/sprites/starter-player.png",
  width: 16,
  height: 16,
  columns: 4,
} as const;

export function getTilesetDefinition(tilesetId: string): TilesetDefinition | undefined {
  return TILESETS.find((item) => item.id === tilesetId);
}

export function resolveTileset(tilesetId: string): TilesetDefinition {
  return getTilesetDefinition(tilesetId) ?? TILESETS[0];
}

export function toEngineTileset(definition: TilesetDefinition, firstGid = 1): Tileset {
  return {
    firstGid,
    image: definition.image,
    tileWidth: definition.tileWidth,
    tileHeight: definition.tileHeight,
    columns: definition.columns,
    tileCount: definition.tileCount,
    margin: definition.margin,
    spacing: definition.spacing,
  };
}
