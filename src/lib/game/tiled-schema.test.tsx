import path from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import {
  Camera,
  TILED_FLIP_DIAGONAL,
  TILED_FLIP_HORIZONTAL,
  TILED_FLIP_VERTICAL,
  TileLayer,
  Viewport,
  getObjects,
  getTileLayer,
  parseTiledMap,
  tileFlipTransform,
} from "../../engine";
import { listMaps, readMap } from "../cms/storage";
import { decodeGbsCollisionRle, gbsCollisionToSolidGrid } from "./gbs-rle";
import {
  extractGbsSwitchScene,
  extractGbsTextPages,
  gbsActorTileToTopLeftPx,
  parseTmxXml,
  parseTsxXml,
} from "./import-resume-game";
import { decodePng, encodePng, preprocessPngChromaKey } from "./png-chroma";
import {
  bundleToEngineTileMap,
  createDefaultTiledMap,
  getBoolProp,
  getStringProp,
  hitboxCollides,
  isTileSolid,
  joinDialoguePages,
  moveWithCollision,
  playerHitboxForTileSize,
  resolveGameImageUrl,
  setTilesetSolidIds,
  solidObjectHitbox,
  splitDialoguePages,
  validateTilesetJson,
} from "./tiled-schema";

describe("Tiled JSON + external .tsj + flip flags", () => {
  const tsj8 = validateTilesetJson({
    name: "Test8",
    image: "../game/images/test8.png",
    imagewidth: 32,
    imageheight: 16,
    tilewidth: 8,
    tileheight: 8,
    columns: 4,
    tilecount: 8,
    margin: 0,
    spacing: 0,
  });
  const tsj8WithSolid = setTilesetSolidIds(tsj8, [1]);

  it("loads external .tsj tilesets, 8x8 tile size, per-tile solid props, and renders CSS flip transforms", () => {
    const tmj = {
      width: 4,
      height: 2,
      tilewidth: 8,
      tileheight: 8,
      infinite: false,
      orientation: "orthogonal",
      tilesets: [{ firstgid: 1, source: "../tilesets/test8.tsj" }],
      layers: [
        {
          type: "tilelayer",
          name: "floor",
          data: [
            1,
            2,
            (3 | TILED_FLIP_HORIZONTAL) >>> 0,
            (4 | TILED_FLIP_VERTICAL | TILED_FLIP_DIAGONAL) >>> 0,
            0,
            0,
            0,
            0,
          ],
          visible: true,
          opacity: 1,
        },
      ],
    };

    const map = parseTiledMap(tmj, {
      resolveTileset: (source) => {
        expect(source).toBe("../tilesets/test8.tsj");
        return tsj8WithSolid;
      },
      resolveImage: resolveGameImageUrl,
    });

    expect(map.tileWidth).toBe(8);
    expect(map.tileHeight).toBe(8);
    expect(map.tilesets[0].image).toBe("/__cms/assets/images/test8.png");
    expect(map.tilesets[0].tileProperties?.[1]).toEqual({ solid: true });

    const floor = getTileLayer(map, "floor");
    expect(Array.from(floor.data.slice(0, 4))).toEqual([1, 2, 3, 4]);
    expect(floor.flags?.[2]).toBe(4); // H
    expect(floor.flags?.[3]).toBe(3); // V | D

    // Per-tile solid property at tile (1, 0) (local id 1 -> gid 2)
    expect(isTileSolid(map, 0, 0)).toBe(false);
    expect(isTileSolid(map, 1, 0)).toBe(true);

    // SSR renders flip CSS transform on flipped tiles
    const html = renderToString(
      <Viewport width={32} height={16}>
        <Camera follow={() => ({ x: 16, y: 8 })} bounds={{ width: 32, height: 16 }}>
          <TileLayer map={map} layer={floor} z={0} />
        </Camera>
      </Viewport>,
    );
    expect(html).toContain("transform:scale(-1, 1)");
    expect(html).toContain("transform:matrix(0, -1, 1, 0, 0, 0)");
  });

  it("maps all 8 flip/rotation combinations to CSS transforms", () => {
    expect(tileFlipTransform(0)).toBeUndefined();
    expect(tileFlipTransform(1)).toBe("matrix(0, 1, 1, 0, 0, 0)");
    expect(tileFlipTransform(2)).toBe("scale(1, -1)");
    expect(tileFlipTransform(4)).toBe("scale(-1, 1)");
    expect(tileFlipTransform(6)).toBe("scale(-1, -1)");
    expect(tileFlipTransform(5)).toBe("matrix(0, 1, -1, 0, 0, 0)");
  });

  it("supports 16x16 maps and enforces collision sliding", () => {
    const tmj = createDefaultTiledMap({
      id: "sixteen",
      name: "Sixteen",
      width: 6,
      height: 4,
      tileSize: 16,
      tilesetId: "starter-terrain",
    });
    // Mark tile (2, 1) solid in collision layer
    const collisionLayer = tmj.layers.find((l) => l.type === "tilelayer" && l.name === "collision");
    if (collisionLayer && collisionLayer.type === "tilelayer") {
      collisionLayer.data[1 * 6 + 2] = 1;
    }

    const map = parseTiledMap(tmj, {
      resolveTileset: () =>
        validateTilesetJson({
          name: "Starter",
          image: "../../public/game/tiles/starter-terrain.png",
          imagewidth: 72,
          imageheight: 36,
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 8,
          margin: 1,
          spacing: 2,
        }),
      resolveImage: resolveGameImageUrl,
    });

    expect(map.tileWidth).toBe(16);
    expect(map.tilesets[0].image).toBe("/game/tiles/starter-terrain.png");
    expect(isTileSolid(map, 2, 1)).toBe(true);
    expect(isTileSolid(map, 1, 1)).toBe(false);

    const hitbox = playerHitboxForTileSize(16, 16);
    // Moving right from (16, 16) into solid tile at x=32 is blocked; Y movement still slides.
    const moved = moveWithCollision(
      map,
      { x: 16, y: 16 },
      12,
      4,
      { width: 16, height: 16 },
      hitbox,
    );
    expect(moved.x).toBe(16);
    expect(moved.y).toBe(20);
  });
});

describe("PNG chroma-key preprocessing", () => {
  it("replaces exact chroma-key pixels with transparent alpha while preserving other pixels", () => {
    // 2x1 PNG: pixel 0 is #65ff00 (key), pixel 1 is #12a594 (keep)
    const input = encodePng({
      width: 2,
      height: 1,
      rgba: new Uint8Array([0x65, 0xff, 0x00, 0xff, 0x12, 0xa5, 0x94, 0xff]),
    });

    const processed = preprocessPngChromaKey(input, "#65ff00");
    expect(processed.width).toBe(2);
    expect(processed.height).toBe(1);
    expect(processed.keyedPixels).toBe(1);

    const decoded = decodePng(processed.buffer);
    expect(Array.from(decoded.rgba)).toEqual([0, 0, 0, 0, 0x12, 0xa5, 0x94, 0xff]);
  });
});

describe("GB Studio RLE collision decoder & importer helpers", () => {
  it("decodes GB Studio 4.x hex-RLE collision strings to exact width*height", () => {
    // 4x3 = 12 tiles: 00 x3, 0f x2, 00 x1 (!), 0f x4, 00 x2
    const encoded = "003+0f2+00!0f4+002+";
    const decoded = decodeGbsCollisionRle(encoded, 12);
    expect(decoded).toEqual([0, 0, 0, 15, 15, 0, 15, 15, 15, 15, 0, 0]);
    expect(gbsCollisionToSolidGrid(decoded)).toEqual([0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0]);

    expect(() => decodeGbsCollisionRle(encoded, 10)).toThrow(/expected 10/);
  });

  it("parses .tmx CSV with flip flags, .tsx transparent color, and GBS dialogue/warp events", () => {
    const tsx = parseTsxXml(
      `<tileset name="Bits" tilewidth="8" tileheight="8" tilecount="4" columns="2"><image source="Bits.png" trans="65ff00" width="16" height="16"/></tileset>`,
    );
    expect(tsx.transparentColor).toBe("#65ff00");

    const tmx = parseTmxXml(
      `<map width="2" height="1" tilewidth="8" tileheight="8"><tileset firstgid="1" source="Bits.tsx"/><layer id="1" name="L1" width="2" height="1"><data encoding="csv">1,2147483650</data></layer></map>`,
    );
    expect(tmx.layers[0].data).toEqual([1, 2147483650]);

    const pages = extractGbsTextPages([
      { command: "EVENT_TEXT", args: { text: ["Page one", "Page two"] } },
      { command: "EVENT_TEXT", args: { text: "Page three" } },
    ]);
    expect(splitDialoguePages(joinDialoguePages(pages))).toEqual([
      "Page one",
      "Page two",
      "Page three",
    ]);

    const warp = extractGbsSwitchScene([
      {
        command: "EVENT_SWITCH_SCENE",
        args: { sceneId: "abc", x: { value: 9 }, y: { value: 14 }, direction: "up" },
      },
    ]);
    expect(warp).toEqual({ targetSceneId: "abc", x: 9, y: 14, direction: "up" });
    expect(gbsActorTileToTopLeftPx(7, 19)).toEqual({ x: 56, y: 144 });
  });
});

describe("Imported resume maps integrity", () => {
  const repoRoot = path.resolve(process.cwd());

  it("loads all imported resume .tmj maps cleanly and validates every warp target spawn", async () => {
    const summaries = await listMaps(repoRoot);
    const ids = summaries.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "overworld",
        "indoors-hobbies",
        "indoors-education",
        "indoors-current-experience",
        "indoors-past-experience",
      ]),
    );

    const bundles = new Map<string, ReturnType<typeof bundleToEngineTileMap>>();
    for (const id of ids) {
      const loaded = await readMap(repoRoot, id);
      expect(loaded).not.toBeNull();
      bundles.set(id, bundleToEngineTileMap(loaded!));
    }

    // Overworld spawn (56, 144) feet at tile (7, 19) is walkable; bottom fence at (7, 20) is solid
    const overworld = bundles.get("overworld")!;
    expect(isTileSolid(overworld, 7, 19)).toBe(false);
    expect(isTileSolid(overworld, 7, 20)).toBe(true);

    // Every warp across all maps references an existing targetMap + named targetSpawn
    for (const [, tileMap] of bundles) {
      for (const warp of getObjects(tileMap, "warp")) {
        const targetMapId = String(warp.properties.targetMap ?? "");
        const targetSpawnName = String(warp.properties.targetSpawn ?? "");
        const targetMap = bundles.get(targetMapId);
        expect(targetMap).toBeDefined();
        const spawns = getObjects(targetMap!, "spawn");
        expect(spawns.some((s) => s.name === targetSpawnName)).toBe(true);
      }
    }

    // All sign objects across all maps use sprite: none (baked background art, no doubled overlay)
    for (const [, tileMap] of bundles) {
      for (const sign of getObjects(tileMap, "sign")) {
        const sp = typeof sign.properties.spriteId === "string" ? sign.properties.spriteId : "";
        expect(sp).toBe("");
      }
    }

    // Current-experience counter NPC has facePlayerOnTalk enabled
    const currentExp = bundles.get("indoors-current-experience")!;
    const counterNpc = getObjects(currentExp, "npc").find((n) => n.name === "npc-4");
    expect(counterNpc?.properties.facePlayerOnTalk).toBe(true);

    // Education room sign-6 scripts Jeroen to face fixed down
    const education = bundles.get("indoors-education")!;
    const eduSign = getObjects(education, "sign").find((s) => s.name === "sign-6");
    expect(eduSign?.properties.onInteract).toBe("face jeroen down");

    // Solid object collision stops the player from walking through sprite-backed NPCs
    const solidNpcBox = solidObjectHitbox({ x: 96, y: 72, width: 16, height: 16 });
    const hobbies = bundles.get("indoors-hobbies")!;
    const feet = playerHitboxForTileSize(hobbies.tileWidth, hobbies.tileHeight);
    expect(hitboxCollides(hobbies, { x: 88, y: 72 }, feet, [solidNpcBox])).toBe(true);
    const blocked = moveWithCollision(
      hobbies,
      { x: 80, y: 72 },
      16,
      0,
      { width: 16, height: 16 },
      feet,
      [solidNpcBox],
    );
    expect(blocked.x).toBe(80);
    expect(
      getBoolProp([{ name: "facePlayerOnTalk", type: "bool", value: true }], "facePlayerOnTalk"),
    ).toBe(true);
    expect(getStringProp([{ name: "npcId", type: "string", value: "jeroen" }], "npcId")).toBe(
      "jeroen",
    );
  });
});
