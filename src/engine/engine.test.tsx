import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { BakedLayer } from "./BakedLayer";
import { Camera } from "./Camera";
import { createInput } from "./input";
import { LOOP_ORDER, MAX_DT, createLoop } from "./loop";
import {
  clampCamera,
  findTileset,
  pickPixelRatio,
  snap,
  tileSourcePosition,
  visibleChunks,
} from "./math";
import { Sprite } from "./Sprite";
import { createStore } from "./store";
import { Layer, TileLayer } from "./TileLayer";
import { getObjects, getTileLayer, parseTiledMap } from "./tiled";
import type { Tileset } from "./types";
import { Viewport } from "./Viewport";

const GAME_BOY = { nativeWidth: 160, nativeHeight: 144 };

describe("pickPixelRatio", () => {
  it("gives a whole number of device pixels per native pixel", () => {
    for (const dpr of [1, 1.25, 1.5, 2, 2.625, 2.75, 3]) {
      for (const availableWidth of [320, 375, 412, 768, 1280]) {
        const { devicePixels, scale } = pickPixelRatio({
          ...GAME_BOY,
          availableWidth,
          devicePixelRatio: dpr,
        });
        expect(Number.isInteger(devicePixels)).toBe(true);
        expect(scale * dpr).toBeCloseTo(devicePixels, 9);
        expect(160 * scale).toBeLessThanOrEqual(availableWidth + 1e-6);
      }
    }
  });

  it("uses the full width when the width is an exact multiple", () => {
    expect(pickPixelRatio({ ...GAME_BOY, availableWidth: 480, devicePixelRatio: 1 })).toEqual({
      devicePixels: 3,
      scale: 3,
    });
  });

  it("respects the height and the maximum scale", () => {
    const byHeight = pickPixelRatio({
      ...GAME_BOY,
      availableWidth: 1600,
      availableHeight: 300,
      devicePixelRatio: 1,
    });
    expect(byHeight.devicePixels).toBe(2);
    const byMax = pickPixelRatio({
      ...GAME_BOY,
      availableWidth: 1600,
      maxScale: 4,
      devicePixelRatio: 2,
    });
    expect(byMax).toEqual({ devicePixels: 8, scale: 4 });
  });

  it("never goes below one device pixel", () => {
    const { devicePixels } = pickPixelRatio({
      ...GAME_BOY,
      availableWidth: 100,
      devicePixelRatio: 1,
    });
    expect(devicePixels).toBe(1);
  });
});

describe("snap", () => {
  it("rounds to the device pixel grid", () => {
    expect(snap(10.37, 1)).toBe(10);
    expect(snap(10.37, 4)).toBe(10.25);
    expect(snap(10.4, 5)).toBe(10.4);
  });
});

describe("clampCamera", () => {
  const view = { width: 160, height: 144 };
  const bounds = { width: 640, height: 480 };

  it("centers on the target", () => {
    expect(clampCamera({ x: 320, y: 240 }, view, bounds)).toEqual({ x: 240, y: 168 });
  });

  it("stops at the edges of the map", () => {
    expect(clampCamera({ x: 0, y: 0 }, view, bounds)).toEqual({ x: 0, y: 0 });
    expect(clampCamera({ x: 9999, y: 9999 }, view, bounds)).toEqual({ x: 480, y: 336 });
  });

  it("centers a map that is smaller than the view", () => {
    expect(clampCamera({ x: 5, y: 5 }, view, { width: 80, height: 144 })).toEqual({ x: -40, y: 0 });
  });
});

describe("visibleChunks", () => {
  const base = {
    view: { width: 160, height: 144 },
    chunkWidth: 256,
    chunkHeight: 256,
    chunkCols: 4,
    chunkRows: 4,
  };

  it("returns the chunks that the view touches", () => {
    expect(visibleChunks({ ...base, camera: { x: 0, y: 0 }, margin: 0 })).toEqual({
      c0: 0,
      c1: 0,
      r0: 0,
      r1: 0,
    });
    expect(visibleChunks({ ...base, camera: { x: 200, y: 300 }, margin: 0 })).toEqual({
      c0: 0,
      c1: 1,
      r0: 1,
      r1: 1,
    });
  });

  it("adds the margin and stays inside the map", () => {
    expect(visibleChunks({ ...base, camera: { x: 864, y: 0 }, margin: 1 })).toEqual({
      c0: 2,
      c1: 3,
      r0: 0,
      r1: 1,
    });
  });

  it("does not include a chunk that starts at the right edge of the view", () => {
    const range = visibleChunks({ ...base, camera: { x: 96, y: 0 }, margin: 0 });
    expect(range.c1).toBe(0);
  });
});

describe("tilesets", () => {
  const ground: Tileset = {
    firstGid: 1,
    image: "/ground.png",
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    tileCount: 64,
    margin: 0,
    spacing: 0,
  };
  const trees: Tileset = { ...ground, firstGid: 65, image: "/trees.png", margin: 1, spacing: 2 };

  it("finds the tileset that owns a tile id", () => {
    expect(findTileset([ground, trees], 1)).toBe(ground);
    expect(findTileset([ground, trees], 64)).toBe(ground);
    expect(findTileset([ground, trees], 65)).toBe(trees);
    expect(findTileset([ground, trees], 500)).toBeUndefined();
    expect(findTileset([ground, trees], 0)).toBeUndefined();
  });

  it("locates a tile in the image, with margin and spacing", () => {
    expect(tileSourcePosition(ground, 1)).toEqual({ x: 0, y: 0 });
    expect(tileSourcePosition(ground, 10)).toEqual({ x: 16, y: 16 });
    expect(tileSourcePosition(trees, 65 + 9)).toEqual({ x: 19, y: 19 });
  });
});

const FLIPPED_HORIZONTALLY = 0x80000000;

const TILED_JSON = {
  orientation: "orthogonal",
  infinite: false,
  width: 3,
  height: 2,
  tilewidth: 16,
  tileheight: 16,
  properties: [{ name: "music", type: "string", value: "town" }],
  tilesets: [
    {
      firstgid: 1,
      name: "ground",
      image: "../tiles/ground.png",
      tilewidth: 16,
      tileheight: 16,
      columns: 8,
      tilecount: 64,
    },
  ],
  layers: [
    { type: "tilelayer", name: "floor", data: [1, 2, 3, 4, 5, 6], opacity: 1, visible: true },
    {
      type: "group",
      name: "upper",
      layers: [
        {
          type: "tilelayer",
          name: "trees",
          data: [0, 0, 9 + FLIPPED_HORIZONTALLY, 0, 0, 0],
          opacity: 0.5,
          visible: true,
        },
      ],
    },
    {
      type: "objectgroup",
      name: "objects",
      objects: [
        { id: 1, name: "start", type: "spawn", x: 16, y: 16, width: 16, height: 16 },
        {
          id: 2,
          name: "cv",
          class: "sign",
          x: 32,
          y: 0,
          width: 16,
          height: 16,
          properties: [{ name: "text", type: "string", value: "Hello" }],
        },
      ],
    },
  ],
};

const resolveImage = (path: string) => `/assets/${path.split("/").pop() ?? path}`;

describe("parseTiledMap", () => {
  const map = parseTiledMap(TILED_JSON, { resolveImage });

  it("reads the size, the properties, and the tilesets", () => {
    expect(map).toMatchObject({ width: 3, height: 2, tileWidth: 16, tileHeight: 16 });
    expect(map.properties).toEqual({ music: "town" });
    expect(map.tilesets[0]).toMatchObject({ image: "/assets/ground.png", margin: 0, spacing: 0 });
  });

  it("flattens group layers and removes the flip flags", () => {
    expect(map.tileLayers.map((layer) => layer.name)).toEqual(["floor", "trees"]);
    expect(Array.from(getTileLayer(map, "trees").data)).toEqual([0, 0, 9, 0, 0, 0]);
    expect(getTileLayer(map, "trees").opacity).toBe(0.5);
  });

  it("reads objects with either the type field or the class field", () => {
    expect(getObjects(map, "spawn")).toHaveLength(1);
    expect(getObjects(map, "sign")[0]?.properties).toEqual({ text: "Hello" });
  });

  it("explains what to change in Tiled for an unsupported map", () => {
    expect(() => parseTiledMap({ ...TILED_JSON, infinite: true }, { resolveImage })).toThrow(
      /infinite/i,
    );
    expect(() =>
      parseTiledMap(
        { ...TILED_JSON, tilesets: [{ firstgid: 1, source: "ground.tsj" }] },
        { resolveImage },
      ),
    ).toThrow(/Embed Tileset/);
    expect(() =>
      parseTiledMap(
        { ...TILED_JSON, layers: [{ type: "tilelayer", name: "floor", data: "eJw=" }] },
        { resolveImage },
      ),
    ).toThrow(/CSV/);
    expect(() => getTileLayer(map, "missing")).toThrow(/floor, trees/);
  });
});

describe("createStore", () => {
  it("notifies only when the value changes", () => {
    const store = createStore(1);
    let calls = 0;
    const unsubscribe = store.subscribe(() => calls++);
    store.set(1);
    store.set(2);
    unsubscribe();
    store.set(3);
    expect(calls).toBe(1);
    expect(store.get()).toBe(3);
  });
});

describe("createInput", () => {
  it("lets the most recent direction win", () => {
    const input = createInput();
    input.press("left");
    input.press("up");
    expect(input.direction()).toBe("up");
    expect(input.vector()).toEqual({ x: 0, y: -1 });
    input.release("up");
    expect(input.direction()).toBe("left");
    input.release("left");
    expect(input.direction()).toBeNull();
    expect(input.vector()).toEqual({ x: 0, y: 0 });
  });

  it("reports a press one time until the player releases the button", () => {
    const input = createInput();
    input.press("a");
    input.press("a");
    expect(input.consume("a")).toBe(true);
    expect(input.consume("a")).toBe(false);
    expect(input.isDown("a")).toBe(true);
    input.release("a");
    input.press("a");
    expect(input.consume("a")).toBe(true);
  });

  it("handles press, release, and reset across all Game Boy shell actions", () => {
    const input = createInput();
    for (const action of ["up", "down", "left", "right", "a", "b", "start", "select"] as const) {
      input.press(action);
      expect(input.isDown(action)).toBe(true);
      expect(input.consume(action)).toBe(true);
      expect(input.consume(action)).toBe(false);
      input.release(action);
      expect(input.isDown(action)).toBe(false);
    }

    input.press("left");
    input.press("a");
    input.press("start");
    expect(input.direction()).toBe("left");
    expect(input.isDown("a")).toBe(true);
    expect(input.isDown("start")).toBe(true);
    input.reset();
    expect(input.direction()).toBeNull();
    expect(input.vector()).toEqual({ x: 0, y: 0 });
    expect(input.isDown("a")).toBe(false);
    expect(input.isDown("start")).toBe(false);
  });
});

describe("server render", () => {
  it("renders the visible chunks, the tiles, and the sprite", () => {
    const map = parseTiledMap(TILED_JSON, { resolveImage });
    const html = renderToString(
      <Viewport width={160} height={144}>
        <Camera follow={() => ({ x: 24, y: 16 })} bounds={{ width: 48, height: 32 }}>
          <TileLayer map={map} layer={getTileLayer(map, "floor")} z={0} />
          <Layer z={1}>
            <Sprite
              sheet="/assets/hero.png"
              width={16}
              height={16}
              columns={4}
              x={16}
              y={8}
              frame={5}
            />
          </Layer>
          <TileLayer map={map} layer={getTileLayer(map, "trees")} z={2} />
        </Camera>
      </Viewport>,
    );

    expect(html.match(/data-engine="chunk"/g)).toHaveLength(2);
    // Six floor tiles, one tree tile, and one sprite use a background image.
    expect(html.match(/background-image/g)).toHaveLength(8);
    // The map is smaller than the view, so the camera centers the map.
    expect(html).toContain("translate3d(56px, 56px, 0)");
    // Frame 5 of a sheet with 4 columns is column 1 of row 1.
    expect(html).toContain("background-position:-16px -16px");
    expect(html).toContain("z-index:24");
  });

  it("renders BakedLayer with single image, chunked images, and animated strips", () => {
    const html = renderToString(
      <Viewport width={160} height={144}>
        <Camera follow={() => ({ x: 80, y: 72 })} bounds={{ width: 256, height: 192 }}>
          <BakedLayer name="ground" src="/baked/ground.png" width={256} height={192} z={0} />
          <Layer z={100}>
            <Sprite sheet="/assets/hero.png" width={16} height={16} columns={4} x={16} y={8} />
          </Layer>
          <BakedLayer
            name="water"
            chunks={[
              { x: 0, y: 0, width: 128, height: 192, src: "/baked/water-0-0.png" },
              { x: 128, y: 0, width: 128, height: 192, src: "/baked/water-1-0.png" },
            ]}
            z={200}
            animation={{ frames: 4, clockMs: 250 }}
          />
        </Camera>
      </Viewport>,
    );

    expect(html.match(/data-engine="baked-layer"/g)).toHaveLength(2);
    expect(html.match(/data-engine="baked-chunk"/g)).toHaveLength(3);
    expect(html).toContain('src="/baked/ground.png"');
    expect(html).toContain("image-rendering:pixelated");
    expect(html).toContain("background-size:512px 192px");
  });
});

describe("createLoop (variable & fixed timestep)", () => {
  function createMockScheduler() {
    let nextId = 1;
    const pending = new Map<number, (time: number) => void>();
    const cancelled: number[] = [];
    return {
      pending,
      cancelled,
      requestFrame: (cb: (time: number) => void) => {
        const id = nextId++;
        pending.set(id, cb);
        return id;
      },
      cancelFrame: (id: number) => {
        pending.delete(id);
        cancelled.push(id);
      },
    };
  }

  it("preserves variable timestep MAX_DT cap and runs ticks in order", () => {
    const sched = createMockScheduler();
    const loop = createLoop({ step: "variable", ...sched });
    const dts: number[] = [];
    const orderLog: string[] = [];

    const u1 = loop.addTick((dt, _t, ctx) => {
      dts.push(dt);
      orderLog.push(`update:${ctx.mode}:${ctx.alpha}`);
    }, LOOP_ORDER.update);
    const u2 = loop.addTick(() => {
      orderLog.push("camera");
    }, LOOP_ORDER.camera);

    loop.frame(1000); // first frame -> dt = 0
    loop.frame(1020); // +20ms -> dt = 0.02
    loop.frame(6020); // +5000ms background tab -> capped at MAX_DT

    expect(dts[0]).toBe(0);
    expect(dts[1]).toBeCloseTo(0.02, 6);
    expect(dts[2]).toBeCloseTo(MAX_DT, 6);
    expect(orderLog.slice(0, 2)).toEqual(["update:variable:1", "camera"]);

    u1();
    expect(sched.cancelled).toHaveLength(0);
    u2();
    // Unsubscribing the last tick cancels the pending animation frame (StrictMode safe).
    expect(sched.cancelled).toHaveLength(1);
    expect(sched.pending.size).toBe(0);
  });

  it("runs fixed simulation ticks with exact 1/hz dt, catch-up, and render alpha", () => {
    const sched = createMockScheduler();
    const loop = createLoop({ step: { type: "fixed", hz: 60 }, ...sched });
    const simDts: number[] = [];
    const alphas: number[] = [];

    const u1 = loop.addTick((dt) => simDts.push(dt), LOOP_ORDER.update);
    const u2 = loop.addTick((_dt, _t, ctx) => alphas.push(ctx.alpha), LOOP_ORDER.camera);

    // Frame 0: establishes baseline timestamp, 0 sim steps
    loop.frame(1000);
    expect(simDts).toHaveLength(0);
    expect(alphas).toEqual([0]);

    // Frame 1: +25ms at 60Hz (16.6667ms/step) -> 1 sim step, leftover 8.3333ms -> alpha = 0.5
    loop.frame(1025);
    expect(simDts).toHaveLength(1);
    expect(simDts[0]).toBeCloseTo(1 / 60, 6);
    expect(alphas[1]).toBeCloseTo(0.5, 4);

    // Frame 2: +25ms again (total 50ms = 3 * 16.6667ms) -> 2 more sim steps, leftover ~0 -> alpha ~0
    loop.frame(1050);
    expect(simDts).toHaveLength(3);
    expect(alphas[2]).toBeCloseTo(0, 4);

    u1();
    u2();
    expect(sched.pending.size).toBe(0);
  });

  it("caps fixed steps at maxSteps and bounds leftover accumulator against spiral of death", () => {
    const sched = createMockScheduler();
    // 120Hz (8.33ms/step) with maxSteps=3; a 66.67ms (MAX_DT) frame wants 8 steps, must cap at 3.
    const loop = createLoop({ step: { type: "fixed", hz: 120, maxSteps: 3 }, ...sched });
    let simCount = 0;
    let lastAlpha = -1;

    const u1 = loop.addTick(() => {
      simCount += 1;
    }, LOOP_ORDER.update);
    const u2 = loop.addTick((_dt, _t, ctx) => {
      lastAlpha = ctx.alpha;
    }, LOOP_ORDER.sprites);

    loop.frame(1000);
    loop.frame(1500); // huge jump -> capped at MAX_DT -> wants 8 steps -> capped at 3!
    expect(simCount).toBe(3);
    expect(lastAlpha).toBeGreaterThanOrEqual(0);
    expect(lastAlpha).toBeLessThan(1);

    // Next normal 8.33ms frame must run only 1 step (proving accumulator did NOT retain 5 backlog steps!).
    const before = simCount;
    loop.frame(1508.5);
    expect(simCount - before).toBeLessThanOrEqual(2);

    // Stopping clears subscribers and cancels rAF cleanly.
    loop.stop();
    expect(loop.size()).toBe(0);
    expect(sched.pending.size).toBe(0);
    u1();
    u2();
  });

  it("rejects invalid fixed hz or maxSteps", () => {
    expect(() => createLoop({ step: { type: "fixed", hz: 0 } })).toThrow(/hz/i);
    expect(() => createLoop({ step: { type: "fixed", hz: 60, maxSteps: 0 } })).toThrow(/maxSteps/i);
  });
});
