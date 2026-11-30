import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { TILED_FLIP_DIAGONAL, TILED_FLIP_HORIZONTAL, TILED_FLIP_VERTICAL } from "../../engine";
import {
  SPRITE_LAYER_Z,
  computeBakedChunkRects,
  mapFlippedTilePixel,
  parseLayerAnimationProps,
  resolveMapLayerPlans,
} from "./baked-manifest";
import { decodePng, encodePng } from "./png-chroma";
import { bakeMapLayers, readFreshBakedManifest } from "./tilemap-baker";
import { createDefaultTiledMap, validateTilesetJson } from "./tiled-schema";

const tempDirs: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "jeroenptrs-baker-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("baked-manifest & layer planning", () => {
  it("resolves bake/dynamic flags, depth inference, explicit z, and animation props", () => {
    const map = createDefaultTiledMap({
      id: "demo",
      name: "Demo",
      width: 4,
      height: 4,
      tileSize: 8,
      tilesetId: "demo-ts",
    });

    // Replace layers with a full spectrum of cases
    const zeros16 = () => Array.from({ length: 16 }, () => 0);
    const ones16 = () => Array.from({ length: 16 }, () => 1);
    map.layers = [
      {
        id: 1,
        name: "ground",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: ones16(),
      },
      {
        id: 2,
        name: "water",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: zeros16(),
        properties: [
          { name: "dynamic", type: "bool", value: true },
          { name: "animated", type: "bool", value: true },
          { name: "frames", type: "int", value: 4 },
          { name: "clockMs", type: "int", value: 300 },
        ],
      },
      {
        id: 3,
        name: "roof",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 0.9,
        data: ones16(),
      },
      {
        id: 4,
        name: "collision",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: ones16(),
      },
      {
        id: 5,
        name: "objects",
        type: "objectgroup",
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        objects: [],
      },
      {
        id: 6,
        name: "post-objects-overlay",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: zeros16(),
        properties: [{ name: "bake", type: "bool", value: false }],
      },
      {
        id: 7,
        name: "explicit-z",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: zeros16(),
        properties: [{ name: "depth", type: "int", value: 250 }],
      },
    ];

    const plans = resolveMapLayerPlans(map);
    // collision is never included
    expect(plans.map((p) => p.name)).toEqual([
      "ground",
      "water",
      "roof",
      "post-objects-overlay",
      "explicit-z",
    ]);

    expect(plans[0]).toMatchObject({ bake: true, depthBand: "below" });
    expect(plans[0].z).toBeLessThan(SPRITE_LAYER_Z);

    expect(plans[1]).toMatchObject({
      bake: false,
      depthBand: "below",
      animation: { animated: true, frames: 4, clockMs: 300 },
    });

    // Named "roof" -> inferred above sprites
    expect(plans[2]).toMatchObject({ bake: true, depthBand: "above", opacity: 0.9 });
    expect(plans[2].z).toBeGreaterThan(SPRITE_LAYER_Z);

    // Appears after objectgroup -> inferred above sprites; bake:false keeps live DOM
    expect(plans[3]).toMatchObject({ bake: false, depthBand: "above" });
    expect(plans[3].z).toBeGreaterThan(SPRITE_LAYER_Z);

    // Explicit integer depth z=250
    expect(plans[4]).toMatchObject({ bake: true, depthBand: "above", z: 250 });
  });

  it("validates animation custom properties and rejects invalid ranges", () => {
    expect(parseLayerAnimationProps(undefined)).toBeNull();
    expect(
      parseLayerAnimationProps([
        { name: "frames", type: "int", value: 3 },
        { name: "clockMs", type: "int", value: 200 },
      ]),
    ).toEqual({ animated: true, frames: 3, clockMs: 200 });
    expect(() => parseLayerAnimationProps([{ name: "frames", type: "int", value: 0 }])).toThrow(
      /frames/i,
    );
    expect(() => parseLayerAnimationProps([{ name: "clockMs", type: "int", value: 5 }])).toThrow(
      /clockMs/i,
    );
  });

  it("maps all 8 Tiled flip/rotation flags identically to tileFlipTransform", () => {
    // Test corner pixel (1, 0) in a 4x4 tile across all 8 masks (H=4, V=2, D=1)
    expect(mapFlippedTilePixel(1, 0, 4, 4, 0)).toEqual({ dx: 1, dy: 0 }); // identity
    expect(mapFlippedTilePixel(1, 0, 4, 4, 1)).toEqual({ dx: 0, dy: 1 }); // D (transpose)
    expect(mapFlippedTilePixel(1, 0, 4, 4, 2)).toEqual({ dx: 1, dy: 3 }); // V
    expect(mapFlippedTilePixel(1, 0, 4, 4, 3)).toEqual({ dx: 0, dy: 2 }); // V|D (90° CCW)
    expect(mapFlippedTilePixel(1, 0, 4, 4, 4)).toEqual({ dx: 2, dy: 0 }); // H
    expect(mapFlippedTilePixel(1, 0, 4, 4, 5)).toEqual({ dx: 3, dy: 1 }); // H|D (90° CW)
    expect(mapFlippedTilePixel(1, 0, 4, 4, 6)).toEqual({ dx: 2, dy: 3 }); // H|V (180°)
    expect(mapFlippedTilePixel(1, 0, 4, 4, 7)).toEqual({ dx: 3, dy: 2 }); // H|V|D
  });

  it("chunks large dimensions and keeps small maps as a single image", () => {
    expect(computeBakedChunkRects(256, 192, 2048)).toEqual([
      { col: 0, row: 0, x: 0, y: 0, width: 256, height: 192 },
    ]);
    expect(computeBakedChunkRects(5000, 2500, 2048)).toEqual([
      { col: 0, row: 0, x: 0, y: 0, width: 2048, height: 2048 },
      { col: 1, row: 0, x: 2048, y: 0, width: 2048, height: 2048 },
      { col: 2, row: 0, x: 4096, y: 0, width: 904, height: 2048 },
      { col: 0, row: 1, x: 0, y: 2048, width: 2048, height: 452 },
      { col: 1, row: 1, x: 2048, y: 2048, width: 2048, height: 452 },
      { col: 2, row: 1, x: 4096, y: 2048, width: 904, height: 452 },
    ]);
  });
});

describe("tilemap-baker end-to-end", () => {
  it("bakes flipped tiles pixel-accurately, tracks freshness, supports chunking, and is idempotent", async () => {
    const root = await makeTempRoot();
    const { mkdir } = await import("node:fs/promises");
    await mkdir(path.join(root, "content/maps"), { recursive: true });
    await mkdir(path.join(root, "content/tilesets"), { recursive: true });
    await mkdir(path.join(root, "content/game/images"), { recursive: true });

    // Create an asymmetric 4x4 tileset (1 tile of 4x4):
    // pixel (0,0) = red (255,0,0,255), pixel (3,0) = green (0,255,0,255), rest transparent
    const rgba = new Uint8Array(4 * 4 * 4);
    rgba.set([255, 0, 0, 255], 0); // (0, 0)
    rgba.set([0, 255, 0, 255], 3 * 4); // (3, 0)
    await writeFile(
      path.join(root, "content/game/images/mini.png"),
      encodePng({ width: 4, height: 4, rgba }),
    );

    const ts = validateTilesetJson({
      name: "Mini",
      image: "../game/images/mini.png",
      imagewidth: 4,
      imageheight: 4,
      tilewidth: 4,
      tileheight: 4,
      columns: 1,
      tilecount: 1,
      margin: 0,
      spacing: 0,
    });
    await writeFile(
      path.join(root, "content/tilesets/mini.tsj"),
      `${JSON.stringify(ts, null, 2)}\n`,
    );

    // 4x4 map (16x16px): tile (0,0) normal, tile (1,0) horizontally flipped
    const map = createDefaultTiledMap({
      id: "mini-map",
      name: "Mini Map",
      width: 4,
      height: 4,
      tileSize: 4,
      tilesetId: "mini",
    });
    const groundData = Array.from({ length: 16 }, () => 0);
    groundData[0] = 1;
    groundData[1] = (1 | TILED_FLIP_HORIZONTAL) >>> 0;
    const dynamicData = Array.from({ length: 16 }, () => 0);
    dynamicData[0] = (1 | TILED_FLIP_VERTICAL | TILED_FLIP_DIAGONAL) >>> 0;
    map.layers = [
      {
        id: 1,
        name: "Ground",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: groundData,
      },
      {
        id: 2,
        name: "Live Dynamic",
        type: "tilelayer",
        width: 4,
        height: 4,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        data: dynamicData,
        properties: [{ name: "bake", type: "bool", value: false }],
      },
    ];
    await writeFile(
      path.join(root, "content/maps/mini-map.tmj"),
      `${JSON.stringify(map, null, 2)}\n`,
    );

    // 1. First bake
    const res1 = await bakeMapLayers(root, "mini-map");
    expect(res1.status).toBe("baked");
    expect(res1.manifest.layers).toHaveLength(1); // Live Dynamic skipped!
    expect(res1.manifest.layers[0].slug).toBe("ground");
    expect(res1.manifest.layers[0].chunks).toHaveLength(1);

    // Inspect baked PNG pixels:
    // Tile 0 (x=0..3): red at (0,0), green at (3,0)
    // Tile 1 (x=4..7, flipped H): red moves to (7,0), green moves to (4,0)
    const bakedPng = decodePng(
      await readFile(path.join(root, "content/game/baked/mini-map/ground.png")),
    );
    expect(bakedPng.width).toBe(16);
    expect(bakedPng.height).toBe(16);
    const px = (x: number, y: number) => {
      const i = (y * bakedPng.width + x) * 4;
      return [bakedPng.rgba[i], bakedPng.rgba[i + 1], bakedPng.rgba[i + 2], bakedPng.rgba[i + 3]];
    };
    expect(px(0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(3, 0)).toEqual([0, 255, 0, 255]);
    expect(px(4, 0)).toEqual([0, 255, 0, 255]);
    expect(px(7, 0)).toEqual([255, 0, 0, 255]);

    // 2. Idempotent second bake
    const res2 = await bakeMapLayers(root, "mini-map");
    expect(res2.status).toBe("up-to-date");
    expect(res2.writtenFiles).toBe(0);

    // 3. Freshness check passes now
    const freshCheck1 = await readFreshBakedManifest(root, "mini-map", map, {
      mini: {
        id: "mini",
        filePath: "content/tilesets/mini.tsj",
        tileset: ts,
        imageUrl: "",
        solidTileIds: [],
      },
    });
    expect(freshCheck1.fresh).toBe(true);

    // 4. Chunking test with maxChunkPx = 8 -> 4 chunks (2x2 grid)
    const chunked = await bakeMapLayers(root, "mini-map", { maxChunkPx: 8 });
    expect(chunked.status).toBe("baked");
    expect(chunked.manifest.layers[0].chunks.map((c) => c.file)).toEqual([
      "ground-c0-r0.png",
      "ground-c1-r0.png",
      "ground-c0-r1.png",
      "ground-c1-r1.png",
    ]);

    // 5. Mutating the source PNG invalidates freshness immediately
    rgba.set([0, 0, 255, 255], 0);
    await writeFile(
      path.join(root, "content/game/images/mini.png"),
      encodePng({ width: 4, height: 4, rgba }),
    );
    const staleCheck = await readFreshBakedManifest(root, "mini-map", map, {
      mini: {
        id: "mini",
        filePath: "content/tilesets/mini.tsj",
        tileset: ts,
        imageUrl: "",
        solidTileIds: [],
      },
    });
    expect(staleCheck.fresh).toBe(false);
    expect(staleCheck.reason).toMatch(/stale/i);
  });
});
