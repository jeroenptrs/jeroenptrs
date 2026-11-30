import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Direction } from "../../engine";
import { decodeGbsCollisionRle, gbsCollisionToSolidGrid } from "./gbs-rle";
import { preprocessPngChromaKey, readPngDimensions } from "./png-chroma";
import {
  joinDialoguePages,
  setTilesetSolidIds,
  tilesetSourceForId,
  validateSpriteSheetDocument,
  validateTiledMapJson,
  validateTilesetJson,
  type SpriteSheetDocument,
  type TiledLayerJson,
  type TiledMapJson,
  type TiledObjectJson,
  type TiledProperty,
  type TiledTilesetJson,
} from "./tiled-schema";

// ---------------------------------------------------------------------------
// Minimal Tiled XML (.tmx / .tsx) parsers (reproducible, zero dependencies)
// ---------------------------------------------------------------------------

export interface ParsedTmxTilesetRef {
  firstgid: number;
  source: string;
}

export interface ParsedTmxLayer {
  id: number;
  name: string;
  width: number;
  height: number;
  data: number[];
}

export interface ParsedTmxMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  tilesets: ParsedTmxTilesetRef[];
  layers: ParsedTmxLayer[];
}

export interface ParsedTsxTileset {
  name: string;
  tilewidth: number;
  tileheight: number;
  tilecount: number;
  columns: number;
  margin: number;
  spacing: number;
  imageSource: string;
  imageWidth: number;
  imageHeight: number;
  transparentColor: string | null;
}

function parseXmlAttrs(tagBody: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(tagBody)) !== null) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

export function parseTsxXml(xml: string): ParsedTsxTileset {
  const tsMatch = /<tileset\b([^>]+)>/.exec(xml);
  const imgMatch = /<image\b([^>]+)\/?>/.exec(xml);
  if (!tsMatch || !imgMatch) {
    throw new Error("Invalid .tsx file: missing <tileset> or <image> element.");
  }
  const ts = parseXmlAttrs(tsMatch[1]);
  const img = parseXmlAttrs(imgMatch[1]);
  return {
    name: ts.name ?? "",
    tilewidth: Number.parseInt(ts.tilewidth ?? "8", 10),
    tileheight: Number.parseInt(ts.tileheight ?? "8", 10),
    tilecount: Number.parseInt(ts.tilecount ?? "0", 10),
    columns: Number.parseInt(ts.columns ?? "1", 10),
    margin: Number.parseInt(ts.margin ?? "0", 10),
    spacing: Number.parseInt(ts.spacing ?? "0", 10),
    imageSource: img.source ?? "",
    imageWidth: Number.parseInt(img.width ?? "0", 10),
    imageHeight: Number.parseInt(img.height ?? "0", 10),
    transparentColor: img.trans ? `#${img.trans.replace(/^#/, "").toLowerCase()}` : null,
  };
}

export function parseTmxXml(xml: string): ParsedTmxMap {
  const mapMatch = /<map\b([^>]+)>/.exec(xml);
  if (!mapMatch) {
    throw new Error("Invalid .tmx file: missing <map> element.");
  }
  const mapAttrs = parseXmlAttrs(mapMatch[1]);
  const width = Number.parseInt(mapAttrs.width ?? "0", 10);
  const height = Number.parseInt(mapAttrs.height ?? "0", 10);
  const tilewidth = Number.parseInt(mapAttrs.tilewidth ?? "8", 10);
  const tileheight = Number.parseInt(mapAttrs.tileheight ?? "8", 10);

  const tilesets: ParsedTmxTilesetRef[] = [];
  const tsRe = /<tileset\b([^>]+)\/>/g;
  let tsMatch: RegExpExecArray | null;
  while ((tsMatch = tsRe.exec(xml)) !== null) {
    const a = parseXmlAttrs(tsMatch[1]);
    if (a.firstgid && a.source) {
      tilesets.push({
        firstgid: Number.parseInt(a.firstgid, 10),
        source: a.source,
      });
    }
  }

  const layers: ParsedTmxLayer[] = [];
  const layerRe = /<layer\b([^>]+)>([\s\S]*?)<\/layer>/g;
  let layerMatch: RegExpExecArray | null;
  while ((layerMatch = layerRe.exec(xml)) !== null) {
    const a = parseXmlAttrs(layerMatch[1]);
    const dataMatch = /<data\b([^>]*)>([\s\S]*?)<\/data>/.exec(layerMatch[2]);
    if (!dataMatch) continue;
    const dataAttrs = parseXmlAttrs(dataMatch[1]);
    if (dataAttrs.encoding !== "csv") {
      throw new Error(
        `Unsupported .tmx encoding "${dataAttrs.encoding ?? "xml"}" on layer "${a.name}".`,
      );
    }
    const values = dataMatch[2]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((token) => Number.parseInt(token, 10) >>> 0);
    layers.push({
      id: Number.parseInt(a.id ?? String(layers.length + 1), 10),
      name: a.name ?? `Layer ${layers.length + 1}`,
      width: Number.parseInt(a.width ?? String(width), 10),
      height: Number.parseInt(a.height ?? String(height), 10),
      data: values,
    });
  }

  return { width, height, tilewidth, tileheight, tilesets, layers };
}

// ---------------------------------------------------------------------------
// GB Studio 4.1.0 scene / actor / trigger extraction
// ---------------------------------------------------------------------------

interface GbsEvent {
  command?: string;
  args?: Record<string, unknown>;
  children?: Record<string, GbsEvent[]>;
}

interface GbsSceneFile {
  id: string;
  name: string;
  width: number;
  height: number;
  collisions: string;
}

interface GbsActorFile {
  id: string;
  name: string;
  x: number;
  y: number;
  direction?: string;
  spriteSheetId: string;
  script?: GbsEvent[];
  startScript?: GbsEvent[];
}

interface GbsTriggerFile {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  script?: GbsEvent[];
}

interface GbsSpriteFile {
  id: string;
  name: string;
  filename: string;
}

interface ExtractedWarp {
  targetSceneId: string;
  x: number;
  y: number;
  direction: Direction;
}

function asDirection(value: unknown, fallback: Direction = "down"): Direction {
  if (value === "up" || value === "down" || value === "left" || value === "right") {
    return value;
  }
  return fallback;
}

export function extractGbsTextPages(events: readonly GbsEvent[] | undefined): string[] {
  const pages: string[] = [];
  if (!events) return pages;

  const visit = (list: readonly GbsEvent[]) => {
    for (const ev of list) {
      if (ev.command === "EVENT_TEXT" && ev.args) {
        const text = ev.args.text;
        if (typeof text === "string" && text.trim()) {
          pages.push(text);
        } else if (Array.isArray(text)) {
          for (const item of text) {
            if (typeof item === "string" && item.trim()) {
              pages.push(item);
            }
          }
        }
      }
      if (ev.children && typeof ev.children === "object") {
        for (const branch of Object.values(ev.children)) {
          if (Array.isArray(branch)) visit(branch);
        }
      }
    }
  };

  visit(events);
  return pages;
}

export function extractGbsSwitchScene(
  events: readonly GbsEvent[] | undefined,
): ExtractedWarp | null {
  if (!events) return null;
  for (const ev of events) {
    if (ev.command === "EVENT_SWITCH_SCENE" && ev.args) {
      const targetSceneId = typeof ev.args.sceneId === "string" ? ev.args.sceneId : "";
      const xObj = ev.args.x as { value?: number } | undefined;
      const yObj = ev.args.y as { value?: number } | undefined;
      if (targetSceneId && typeof xObj?.value === "number" && typeof yObj?.value === "number") {
        return {
          targetSceneId,
          x: xObj.value,
          y: yObj.value,
          direction: asDirection(ev.args.direction, "down"),
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Mapping tables for the 5 live scenes & 6 used tilesets / 6 used sprites
// ---------------------------------------------------------------------------

const SCENE_TO_MAP_SPEC: readonly {
  sceneDir: string;
  mapId: string;
  tmxFile: string;
  displayName: string;
  note?: string;
}[] = [
  {
    sceneDir: "overworld",
    mapId: "overworld",
    tmxFile: "overworld.tmx",
    displayName: "Overworld",
  },
  {
    sceneDir: "about_me",
    mapId: "indoors-hobbies",
    tmxFile: "indoors-hobbies.tmx",
    displayName: "About Me & Hobbies",
  },
  {
    sceneDir: "education",
    mapId: "indoors-education",
    tmxFile: "indoors-education.tmx",
    displayName: "Education & Interests",
  },
  {
    sceneDir: "current_work_experience",
    mapId: "indoors-current-experience",
    tmxFile: "indoors-current-experience.tmx",
    displayName: "Current Work Experience",
    note: "Imported dialogue still describes Twipe (pre-DeltaBlue).",
  },
  {
    sceneDir: "previous_work_experience",
    mapId: "indoors-past-experience",
    tmxFile: "indoors-past-experience.tmx",
    displayName: "Previous Work Experience",
  },
];

const TSX_FILENAME_TO_ID: Record<string, { id: string; chromaKey: string | null }> = {
  "Overworld_Final.tsx": { id: "overworld-final", chromaKey: null },
  "Tiles_FinalLayout.tsx": { id: "tiles-final-layout", chromaKey: null },
  "Sml_Appartment_Final.tsx": { id: "sml-appartment-final", chromaKey: null },
  "SmlHouseFinal.tsx": { id: "sml-house-final", chromaKey: null },
  "GB Studio Indoors BitsAndBobs.tsx": { id: "gb-studio-indoors-bits", chromaKey: "#65ff00" },
  "house.tsx": { id: "house", chromaKey: null },
};

const SPRITE_PRESETS: Record<
  string,
  {
    id: string;
    name: string;
    chromaKey: string | null;
    directions: SpriteSheetDocument["directions"];
  }
> = {
  "player.png": {
    id: "player",
    name: "Resume Player",
    chromaKey: "#05ff00",
    directions: {
      down: { idle: 0, walk: [0, 1] },
      up: { idle: 2, walk: [2, 3] },
      right: { idle: 4, walk: [4, 5] },
      left: { idle: 4, walk: [4, 5], flipX: true },
    },
  },
  "male-npc.png": {
    id: "male-npc",
    name: "Jeroen NPC",
    chromaKey: "#05ff00",
    directions: {
      down: { idle: 0, walk: [0, 1] },
      up: { idle: 2, walk: [2, 3] },
      right: { idle: 4, walk: [4, 5] },
      left: { idle: 4, walk: [4, 5], flipX: true },
    },
  },
  "signpost.png": {
    id: "signpost",
    name: "Signpost",
    chromaKey: "#65ff00",
    directions: {
      down: { idle: 0, walk: [0] },
      up: { idle: 0, walk: [0] },
      left: { idle: 0, walk: [0] },
      right: { idle: 0, walk: [0] },
    },
  },
  "cat.png": {
    id: "cat",
    name: "Luna (Cat)",
    chromaKey: "#65ff00",
    directions: {
      down: { idle: 0, walk: [0] },
      up: { idle: 0, walk: [0] },
      left: { idle: 0, walk: [0] },
      right: { idle: 0, walk: [0] },
    },
  },
  "npc001.png": {
    id: "npc001",
    name: "Road Worker NPC",
    chromaKey: "#65ff00",
    directions: {
      down: { idle: 0, walk: [0] },
      up: { idle: 1, walk: [1] },
      right: { idle: 2, walk: [2] },
      left: { idle: 2, walk: [2], flipX: true },
    },
  },
  "npc003.png": {
    id: "npc003",
    name: "Town NPC",
    chromaKey: "#65ff00",
    directions: {
      down: { idle: 0, walk: [0, 1] },
      up: { idle: 2, walk: [2, 3] },
      right: { idle: 4, walk: [4, 5] },
      left: { idle: 4, walk: [4, 5], flipX: true },
    },
  },
};

function spawnNameForWarp(
  fromMapId: string,
  toMapId: string,
  warpX: number,
  warpY: number,
): string {
  if (toMapId === "overworld") {
    if (fromMapId === "indoors-hobbies") return "from-hobbies";
    if (fromMapId === "indoors-education") return "from-education";
    if (fromMapId === "indoors-past-experience") return "from-past-experience";
    if (fromMapId === "indoors-current-experience") {
      return warpX <= 12 ? "from-current-left" : "from-current-right";
    }
    return `from-${fromMapId}-${warpX}-${warpY}`;
  }
  if (toMapId === "indoors-current-experience") {
    return warpX <= 8 ? "entry-left" : "entry-right";
  }
  return "entry";
}

function propsList(
  entries: Record<string, string | number | boolean | undefined>,
): TiledProperty[] {
  const out: TiledProperty[] = [];
  for (const [name, value] of Object.entries(entries)) {
    if (value === undefined || value === "") continue;
    out.push({
      name,
      type:
        typeof value === "boolean"
          ? "bool"
          : typeof value === "number"
            ? Number.isInteger(value)
              ? "int"
              : "float"
            : "string",
      value,
    });
  }
  return out;
}

/**
 * Converts a GB Studio 8×8 bottom-left tile coordinate `(gx, gy)` for a 16×16
 * sprite/spawn into native pixel top-left coordinates `(gx * 8, (gy - 1) * 8)`.
 */
export function gbsActorTileToTopLeftPx(gx: number, gy: number): { x: number; y: number } {
  return {
    x: gx * 8,
    y: Math.max(0, (gy - 1) * 8),
  };
}

export interface ImportSummary {
  maps: string[];
  tilesets: string[];
  sprites: string[];
  images: string[];
  migratedStarterCourtyard: boolean;
}

export async function runResumeGameImport(options: {
  sourceDir: string;
  targetRootDir: string;
}): Promise<ImportSummary> {
  const { sourceDir, targetRootDir } = options;
  const mapsDir = path.join(targetRootDir, "content/maps");
  const tilesetsDir = path.join(targetRootDir, "content/tilesets");
  const spritesDir = path.join(targetRootDir, "content/sprites");
  const imagesDir = path.join(targetRootDir, "content/game/images");

  await Promise.all([
    mkdir(mapsDir, { recursive: true }),
    mkdir(tilesetsDir, { recursive: true }),
    mkdir(spritesDir, { recursive: true }),
    mkdir(imagesDir, { recursive: true }),
  ]);

  const importedMaps: string[] = [];
  const importedTilesets: string[] = [];
  const importedSprites: string[] = [];
  const importedImages: string[] = [];

  // 1. Ensure starter-terrain.tsj & starter-player.json exist (referencing public/game/*)
  const starterTerrainPng = path.join(targetRootDir, "public/game/tiles/starter-terrain.png");
  const starterPlayerPng = path.join(targetRootDir, "public/game/sprites/starter-player.png");
  try {
    const terrainDims = readPngDimensions(await readFile(starterTerrainPng));
    const starterTileset: TiledTilesetJson = setTilesetSolidIds(
      validateTilesetJson({
        name: "Starter Terrain",
        image: "../../public/game/tiles/starter-terrain.png",
        imagewidth: terrainDims.width,
        imageheight: terrainDims.height,
        tilewidth: 16,
        tileheight: 16,
        columns: 4,
        tilecount: 8,
        margin: 1,
        spacing: 2,
      }),
      [2, 3, 4], // local ids: 2=Water (gid 3), 3=Stone wall (gid 4), 4=Tree (gid 5)
    );
    await writeFile(
      path.join(tilesetsDir, "starter-terrain.tsj"),
      `${JSON.stringify(starterTileset, null, 2)}\n`,
      "utf-8",
    );
    importedTilesets.push("starter-terrain");

    const playerDims = readPngDimensions(await readFile(starterPlayerPng));
    const starterSprite: SpriteSheetDocument = validateSpriteSheetDocument({
      version: 1,
      id: "starter-player",
      name: "Starter Player",
      image: "../../public/game/sprites/starter-player.png",
      imageWidth: playerDims.width,
      imageHeight: playerDims.height,
      frameWidth: 16,
      frameHeight: 16,
      columns: 4,
      margin: 0,
      spacing: 0,
      chromaKey: null,
      directions: {
        down: { idle: 0, walk: [4, 8] },
        up: { idle: 1, walk: [5, 9] },
        left: { idle: 2, walk: [6, 10] },
        right: { idle: 3, walk: [7, 11] },
      },
    });
    await writeFile(
      path.join(spritesDir, "starter-player.json"),
      `${JSON.stringify(starterSprite, null, 2)}\n`,
      "utf-8",
    );
    importedSprites.push("starter-player");
  } catch {
    // Public starter PNGs may not exist in isolated unit-test temp roots.
  }

  // 2. Migrate legacy v1 content/maps/starter-courtyard.json -> .tmj if present
  let migratedStarterCourtyard = false;
  const legacyCourtyardPath = path.join(mapsDir, "starter-courtyard.json");
  try {
    const legacyRaw = await readFile(legacyCourtyardPath, "utf-8");
    const legacy = JSON.parse(legacyRaw) as {
      id: string;
      name: string;
      width: number;
      height: number;
      tileWidth: number;
      tileHeight: number;
      tilesetId: string;
      layers: { name: string; visible: boolean; opacity: number; data: number[] }[];
      collision: { data: number[] };
      objects: {
        id: number;
        type: string;
        name: string;
        x: number;
        y: number;
        width: number;
        height: number;
        facing?: string;
      }[];
    };
    const migrated: TiledMapJson = validateTiledMapJson({
      compressionlevel: -1,
      width: legacy.width,
      height: legacy.height,
      tilewidth: legacy.tileWidth,
      tileheight: legacy.tileHeight,
      infinite: false,
      orientation: "orthogonal",
      renderorder: "right-down",
      tiledversion: "1.11.0",
      type: "map",
      version: "1.10",
      nextlayerid: legacy.layers.length + 3,
      nextobjectid: legacy.objects.reduce((m, o) => Math.max(m, o.id), 0) + 1,
      tilesets: [
        { firstgid: 1, source: tilesetSourceForId(legacy.tilesetId || "starter-terrain") },
      ],
      layers: [
        ...legacy.layers.map((layer, index) => ({
          id: index + 1,
          name: layer.name,
          type: "tilelayer" as const,
          width: legacy.width,
          height: legacy.height,
          x: 0,
          y: 0,
          visible: layer.visible,
          opacity: layer.opacity,
          data: layer.data,
        })),
        {
          id: legacy.layers.length + 1,
          name: "collision",
          type: "tilelayer" as const,
          width: legacy.width,
          height: legacy.height,
          x: 0,
          y: 0,
          visible: false,
          opacity: 1,
          data: legacy.collision.data,
        },
        {
          id: legacy.layers.length + 2,
          name: "objects",
          type: "objectgroup" as const,
          x: 0,
          y: 0,
          visible: true,
          opacity: 1,
          objects: legacy.objects.map((o) => ({
            id: o.id,
            name: o.name,
            type: o.type,
            x: o.x,
            y: o.y,
            width: o.width,
            height: o.height,
            visible: true,
            ...(o.facing ? { properties: propsList({ facing: o.facing }) } : {}),
          })),
        },
      ],
      properties: propsList({
        name: legacy.name,
        playerSpriteId: "starter-player",
      }),
    });
    await writeFile(
      path.join(mapsDir, "starter-courtyard.tmj"),
      `${JSON.stringify(migrated, null, 2)}\n`,
      "utf-8",
    );
    await unlink(legacyCourtyardPath);
    migratedStarterCourtyard = true;
    importedMaps.push("starter-courtyard");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  // 3. Import the 6 used .tsx tilesets + processed PNGs into content/tilesets & content/game/images
  for (const [tsxFile, meta] of Object.entries(TSX_FILENAME_TO_ID)) {
    const tsxPath = path.join(sourceDir, tsxFile);
    const parsedTsx = parseTsxXml(await readFile(tsxPath, "utf-8"));
    const srcImgPath = path.join(sourceDir, parsedTsx.imageSource);
    const srcBuf = await readFile(srcImgPath);
    const chroma = meta.chromaKey ?? parsedTsx.transparentColor;
    const processed = preprocessPngChromaKey(srcBuf, chroma);

    const outImgFile = `${meta.id}.png`;
    await writeFile(path.join(imagesDir, outImgFile), processed.buffer);
    importedImages.push(outImgFile);

    const tsj: TiledTilesetJson = validateTilesetJson({
      name: parsedTsx.name || meta.id,
      image: `../game/images/${outImgFile}`,
      imagewidth: processed.width,
      imageheight: processed.height,
      tilewidth: parsedTsx.tilewidth,
      tileheight: parsedTsx.tileheight,
      columns: parsedTsx.columns,
      tilecount: parsedTsx.tilecount,
      margin: parsedTsx.margin,
      spacing: parsedTsx.spacing,
      ...(chroma ? { properties: propsList({ chromaKey: chroma }) } : {}),
    });
    await writeFile(
      path.join(tilesetsDir, `${meta.id}.tsj`),
      `${JSON.stringify(tsj, null, 2)}\n`,
      "utf-8",
    );
    importedTilesets.push(meta.id);
  }

  // 4. Read GB Studio sprites, settings, and live scenes
  const projectDir = path.join(sourceDir, "project");
  const settings = JSON.parse(
    await readFile(path.join(projectDir, "settings.gbsres"), "utf-8"),
  ) as {
    startSceneId: string;
    startX: number;
    startY: number;
    startDirection?: string;
  };

  const gbsSpriteIdToFilename = new Map<string, string>();
  const gbsSpriteFiles = await readdir(path.join(projectDir, "sprites"));
  for (const file of gbsSpriteFiles) {
    if (!file.endsWith(".gbsres")) continue;
    const sp = JSON.parse(
      await readFile(path.join(projectDir, "sprites", file), "utf-8"),
    ) as GbsSpriteFile;
    gbsSpriteIdToFilename.set(sp.id, sp.filename);
  }

  // Load all 5 live scenes first so scene IDs resolve across warps
  interface LoadedSceneInfo {
    spec: (typeof SCENE_TO_MAP_SPEC)[number];
    scene: GbsSceneFile;
    actors: GbsActorFile[];
    triggers: GbsTriggerFile[];
  }

  const loadedScenes: LoadedSceneInfo[] = [];
  const sceneIdToMapId = new Map<string, string>();
  const usedSpriteFilenames = new Set<string>(["player.png"]);

  for (const spec of SCENE_TO_MAP_SPEC) {
    const sceneDirPath = path.join(projectDir, "scenes", spec.sceneDir);
    const scene = JSON.parse(
      await readFile(path.join(sceneDirPath, "scene.gbsres"), "utf-8"),
    ) as GbsSceneFile;
    sceneIdToMapId.set(scene.id, spec.mapId);

    const actors: GbsActorFile[] = [];
    try {
      const actorFiles = (await readdir(path.join(sceneDirPath, "actors"))).sort();
      for (const af of actorFiles) {
        if (!af.endsWith(".gbsres")) continue;
        const actor = JSON.parse(
          await readFile(path.join(sceneDirPath, "actors", af), "utf-8"),
        ) as GbsActorFile;
        actors.push(actor);
        const spriteFn = gbsSpriteIdToFilename.get(actor.spriteSheetId);
        if (spriteFn) usedSpriteFilenames.add(spriteFn);
      }
    } catch {
      // Scene may have no actors directory
    }

    const triggers: GbsTriggerFile[] = [];
    try {
      const triggerFiles = (await readdir(path.join(sceneDirPath, "triggers"))).sort();
      for (const tf of triggerFiles) {
        if (!tf.endsWith(".gbsres")) continue;
        const trigger = JSON.parse(
          await readFile(path.join(sceneDirPath, "triggers", tf), "utf-8"),
        ) as GbsTriggerFile;
        triggers.push(trigger);
      }
    } catch {
      // Scene may have no triggers directory
    }

    loadedScenes.push({ spec, scene, actors, triggers });
  }

  // 5. Import all used sprite PNGs (chroma-keyed) + metadata JSONs
  for (const spriteFilename of Array.from(usedSpriteFilenames).sort()) {
    const preset = SPRITE_PRESETS[spriteFilename];
    if (!preset) continue;
    const srcImg = path.join(sourceDir, "assets/sprites", spriteFilename);
    const processed = preprocessPngChromaKey(await readFile(srcImg), preset.chromaKey);
    const outImgFile = `${preset.id}.png`;
    await writeFile(path.join(imagesDir, outImgFile), processed.buffer);
    importedImages.push(outImgFile);

    const columns = Math.max(1, Math.floor(processed.width / 16));
    const spriteDoc = validateSpriteSheetDocument({
      version: 1,
      id: preset.id,
      name: preset.name,
      image: `../game/images/${outImgFile}`,
      imageWidth: processed.width,
      imageHeight: processed.height,
      frameWidth: 16,
      frameHeight: 16,
      columns,
      margin: 0,
      spacing: 0,
      chromaKey: preset.chromaKey,
      directions: preset.directions,
    });
    await writeFile(
      path.join(spritesDir, `${preset.id}.json`),
      `${JSON.stringify(spriteDoc, null, 2)}\n`,
      "utf-8",
    );
    importedSprites.push(preset.id);
  }

  // 6. Collect all named warp destination spawns per target map first
  const targetSpawnsByMap = new Map<
    string,
    Map<string, { x: number; y: number; facing: Direction }>
  >();

  const registerSpawn = (
    mapId: string,
    spawnName: string,
    gx: number,
    gy: number,
    facing: Direction,
  ) => {
    let mapSpawns = targetSpawnsByMap.get(mapId);
    if (!mapSpawns) {
      mapSpawns = new Map();
      targetSpawnsByMap.set(mapId, mapSpawns);
    }
    if (!mapSpawns.has(spawnName)) {
      const px = gbsActorTileToTopLeftPx(gx, gy);
      mapSpawns.set(spawnName, { x: px.x, y: px.y, facing });
    }
  };

  // Register Overworld primary start spawn from settings.gbsres
  const startMapId = sceneIdToMapId.get(settings.startSceneId) ?? "overworld";
  registerSpawn(
    startMapId,
    "default",
    settings.startX,
    settings.startY,
    asDirection(settings.startDirection, "left"),
  );

  // Pre-scan all triggers across scenes to collect every warp destination spawn
  for (const info of loadedScenes) {
    for (const trigger of info.triggers) {
      const warp = extractGbsSwitchScene(trigger.script);
      if (!warp) continue;
      const targetMapId = sceneIdToMapId.get(warp.targetSceneId);
      if (!targetMapId) continue;
      const targetSpawn = spawnNameForWarp(info.spec.mapId, targetMapId, warp.x, warp.y);
      registerSpawn(targetMapId, targetSpawn, warp.x, warp.y, warp.direction);
    }
  }

  // 7. Convert each of the 5 Tiled .tmx maps + GBS collision/actors/triggers into .tmj
  for (const info of loadedScenes) {
    const { spec, scene, actors, triggers } = info;
    const tmxXml = await readFile(path.join(sourceDir, spec.tmxFile), "utf-8");
    const parsedTmx = parseTmxXml(tmxXml);

    if (parsedTmx.width !== scene.width || parsedTmx.height !== scene.height) {
      throw new Error(
        `Dimension mismatch for ${spec.mapId}: tmx is ${parsedTmx.width}x${parsedTmx.height}, scene is ${scene.width}x${scene.height}.`,
      );
    }

    const decodedCollision = decodeGbsCollisionRle(scene.collisions, scene.width * scene.height);
    const solidGrid = gbsCollisionToSolidGrid(decodedCollision);

    let nextObjectId = 1;
    const objects: TiledObjectJson[] = [];

    // 7a. Add spawns (default + all named warp destinations)
    const mapSpawns = targetSpawnsByMap.get(spec.mapId);
    if (mapSpawns) {
      const entries = Array.from(mapSpawns.entries());
      // Ensure "default" or first entry is primary
      if (!mapSpawns.has("default") && entries.length > 0) {
        const [, first] = entries[0];
        objects.push({
          id: nextObjectId++,
          name: "default",
          type: "spawn",
          x: first.x,
          y: first.y,
          width: 16,
          height: 16,
          visible: true,
          properties: propsList({ facing: first.facing }),
        });
      }
      for (const [spawnName, sp] of entries) {
        objects.push({
          id: nextObjectId++,
          name: spawnName,
          type: "spawn",
          x: sp.x,
          y: sp.y,
          width: 16,
          height: 16,
          visible: true,
          properties: propsList({ facing: sp.facing }),
        });
      }
    }

    // 7b. Add NPCs & signs from GBS actors
    for (const actor of actors) {
      const spriteFn = gbsSpriteIdToFilename.get(actor.spriteSheetId) ?? "";
      const spriteId = SPRITE_PRESETS[spriteFn]?.id ?? "";
      const isSign = spriteId === "signpost";
      const pages = [
        ...extractGbsTextPages(actor.script),
        ...extractGbsTextPages(actor.startScript),
      ];
      const dialogue = joinDialoguePages(pages);
      const pos = gbsActorTileToTopLeftPx(actor.x, actor.y);
      const fallbackName =
        actor.name.trim() || (isSign ? `sign-${nextObjectId}` : `npc-${nextObjectId}`);

      objects.push({
        id: nextObjectId++,
        name: fallbackName,
        type: isSign ? "sign" : "npc",
        x: pos.x,
        y: pos.y,
        width: 16,
        height: 16,
        visible: true,
        properties: propsList({
          ...(spriteId ? { spriteId } : {}),
          facing: asDirection(actor.direction, "down"),
          ...(dialogue ? { dialogue } : {}),
        }),
      });
    }

    // 7c. Add Warps and interactive-zone triggers (e.g. About Me room props)
    for (const trigger of triggers) {
      const warp = extractGbsSwitchScene(trigger.script);
      if (warp) {
        const targetMap = sceneIdToMapId.get(warp.targetSceneId);
        if (!targetMap) continue;
        const targetSpawn = spawnNameForWarp(spec.mapId, targetMap, warp.x, warp.y);
        objects.push({
          id: nextObjectId++,
          name: trigger.name.trim() || `warp-to-${targetMap}`,
          type: "warp",
          x: trigger.x * 8,
          y: trigger.y * 8,
          width: trigger.width * 8,
          height: trigger.height * 8,
          visible: true,
          properties: propsList({
            targetMap,
            targetSpawn,
            facing: warp.direction,
            trigger: "step",
          }),
        });
        continue;
      }

      const pages = extractGbsTextPages(trigger.script);
      if (pages.length > 0) {
        objects.push({
          id: nextObjectId++,
          name: trigger.name.trim() || `note-${nextObjectId}`,
          type: "sign",
          x: trigger.x * 8,
          y: trigger.y * 8,
          width: trigger.width * 8,
          height: trigger.height * 8,
          visible: true,
          properties: propsList({
            dialogue: joinDialoguePages(pages),
          }),
        });
      }
    }

    const layers: TiledLayerJson[] = [
      ...parsedTmx.layers.map((layer, index) => ({
        id: index + 1,
        name: layer.name,
        type: "tilelayer" as const,
        width: parsedTmx.width,
        height: parsedTmx.height,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: layer.data,
      })),
      {
        id: parsedTmx.layers.length + 1,
        name: "collision",
        type: "tilelayer" as const,
        width: parsedTmx.width,
        height: parsedTmx.height,
        x: 0,
        y: 0,
        visible: false,
        opacity: 1,
        data: solidGrid,
      },
      {
        id: parsedTmx.layers.length + 2,
        name: "objects",
        type: "objectgroup" as const,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        objects,
      },
    ];

    const tilesetRefs = parsedTmx.tilesets.map((ref) => {
      const mapping = TSX_FILENAME_TO_ID[ref.source];
      if (!mapping) {
        throw new Error(`Unmapped tileset reference "${ref.source}" in ${spec.tmxFile}.`);
      }
      return {
        firstgid: ref.firstgid,
        source: tilesetSourceForId(mapping.id),
      };
    });

    const tmj: TiledMapJson = validateTiledMapJson({
      compressionlevel: -1,
      width: parsedTmx.width,
      height: parsedTmx.height,
      tilewidth: parsedTmx.tilewidth,
      tileheight: parsedTmx.tileheight,
      infinite: false,
      orientation: "orthogonal",
      renderorder: "right-down",
      tiledversion: "1.11.0",
      type: "map",
      version: "1.10",
      nextlayerid: layers.length + 1,
      nextobjectid: nextObjectId,
      tilesets: tilesetRefs,
      layers,
      properties: propsList({
        name: spec.displayName,
        playerSpriteId: "player",
        ...(spec.note ? { note: spec.note } : {}),
      }),
    });

    await writeFile(
      path.join(mapsDir, `${spec.mapId}.tmj`),
      `${JSON.stringify(tmj, null, 2)}\n`,
      "utf-8",
    );
    importedMaps.push(spec.mapId);
  }

  return {
    maps: importedMaps,
    tilesets: importedTilesets,
    sprites: importedSprites,
    images: importedImages,
    migratedStarterCourtyard,
  };
}
