# Tile engine

The tile engine in `src/engine/` draws a layered tile map with a camera, using DOM elements and no canvas. It knows about tiles, baked layers, sprites, the camera, the frame loop, and input. It knows nothing about the content of a game, so maps, dialogue, baking I/O, and collision live outside `src/engine/` (under `src/lib/game/` and `src/routes/cms/`).

The site imports the engine in the dev-only CMS play mode (`/cms/maps/$mapId/play`) and the live preview in the dialogue overlay editor (`/cms/dialogue`).

## Status

Unit tests cover scale math, camera clamping, chunk culling, Tiled parsing (both embedded and external `.tsj` tilesets plus flip/rotation flags), input state, variable and fixed-timestep loops, and server renders of `TileLayer`, `BakedLayer`, `Sprite`, `Camera`, and `Viewport`. Run them with `vp test run src/engine`.

The engine is verified in headless Chromium (Playwright) across play mode, warps, and dialogue overlays. Real-device confirmation on a phone and on a Windows machine at 125% display scaling is still pending.

## Build a screen

The example below is a complete screen with a floor layer, a player, and a layer that covers the player.

```tsx
import {
  Camera,
  Layer,
  Sprite,
  TileLayer,
  Viewport,
  getObjects,
  getTileLayer,
  parseTiledMap,
  useGameLoop,
  useInput,
} from "@/engine";
import { useRef } from "react";
import townJson from "@/game/maps/town.tmj";
import groundTsj from "@/game/tilesets/ground.tsj";
import groundUrl from "@/game/tiles/ground.png";
import heroUrl from "@/game/sprites/hero.png";

const map = parseTiledMap(townJson, {
  resolveTileset: () => groundTsj,
  resolveImage: () => groundUrl,
});
const spawn = getObjects(map, "spawn")[0] ?? { x: 0, y: 0 };
const bounds = { width: map.width * map.tileWidth, height: map.height * map.tileHeight };
const SPEED = 60; // native pixels per second

export function Town() {
  const input = useInput();
  const hero = useRef({ x: spawn.x, y: spawn.y, frame: 0 });

  useGameLoop((dt) => {
    const move = input.vector();
    hero.current.x += move.x * SPEED * dt;
    hero.current.y += move.y * SPEED * dt;
  });

  return (
    <Viewport width={160} height={144} maxScale={4}>
      <Camera follow={() => ({ x: hero.current.x + 8, y: hero.current.y + 8 })} bounds={bounds}>
        <TileLayer map={map} layer={getTileLayer(map, "floor")} z={0} />
        <Layer z={100}>
          <Sprite sheet={heroUrl} width={16} height={16} columns={4} track={() => hero.current} />
        </Layer>
        <TileLayer map={map} layer={getTileLayer(map, "overhead")} z={200} />
      </Camera>
    </Viewport>
  );
}
```

The site renders on the server, and the engine needs the browser to pick a scale. `Viewport` hides itself until it has measured the page, so a server render is safe. To keep game code out of the first page load, load public game screens with `React.lazy` in their route.

## The primitives

| Export          | Job                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `Viewport`      | The game screen. Picks the scale, clips the children, and aligns the screen to device pixels.                        |
| `Camera`        | Moves the world under the viewport. Follows a point and stays inside the bounds.                                     |
| `TileLayer`     | Draws one live tile layer of a map. Renders only the chunks near the camera (used by the editor and dynamic layers). |
| `BakedLayer`    | Draws one pre-baked static tile layer as one (or chunked) `image-rendering: pixelated` image(s).                     |
| `Layer`         | A plane for sprites, interleaved between `below` and `above` tile layers.                                            |
| `Sprite`        | Draws one frame of a sprite sheet at a world position (supports `flipX` mirroring).                                  |
| `useGameLoop`   | Subscribes a tick to the shared variable loop, a passed `createLoop` instance, or an isolated fixed loop.            |
| `createLoop`    | Constructs an isolated game loop in `"variable"` or `{ type: "fixed", hz, maxSteps }` step mode.                     |
| `useInput`      | Tracks the keyboard and returns the held directions and buttons.                                                     |
| `parseTiledMap` | Converts a Tiled JSON map (embedded or external `.tsj` via `resolveTileset`) into a `TileMap`.                       |
| `createStore`   | A value outside React state, for data that changes every frame.                                                      |

Two more hooks read engine state: `useViewport` returns the native size and the scale; `useCamera` returns the store with the camera position.

## Keep per-frame data out of React state

A value that changes every frame must not be React state, because each change would render the tree 60 times per second. The engine writes per-frame state to refs or stores and updates the DOM directly:

- `Camera` takes `follow` as a function and calls it every frame.
- `Sprite` takes `track` as a function and calls it every frame. For a sprite that stands still, pass `x`, `y`, and `frame` as plain props.
- `BakedLayer` steps optional horizontal animation strips via `background-position` directly inside the loop.
- `useInput` returns an object read inside the loop. A key press does not render.

Use React state for values that change infrequently: the current map, an open dialogue overlay, or a scene transition.

## Loop step modes (`variable` vs `fixed`)

All default ticks share one `requestAnimationFrame` loop in `"variable"` mode. Game logic runs first (`LOOP_ORDER.update = 0`), then sprites (`LOOP_ORDER.sprites = 50`), then the camera (`LOOP_ORDER.camera = 100`).

- **Variable step (default)**: `dt` is real elapsed seconds capped at `MAX_DT` (`1 / 15` s) so a backgrounded tab never produces a giant jump. `context.alpha` is always `1`. Play mode uses variable step by default.
- **Fixed timestep (opt-in)**: create a dedicated loop with `createLoop({ step: { type: "fixed", hz: 60, maxSteps: 8 } })` and pass `{ loop }` to `useGameLoop`, or pass `{ step: { type: "fixed", hz: 60 } }` to run a single hook on its own isolated fixed loop. One subscriber can **never** flip the shared global loop to fixed under other components.
  - Real elapsed time is capped at `MAX_DT` and accumulated.
  - Simulation ticks (`order < LOOP_ORDER.sprites`) run `0..maxSteps` times per animation frame with exact `dt = 1 / hz`. If `maxSteps` is hit, excess backlog is dropped so the accumulator never drifts unbounded (spiral-of-death guard).
  - Render ticks (`order >= LOOP_ORDER.sprites`) run once per animation frame with `context.alpha = accumulator / fixedDt` in `[0, 1)`, allowing future games to interpolate between previous and current poses.

## How the engine avoids seams

When the browser draws individual tiles, a thin line shows between two tiles if a tile edge lands on a fraction of a device pixel. The engine removes the three causes:

1. **The scale.** `Viewport` picks a scale at which one native pixel covers a whole number of device pixels. On a phone with a device pixel ratio of 2.625, the CSS scale becomes 1.905 (5 device pixels per native pixel). The screen does not fill the full width, because a fractional scale brings seams back.
2. **The camera position.** `Camera` rounds its position to the device pixel grid. Set `pixelSnap="native"` to round to whole native pixels, which scrolls in coarser steps like the original hardware.
3. **The screen position.** `Viewport` shifts itself by a fraction of a pixel so its top-left corner sits on a device pixel.

`Viewport` measures again when its parent resizes and when the window resizes. Browser zoom fires a window resize.

Step 3 has one known gap: if content above the game changes height without a resize (for example an image that loads late), the screen can end up between two device pixels until the next resize.

Sprite sheets can still bleed in live `<TileLayer>` mode. If a line in the color of a neighbouring tile appears, extrude tiles in the sheet by 1 pixel and set `margin` and `spacing` in Tiled — or bake the static layer to a single PNG.

## Make a map in Tiled

`parseTiledMap` reads the JSON export (`.tmj` / `.json`) of [Tiled](https://www.mapeditor.org/):

- Orientation: orthogonal. Clear **Infinite** in map properties.
- Tile Layer Format: **CSV** (plain number arrays).
- Tilesets: both embedded tilesets and external `.tsj` files are supported. Pass `resolveTileset(source)` in `ParseTiledOptions` to supply parsed external `.tsj` documents.
- Use one image per tileset (image-collection tilesets are rejected).
- Flip and rotation flags (`TILED_FLIP_HORIZONTAL`, `TILED_FLIP_VERTICAL`, `TILED_FLIP_DIAGONAL`) are preserved and applied in both live DOM `<TileLayer>` (via `tileFlipTransform`) and the PNG baker (via `mapFlippedTilePixel`).

`resolveImage` converts Tiled's relative image path to a browser URL.

The parser reads:

- **Tile layers** into `map.tileLayers` in file order (group layers are flattened). Look up one with `getTileLayer(map, name)`.
- **Object layers** into `map.objectLayers`. Look up objects of one type with `getObjects(map, type)` (spawns, signs, NPCs, warps).
- **Custom properties** on the map, layers, and objects into plain records of string, number, and boolean values.

## Per-layer baked tilemaps

Play mode renders static visual tile layers as pre-baked, native-resolution PNGs via `BakedLayer` inside `<Camera>`, interleaving sprites in `<Layer z={100}>` between `below` and `above` layers. A baked layer eliminates tile boundaries (no internal seams) and replaces hundreds or thousands of tile `<div>` nodes with a single `<img>` (or a small grid of chunk `<img>` elements on large maps).

The **map editor** (`/cms/maps/$mapId`) always stays on live DOM tiles so painting and undo/redo remain instantaneous without baking overhead.

### Layer custom properties (Tiled)

- `bake` (boolean, default `true`): static visual layers (any visible `tilelayer` whose name is not `collision`) are baked by default. Set `bake: false` or `dynamic: true` to keep a layer as a live DOM `<TileLayer>` in play mode.
- `depth` (`"below"` | `"above"` | integer `z`): controls stacking around the sprite plane (`SPRITE_LAYER_Z = 100`).
  - `"below"` places the layer beneath sprites (`z = 10 + layerIndex`).
  - `"above"` places the layer over sprites (`z = 200 + layerIndex`).
  - An explicit integer sets `z` directly (`< 100` renders below sprites; `>= 100` renders above).
  - When omitted, names matching `overhead`, `roof`, `roofs`, `foliage`, `canopy`, `foreground`, or `above` default `"above"`; layers after the first `objectgroup` plane default `"above"`; earlier tile layers default `"below"`.
- `collision` layers are never baked or drawn.
- **Planned animation properties** (`animated` bool, `frames` int `1..64`, `clockMs` int `16..60000`): validated and preserved in the layer plan and manifest (`src/lib/game/baked-manifest.ts`). `BakedLayer` already supports stepping an `N`-frame horizontal strip via `background-position` on a shared wall-clock without React re-renders (respecting `prefers-reduced-motion: reduce`). Automated multi-frame strip baking from Tiled tile animations is not implemented yet; animated tile layers should stay live (`dynamic: true`) or supply a pre-composed horizontal strip.

### Output path, freshness, and chunking

- **Private output**: baked PNGs and `manifest.json` live under `content/game/baked/<mapId>/` (never `public/`). In development, `localCmsPlugin` serves them at `GET /__cms/assets/baked/<mapId>/<file>.png` with `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
- **Freshness**: `manifest.json` stores `version` (`BAKER_VERSION`), `sourceHash`, and per-file SHA-256 hashes of the `.tmj`, all referenced `.tsj` files, and their source tileset PNGs. When `readMap` loads a map, it recomputes the fingerprint and verifies every referenced chunk file exists. Play mode uses baked layers only when fresh; if missing or stale, it logs a dev warning and falls back cleanly to live `<TileLayer>`.
- **Chunking**: layers within `2048×2048` native pixels bake to a single PNG per layer (`<layerSlug>.png`). Larger maps automatically split into integer-aligned chunks capped at `2048px` per edge (`<layerSlug>-c<col>-r<row>.png`), staying well below Safari's ~4096px layer memory limit.
- **When baking runs**: automatically after every CMS map create/save (`createMap` / `updateMap`), or on demand via CLI:

```bash
node scripts/bake-maps.mjs            # bake all maps (idempotent; skips fresh maps)
node scripts/bake-maps.mjs overworld  # bake one map
node scripts/bake-maps.mjs --force    # force re-bake all maps
```

Baked chunk URLs are included in `collectSceneImageUrls` and preloaded/decoded via `img.decode()` before play mode or warp transitions reveal a map.

## Input

`useInput` maps arrow keys and WASD to directions, Z and Space to `a`, X and Escape to `b`, Enter to `start`, and Shift to `select`. Pass `keyMap` to change the mapping.

- `input.vector()` returns the held direction as a unit vector. When two directions are held, the most recent one wins.
- `input.direction()` returns the same direction as a name, or `null`.
- `input.isDown("a")` is true while the button is held.
- `input.consume("a")` is true one time per press. Use it to interact or advance dialogue.

While `useInput` is enabled, mapped keys do not scroll the page. For touch, call `input.press(action)` on `pointerdown` and `input.release(action)` on `pointerup` and `pointercancel`.

## What the engine leaves to the content

These live outside `src/engine/` because they belong to the specific game or CMS:

- Collision and movement (`src/lib/game/tiled-schema.ts`), including solid feet/body hitboxes for sprite-backed NPCs while `sprite: none` zones use the map's collision tile layer.
- Node-side PNG baking and manifest I/O (`src/lib/game/tilemap-baker.ts`, `scripts/bake-maps.mjs`).
- Dialogue overlays, transitions, and menus (`src/components/game/DialogueOverlay.tsx`, `src/lib/game/play-transition.ts`).
- NPC directionality and lightweight interact scripting (`src/lib/game/interact-script.ts`). `src/engine/` never parses or executes scripts — it only reads plain Tiled object properties and renders whatever sprite frame the game passes in.
- On-screen touch controls and sound.

### Objects, NPC directionality, and `onInteract` scripting

Interactable Tiled objects (`type: "npc"` and `type: "sign"`) support the following custom properties in Tiled and in the CMS map object inspector (`/cms/maps/$mapId`):

- `spriteId` (`string`, optional): sprite sheet id from `content/sprites/`. Omit or set to `""` / `"none"` for baked background signs and indoor inspectables so play mode draws no overlaid sprite on top of the baked tile art while keeping collision and dialogue working.
- `npcId` (`string`, optional on `npc`): stable identifier used by scripts (falls back to object `name` or numeric `id`, case-insensitive).
- `facing` (`"up" | "down" | "left" | "right"`, default `"down"`): default facing direction for a sprite-backed NPC.
- `facePlayerOnTalk` (`bool`, default `false` on `npc`): when `true`, talking directly to the NPC turns it toward the player for the duration of the dialogue and restores its default `facing` when the dialogue closes.
- `onInteract` (`string`, optional on `npc` and `sign`): a compact, data-driven action list evaluated by `runInteractScript` in `src/lib/game/interact-script.ts`.

Canonical `onInteract` syntax (statements separated by `;` or newlines; `#` starts a comment):

```text
face <npcId> <up|down|left|right|player>
say [dialogueId]
```

A JSON array of action objects is also accepted for Tiled power users:

```json
[{ "type": "face", "npcId": "jeroen", "dir": "down" }, { "type": "say" }]
```

- `face` turns the matching NPC to a fixed cardinal direction (`up`, `down`, `left`, `right`) or toward the player (`player`). Explicit script `face` changes persist after the dialogue closes so room reactions remain visible.
- `say` displays the referenced `dialogueId` (or the object's own `dialogue` property when omitted). If an `onInteract` script omits `say`, play mode automatically falls back to the object's `dialogue` property after running the script's actions.
- Example: in `content/maps/indoors-education.tmj`, `sign-6` sets `onInteract: "face jeroen down"` so inspecting the object turns the room NPC (`npcId: "jeroen"`) to face fixed `down` before opening the sign's dialogue.

## Files

| File                                                                          | Contents                                                                             |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `math.ts`                                                                     | Pure math: scale, snap, camera clamp, chunk culling, tile lookup, flip transforms.   |
| `tiled.ts`                                                                    | Tiled JSON map and external `.tsj` tileset parser and map lookups.                   |
| `types.ts`                                                                    | `TileMap`, `Tileset`, and layer/object types.                                        |
| `loop.ts`                                                                     | Shared variable loop, `createLoop` (`variable` / `fixed`), `addTick`, `useGameLoop`. |
| `input.ts`                                                                    | Input state and `useInput`.                                                          |
| `store.ts`                                                                    | `createStore`.                                                                       |
| `Viewport.tsx`, `Camera.tsx`, `TileLayer.tsx`, `BakedLayer.tsx`, `Sprite.tsx` | Pure DOM rendering components.                                                       |
| `engine.test.tsx`                                                             | Unit and SSR tests.                                                                  |

The engine uses inline styles and imports nothing from the rest of the site. To use it in another project, copy `src/engine/`.
