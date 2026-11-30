# Tile engine

The tile engine in `src/engine/` draws a layered tile map with a camera, using DOM elements and no canvas. It knows about tiles, layers, sprites, the camera, and input. It knows nothing about the content of a game, so maps, dialogue, and collision live outside it.

The engine has no route and no assets yet. Nothing on the site imports it.

## Status

The unit tests cover the scale math, the camera clamp, the chunk culling, the Tiled parser, the input state, and a server render of the full component tree. Run them with `vp test run src/engine`.

No one has looked at the engine in a browser yet. The pixel alignment in `Viewport` follows the theory in this guide, and the first real page must confirm it on a phone and on a Windows machine at 125% display scaling.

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
import townJson from "@/game/maps/town.json";
import groundUrl from "@/game/tiles/ground.png";
import heroUrl from "@/game/sprites/hero.png";

const map = parseTiledMap(townJson, { resolveImage: () => groundUrl });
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
        <Layer z={1}>
          <Sprite sheet={heroUrl} width={16} height={16} columns={4} track={() => hero.current} />
        </Layer>
        <TileLayer map={map} layer={getTileLayer(map, "overhead")} z={2} />
      </Camera>
    </Viewport>
  );
}
```

The site renders on the server, and the engine needs the browser to pick a scale. `Viewport` hides itself until it has measured the page, so a server render is safe. To keep the game code out of the first page load, load the screen with `React.lazy` in its route.

## The primitives

The table lists what each export owns.

| Export          | Job                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------- |
| `Viewport`      | The game screen. Picks the scale, clips the children, and aligns the screen to device pixels. |
| `Camera`        | Moves the world under the viewport. Follows a point and stays inside the bounds.              |
| `TileLayer`     | Draws one tile layer of a map. Renders only the chunks near the camera.                       |
| `Layer`         | A plane for sprites, between two tile layers.                                                 |
| `Sprite`        | Draws one frame of a sprite sheet at a world position.                                        |
| `useGameLoop`   | Calls a function once per frame, with the frame time in seconds.                              |
| `useInput`      | Tracks the keyboard and returns the held directions and buttons.                              |
| `parseTiledMap` | Converts a Tiled JSON export into a `TileMap`.                                                |
| `createStore`   | A value outside React state, for data that changes every frame.                               |

Two more hooks read engine state. `useViewport` returns the native size and the scale. `useCamera` returns the store with the camera position.

## Keep per-frame data out of React state

A value that changes every frame must not be React state, because each change would render the tree 60 times per second. The engine follows one rule for such values. The game loop writes them to a ref or a store, and the engine writes the result to the DOM directly.

That rule explains the function props:

- `Camera` takes `follow` as a function and calls it every frame.
- `Sprite` takes `track` as a function and calls it every frame. For a sprite that stands still, pass `x`, `y`, and `frame` as plain props.
- `useInput` returns an object that you read inside the loop. A key press does not render.

Use React state for values that change a few times per second or less: the current map, an open dialogue, the tile that the player stands on.

All ticks share one `requestAnimationFrame` loop. Game logic runs first, then the sprites, then the camera, so the camera always reads the positions of the current frame. Pass `order` to `useGameLoop` to change the position of a tick. The values are in `LOOP_ORDER`.

## How the engine avoids seams

The browser draws each tile as its own box. A thin line shows between two tiles when a tile edge lands on a fraction of a device pixel. The engine removes the three causes:

1. **The scale.** `Viewport` picks a scale at which one native pixel covers a whole number of device pixels. On a phone with a device pixel ratio of 2.625, the CSS scale becomes 1.905, which is 5 device pixels per native pixel. The screen does not fill the full width, because a fractional scale brings the seams back.
2. **The camera position.** `Camera` rounds its position to the device pixel grid. Set `pixelSnap="native"` to round to whole native pixels, which scrolls in coarser steps as the original hardware does.
3. **The screen position.** `Viewport` shifts itself by a fraction of a pixel, so that its top-left corner sits on a device pixel.

`Viewport` measures again when its parent resizes and when the window resizes. Browser zoom fires a window resize.

Step 3 has one known gap. If content above the game changes height without a resize, for example an image that loads late, the screen can end up between two device pixels until the next resize.

Sprite sheets can still bleed. If you see a line in the color of a neighbouring tile, extrude the tiles in the sheet by 1 pixel and set `margin` and `spacing` on the tileset in Tiled.

## Make a map in Tiled

`parseTiledMap` reads the JSON export of [Tiled](https://www.mapeditor.org/). Use these settings:

- Orientation: orthogonal. Clear **Infinite** in the map properties.
- Tile Layer Format: **CSV**.
- Embed each tileset in the map. The parser rejects an external `.tsj` file.
- Use one image per tileset. The parser rejects image-collection tilesets.

The parser throws an error that names the setting to change when a map breaks one of these rules.

Tiled stores the image path relative to the map file, and the browser needs a URL. `resolveImage` makes that conversion. With one tileset, return the imported URL as the example does. With several tilesets, map each file name to its import.

The parser reads these parts of a map:

- **Tile layers** become `map.tileLayers`, in the order of the file. Get one with `getTileLayer(map, name)`. The parser flattens group layers.
- **Object layers** become `map.objectLayers`. Get the objects of one type with `getObjects(map, type)`. Use objects for spawn points, signs, doors, and anything else that the content must find.
- **Custom properties** on the map, the layers, and the objects become plain objects with string, number, and boolean values.

The engine ignores the flip and rotation flags of a tile. A flipped tile draws without the flip.

## Baked layers

A static layer can also be one image. Export the layer from Tiled as a PNG and place an `<img>` in the camera:

```tsx
<Layer z={0}>
  <img
    src={floorUrl}
    width={bounds.width}
    height={bounds.height}
    style={{ imageRendering: "pixelated" }}
  />
</Layer>
```

An image has no tile boundaries, so it cannot show seams, and it replaces thousands of elements with one. Keep an image under 4096 pixels per side, because Safari limits the memory of one layer. Use `TileLayer` for a layer that changes at run time.

## Input

`useInput` maps arrow keys and WASD to directions, Z and Space to `a`, X and Escape to `b`, Enter to `start`, and Shift to `select`. Pass `keyMap` to change the mapping.

- `input.vector()` returns the held direction as a unit vector. When two directions are held, the most recent one wins.
- `input.direction()` returns the same direction as a name, or `null`.
- `input.isDown("a")` is true while the button is held.
- `input.consume("a")` is true one time per press. Use it to advance dialogue.

While `useInput` is enabled, the mapped keys do not scroll the page. On a page that has other content, pass `enabled` from the focus state of the game, so that the arrow keys scroll the page until the reader clicks the game.

For touch, call `input.press(action)` on `pointerdown` and `input.release(action)` on `pointerup` and `pointercancel`. The engine has no on-screen buttons, because their look belongs to the content.

## What the engine leaves to the content

These parts are not in the engine yet, on purpose. Each depends on how the resume game plays, and none has a second use to design against.

- Collision and tile-by-tile movement.
- Walk animation. Set `frame` from your own timer.
- Dialogue, menus, and scene changes.
- Touch controls.
- Sound.

When one of these parts repeats across two screens, move it into `src/engine/`.

## Files

| File                                                        | Contents                                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `math.ts`                                                   | The pure functions: scale, snap, camera clamp, chunk culling, tile lookup. |
| `tiled.ts`                                                  | The Tiled parser and the map lookups.                                      |
| `types.ts`                                                  | `TileMap`, `Tileset`, and the layer and object types.                      |
| `loop.ts`                                                   | The shared frame loop and `useGameLoop`.                                   |
| `input.ts`                                                  | The input state and `useInput`.                                            |
| `store.ts`                                                  | `createStore`.                                                             |
| `Viewport.tsx`, `Camera.tsx`, `TileLayer.tsx`, `Sprite.tsx` | The components.                                                            |
| `engine.test.tsx`                                           | The tests.                                                                 |

The engine uses inline styles and imports nothing from the rest of the site. To use it in another project, copy the folder.
