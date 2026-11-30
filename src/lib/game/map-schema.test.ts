import { describe, expect, it } from "vite-plus/test";
import { getObjects, getTileLayer } from "../../engine";
import {
  MAP_SCHEMA_VERSION,
  clampPlayerPosition,
  createDefaultMap,
  fromEngineTileMap,
  getPrimarySpawn,
  resizeResumeMap,
  setPrimarySpawn,
  toEngineTileMap,
  validateResumeMap,
} from "./map-schema";
import { DEFAULT_TILESET_ID } from "./tilesets";

describe("map-schema", () => {
  it("creates a valid versioned default map with visual layers, collision stub, and spawn", () => {
    const map = createDefaultMap({ id: "overworld", name: "Overworld", width: 12, height: 8 });
    expect(map.version).toBe(MAP_SCHEMA_VERSION);
    expect(map.width).toBe(12);
    expect(map.height).toBe(8);
    expect(map.tilesetId).toBe(DEFAULT_TILESET_ID);
    expect(map.layers).toHaveLength(2);
    expect(map.layers[0].data).toHaveLength(96);
    expect(map.collision.data).toHaveLength(96);
    expect(map.collision.data.every((cell) => cell === 0)).toBe(true);

    const spawn = getPrimarySpawn(map);
    expect(spawn).toBeDefined();
    expect(spawn?.type).toBe("spawn");
    expect(spawn?.name).toBe("default");
    expect(validateResumeMap(map)).toEqual(map);
  });

  it("round-trips losslessly through toEngineTileMap and fromEngineTileMap", () => {
    const base = createDefaultMap({ id: "office", name: "DeltaBlue Office", width: 10, height: 8 });
    const withStubs = validateResumeMap({
      ...base,
      objects: [
        ...base.objects,
        {
          id: 2,
          type: "npc",
          name: "lead",
          x: 48,
          y: 32,
          width: 16,
          height: 16,
          dialogueId: "deltablue-lead",
          text: "Welcome to DeltaBlue.",
          facing: "left",
        },
        {
          id: 3,
          type: "sign",
          name: "welcome-sign",
          x: 80,
          y: 32,
          width: 16,
          height: 16,
          text: "Press A to read.",
        },
        {
          id: 4,
          type: "warp",
          name: "exit-door",
          x: 112,
          y: 96,
          width: 16,
          height: 16,
          targetMap: "overworld",
          targetSpawn: "from-office",
          facing: "down",
          trigger: "step",
        },
      ],
    });

    const engineMap = toEngineTileMap(withStubs);
    expect(engineMap.tilesets).toHaveLength(1);
    expect(engineMap.tilesets[0].image).toBe("/game/tiles/starter-terrain.png");

    const ground = getTileLayer(engineMap, "ground");
    expect(ground?.data).toBeInstanceOf(Uint32Array);
    expect(Array.from(ground?.data ?? [])).toEqual(withStubs.layers[0].data);

    expect(getObjects(engineMap, "spawn")).toHaveLength(1);
    expect(getObjects(engineMap, "npc")).toHaveLength(1);
    expect(getObjects(engineMap, "sign")).toHaveLength(1);
    expect(getObjects(engineMap, "warp")[0]?.properties).toEqual({
      targetMap: "overworld",
      targetSpawn: "from-office",
      trigger: "step",
      facing: "down",
    });

    const roundTripped = fromEngineTileMap(engineMap, {
      id: withStubs.id,
      name: withStubs.name,
      tilesetId: withStubs.tilesetId,
      collision: withStubs.collision.data,
    });
    expect(roundTripped).toEqual(withStubs);
  });

  it("rejects flipped/rotated GIDs, invalid warps, and wrong schema versions", () => {
    const valid = createDefaultMap({ id: "test-map", name: "Test", width: 6, height: 6 });

    expect(() => validateResumeMap({ ...valid, version: 2 })).toThrow(/version/i);

    const flippedData = valid.layers[0].data.slice();
    flippedData[0] = 0x80000001;
    expect(() =>
      validateResumeMap({
        ...valid,
        layers: [{ ...valid.layers[0], data: flippedData }],
      }),
    ).toThrow(/flip\/rotation/i);

    expect(() =>
      validateResumeMap({
        ...valid,
        objects: [
          ...valid.objects,
          {
            id: 9,
            type: "warp",
            name: "broken-warp",
            x: 16,
            y: 16,
            width: 16,
            height: 16,
            targetMap: "overworld",
            targetSpawn: "",
            trigger: "step",
          },
        ],
      }),
    ).toThrow(/targetSpawn/i);
  });

  it("resizes maps while preserving top-left tiles and clamping spawn within bounds", () => {
    let map = createDefaultMap({ id: "resize-test", name: "Resize", width: 8, height: 8 });
    map.layers[0].data[0] = 4;
    map = setPrimarySpawn(map, 7, 7);
    expect(getPrimarySpawn(map)).toMatchObject({ x: 112, y: 112 });

    const shrunk = resizeResumeMap(map, 5, 4);
    expect(shrunk.width).toBe(5);
    expect(shrunk.height).toBe(4);
    expect(shrunk.layers[0].data).toHaveLength(20);
    expect(shrunk.collision.data).toHaveLength(20);
    expect(shrunk.layers[0].data[0]).toBe(4);
    expect(getPrimarySpawn(shrunk)).toMatchObject({ x: 64, y: 48 });

    const grown = resizeResumeMap(shrunk, 10, 6);
    expect(grown.layers[0].data).toHaveLength(60);
    expect(grown.layers[0].data[0]).toBe(4);
    expect(grown.layers[0].data[59]).toBe(1);
    expect(grown.layers[1].data[59]).toBe(0);
  });

  it("clamps player movement cleanly to map pixel bounds", () => {
    const map = { width: 10, height: 8, tileWidth: 16, tileHeight: 16 };
    const sprite = { width: 16, height: 16 };
    expect(clampPlayerPosition({ x: -12, y: -4 }, map, sprite)).toEqual({ x: 0, y: 0 });
    expect(clampPlayerPosition({ x: 500, y: 500 }, map, sprite)).toEqual({ x: 144, y: 112 });
    expect(clampPlayerPosition({ x: 32, y: 48 }, map, sprite)).toEqual({ x: 32, y: 48 });
  });
});
