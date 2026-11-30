import { describe, expect, it } from "vite-plus/test";
import type { MapObject } from "../../engine";
import {
  WARP_FADE_IN_MS,
  WARP_FADE_OUT_MS,
  collectSceneImageUrls,
  evaluateStepWarps,
  getWarpFadeTimings,
  initialSuppressedWarpIds,
} from "./play-transition";
import {
  createDefaultTiledMap,
  playerHitboxForTileSize,
  type LoadedMapBundle,
  type SpriteRecord,
} from "./tiled-schema";

function makeWarp(overrides: Partial<MapObject> & { id: number }): MapObject {
  return {
    id: overrides.id,
    name: overrides.name ?? `warp-${overrides.id}`,
    type: "warp",
    x: overrides.x ?? 72,
    y: overrides.y ?? 128,
    width: overrides.width ?? 16,
    height: overrides.height ?? 8,
    properties: overrides.properties ?? {
      targetMap: "overworld",
      targetSpawn: "from-hobbies",
      facing: "down",
      trigger: "step",
    },
  };
}

describe("play-transition helpers", () => {
  describe("getWarpFadeTimings", () => {
    it("returns Game Boy-style blackout fade timings under standard motion", () => {
      const timings = getWarpFadeTimings(false);
      expect(timings).toEqual({
        fadeOutMs: WARP_FADE_OUT_MS,
        fadeInMs: WARP_FADE_IN_MS,
      });
      expect(timings.fadeOutMs).toBeGreaterThanOrEqual(150);
      expect(timings.fadeOutMs).toBeLessThanOrEqual(250);
      expect(timings.fadeInMs).toBeGreaterThanOrEqual(150);
      expect(timings.fadeInMs).toBeLessThanOrEqual(250);
    });

    it("returns 0ms instant cuts when prefers-reduced-motion is active", () => {
      expect(getWarpFadeTimings(true)).toEqual({ fadeOutMs: 0, fadeInMs: 0 });
    });
  });

  describe("step-off warp suppression", () => {
    const hitbox = playerHitboxForTileSize(8, 8);
    // For 8x8 tiles: feet hitbox is offsetX=2, offsetY=9, width=12, height=6.
    // A player at (72, 120) has feet y=[129..135], overlapping warp at y=[128..136].
    const doorWarp = makeWarp({ id: 42, x: 72, y: 128, width: 16, height: 8 });

    it("suppresses warps overlapped on spawn until the player steps completely off", () => {
      const spawnPos = { x: 72, y: 120 };
      const initial = initialSuppressedWarpIds(spawnPos, hitbox, [doorWarp]);
      expect(initial.has(42)).toBe(true);

      // Standing or nudging inside the arrival warp must NOT bounce back.
      const stillOnWarp = evaluateStepWarps({ x: 73, y: 120 }, hitbox, [doorWarp], initial);
      expect(stillOnWarp.triggered).toBeNull();
      expect(stillOnWarp.nextSuppressed.has(42)).toBe(true);

      // Stepping completely off the warp clears suppression.
      const steppedOff = evaluateStepWarps(
        { x: 72, y: 104 },
        hitbox,
        [doorWarp],
        stillOnWarp.nextSuppressed,
      );
      expect(steppedOff.triggered).toBeNull();
      expect(steppedOff.nextSuppressed.size).toBe(0);

      // Stepping back onto the warp now triggers normally.
      const reEntered = evaluateStepWarps(
        { x: 72, y: 120 },
        hitbox,
        [doorWarp],
        steppedOff.nextSuppressed,
      );
      expect(reEntered.triggered).toEqual({
        warpId: 42,
        targetMap: "overworld",
        targetSpawn: "from-hobbies",
        facing: "down",
      });
    });

    it("does not suppress warps the player does not overlap at spawn", () => {
      const clearSpawn = { x: 72, y: 104 };
      const initial = initialSuppressedWarpIds(clearSpawn, hitbox, [doorWarp]);
      expect(initial.size).toBe(0);

      const steppedOnto = evaluateStepWarps({ x: 72, y: 120 }, hitbox, [doorWarp], initial);
      expect(steppedOnto.triggered?.warpId).toBe(42);
    });

    it("still triggers a different warp even while arrival warp is suppressed", () => {
      const otherWarp = makeWarp({
        id: 99,
        x: 88,
        y: 128,
        width: 16,
        height: 8,
        properties: { targetMap: "indoors-work", targetSpawn: "entry", facing: "up" },
      });
      const suppressed = new Set<number>([42]);

      const hitOther = evaluateStepWarps(
        { x: 88, y: 120 },
        hitbox,
        [doorWarp, otherWarp],
        suppressed,
      );
      expect(hitOther.triggered).toEqual({
        warpId: 99,
        targetMap: "indoors-work",
        targetSpawn: "entry",
        facing: "up",
      });
    });

    it("ignores non-step warps and warps without a targetMap", () => {
      const interactWarp = makeWarp({
        id: 5,
        properties: { targetMap: "indoors-work", trigger: "interact" },
      });
      const emptyWarp = makeWarp({
        id: 6,
        properties: { targetMap: "", trigger: "step" },
      });

      expect(initialSuppressedWarpIds({ x: 72, y: 120 }, hitbox, [interactWarp]).size).toBe(0);
      expect(
        evaluateStepWarps({ x: 72, y: 120 }, hitbox, [interactWarp, emptyWarp], new Set())
          .triggered,
      ).toBeNull();
    });
  });

  describe("collectSceneImageUrls", () => {
    it("deduplicates tileset, player sprite, and NPC sprite image URLs", () => {
      const map = createDefaultTiledMap({
        id: "test-room",
        name: "Test Room",
        tilesetId: "room",
        playerSpriteId: "player",
      });
      const objLayer = map.layers.find((l) => l.type === "objectgroup");
      if (objLayer && objLayer.type === "objectgroup") {
        objLayer.objects.push(
          {
            id: 20,
            name: "Jeroen NPC",
            type: "npc",
            x: 16,
            y: 16,
            width: 16,
            height: 16,
            properties: [{ name: "spriteId", type: "string", value: "npc-a" }],
          },
          {
            id: 21,
            name: "Duplicate NPC",
            type: "npc",
            x: 32,
            y: 16,
            width: 16,
            height: 16,
            properties: [{ name: "spriteId", type: "string", value: "npc-a" }],
          },
        );
      }

      const bundle: LoadedMapBundle = {
        id: "test-room",
        filePath: "content/maps/test-room.tmj",
        map,
        tilesets: {
          "../tilesets/room.tsj": {
            id: "room",
            filePath: "content/tilesets/room.tsj",
            solidTileIds: [],
            tileset: {
              type: "tileset",
              name: "room",
              tilewidth: 8,
              tileheight: 8,
              tilecount: 4,
              columns: 2,
              image: "room.png",
              imagewidth: 16,
              imageheight: 16,
              margin: 0,
              spacing: 0,
            },
            imageUrl: "/game/tilesets/room.png",
          },
        },
        bakedFresh: true,
        baked: {
          version: 1,
          mapId: "test-room",
          sourceHash: "abc123",
          sources: {},
          chunkMaxPx: 2048,
          mapWidthPx: 128,
          mapHeightPx: 128,
          bakedAt: "2026-11-30T00:00:00.000Z",
          layers: [
            {
              layerIndex: 0,
              name: "ground",
              slug: "ground",
              depthBand: "below",
              z: 10,
              opacity: 1,
              width: 128,
              height: 128,
              animation: null,
              chunks: [
                {
                  file: "ground.png",
                  src: "/__cms/assets/baked/test-room/ground.png?h=abc123",
                  x: 0,
                  y: 0,
                  width: 128,
                  height: 128,
                },
              ],
            },
          ],
        },
      };

      const sprites: Record<string, SpriteRecord> = {
        player: {
          id: "player",
          filePath: "content/sprites/player.json",
          imageUrl: "/game/sprites/player.png",
          sprite: {
            version: 1,
            id: "player",
            name: "Player",
            image: "player.png",
            imageWidth: 64,
            imageHeight: 32,
            frameWidth: 16,
            frameHeight: 16,
            columns: 4,
            margin: 0,
            spacing: 0,
            chromaKey: null,
            directions: {
              down: { idle: 0, walk: [1] },
              up: { idle: 2, walk: [3] },
              left: { idle: 4, walk: [5] },
              right: { idle: 4, walk: [5], flipX: true },
            },
          },
        },
        "npc-a": {
          id: "npc-a",
          filePath: "content/sprites/npc-a.json",
          imageUrl: "/game/sprites/npc.png",
          sprite: {
            version: 1,
            id: "npc-a",
            name: "NPC",
            image: "npc.png",
            imageWidth: 16,
            imageHeight: 16,
            frameWidth: 16,
            frameHeight: 16,
            columns: 1,
            margin: 0,
            spacing: 0,
            chromaKey: null,
            directions: {
              down: { idle: 0, walk: [0] },
              up: { idle: 0, walk: [0] },
              left: { idle: 0, walk: [0] },
              right: { idle: 0, walk: [0] },
            },
          },
        },
        unused: {
          id: "unused",
          filePath: "content/sprites/unused.json",
          imageUrl: "/game/sprites/unused.png",
          sprite: {
            version: 1,
            id: "unused",
            name: "Unused",
            image: "unused.png",
            imageWidth: 16,
            imageHeight: 16,
            frameWidth: 16,
            frameHeight: 16,
            columns: 1,
            margin: 0,
            spacing: 0,
            chromaKey: null,
            directions: {
              down: { idle: 0, walk: [0] },
              up: { idle: 0, walk: [0] },
              left: { idle: 0, walk: [0] },
              right: { idle: 0, walk: [0] },
            },
          },
        },
      };

      expect(collectSceneImageUrls(bundle, sprites).sort()).toEqual([
        "/__cms/assets/baked/test-room/ground.png?h=abc123",
        "/game/sprites/npc.png",
        "/game/sprites/player.png",
        "/game/tilesets/room.png",
      ]);
    });
  });
});
