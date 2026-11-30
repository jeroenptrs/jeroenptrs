# Resume Game Assets & Licensing

This document tracks the interactive-resume maps, tilesets, sprites, and image files stored in this repository, their path conventions for Desktop Tiled vs. the dev-only CMS, and their licensing status.

## Path & Storage Convention

All game content lives under `content/` so unverified third-party art is **never** shipped inside `public/` on production deploys. In development (`vp dev`), `localCmsPlugin` (`apply: "serve"`) serves private PNGs at `GET /__cms/assets/images/<file>` and baked layers at `GET /__cms/assets/baked/<mapId>/<file>`.

> **Playable `/resume` route**: `/resume` renders the interactive DMG Game Boy shell over the same dev-only asset API and is gated behind `import.meta.env.DEV` with `noindex, nofollow` (showing a short stub in production builds). Making `/resume` public in production will require either licensing/replacing unverified art and copying the needed baked maps, sprites, and dialogue UI assets into static worker assets during build, or serving them from a dedicated public asset bucket.

| Directory                   | Contents                                                                                                                 | Desktop Tiled path resolution                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `content/maps/*.tmj`        | Tiled JSON maps (orthogonal, CSV tile layers, `collision` layer, `objects` layer)                                        | References external tilesets as `../tilesets/<id>.tsj`                                                                       |
| `content/tilesets/*.tsj`    | Tiled JSON tilesets with per-tile properties (e.g. `solid: true`)                                                        | References private images as `../game/images/<file>.png` or public original art as `../../public/game/tiles/<file>.png`      |
| `content/sprites/*.json`    | Sprite sheet metadata (frame size, columns, margin/spacing, chroma key, directional idle/walk frames)                    | References images using the same relative convention (`../game/images/<file>.png` or `../../public/game/sprites/<file>.png`) |
| `content/ui/dialogue.json`  | Dialogue box overlay style (9-slice `.tsj` slots, arrow/end indicators, bitmap/CSS font, colors, padding, height, speed) | References tileset as `../tilesets/<id>.tsj` and bitmap font as `../game/images/<file>.png`                                  |
| `content/game/images/*.png` | Preprocessed PNGs (chroma-key `#65ff00` → alpha applied at import/upload)                                                | Served **only in dev** via `/__cms/assets/images/<file>` (`X-Robots-Tag: noindex, nofollow`)                                 |
| `public/game/`              | Original placeholder starter art only (`starter-terrain.png`, `starter-player.png`)                                      | Safe for static hosting at `/game/...`                                                                                       |

To re-run the reproducible imports from a read-only clone of `jeroenptrs/jeroenptrs-private`:

```bash
node scripts/import-resume-game.mjs /tmp/jeroenptrs-private-readonly/game/resume
node scripts/import-dialogue-ui.mjs /tmp/jeroenptrs-private-readonly/game/resume
```

---

## Asset Inventory & Licensing

### 1. Original Placeholder Art (Public, OK to ship)

- `public/game/tiles/starter-terrain.png` (`content/tilesets/starter-terrain.tsj`) — original 16×16 8-tile terrain sheet created for this repo.
- `public/game/sprites/starter-player.png` (`content/sprites/starter-player.json`) — original 16×16 12-frame character sheet created for this repo.

### 2. Attributed Third-Party Pack (CC BY 4.0 — CMS-private for now)

- **GB Studio Indoors BitsAndBobs** — `content/game/images/gb-studio-indoors-bits.png` (`content/tilesets/gb-studio-indoors-bits.tsj`)
  - **Author**: The Pixel Nook
  - **Source**: <https://the-pixel-nook.itch.io/gb-studio-indoors>
  - **License**: **CC BY 4.0** (attribution required; chroma-key `#65ff00` preprocessed to alpha at import).

### 3. Unverified Third-Party Packs (**CMS-private until verified — DO NOT move to `public/`**)

The author and license for the following files were **not found** in `jeroenptrs/jeroenptrs-private`:

- `content/game/images/overworld-final.png` (`overworld-final.tsj`) — originally `Overworld_Final.png`
- `content/game/images/tiles-final-layout.png` (`tiles-final-layout.tsj`) — originally `Tiles_FinalLayout.png`
- `content/game/images/sml-appartment-final.png` (`sml-appartment-final.tsj`) — originally `Sml_Appartment_Final.png`
- `content/game/images/sml-house-final.png` (`sml-house-final.tsj`) — originally `SmlHouseFinal.png`
- `content/game/images/player.png` (`player.json`) & `content/game/images/male-npc.png` (`male-npc.json`) — 96×16 6-frame GB Studio character sheets (chroma-key `#65ff00` preprocessed to alpha)

These remain strictly under `content/game/images/` (dev-only CMS serving) until their licenses are verified or they are replaced with original art.

### 4. Stock GB Studio Sample Assets (MIT via GB Studio)

Bundled with GB Studio's sample project template (Chris Maltby / GB Studio contributors, MIT License), imported because active scenes reference them:

- `content/game/images/house.png` (`house.tsj`) — indoor room shell
- `content/game/images/signpost.png` (`signpost.json`) — signpost actor sprite
- `content/game/images/cat.png` (`cat.json`) — Luna cat sprite
- `content/game/images/npc001.png` (`npc001.json`) & `content/game/images/npc003.png` (`npc003.json`) — Overworld NPC sprites
- `content/game/images/gb-dialogue-ui.png` (`content/tilesets/gb-dialogue-ui.tsj`) — composite 24×32 (3×4 grid of 8×8 tiles) dialogue UI sheet built by `scripts/import-dialogue-ui.mjs`:
  - Tiles `0–8`: verbatim GB Studio default template `assets/ui/frame.png` (24×24 9-slice frame, MIT via GB Studio).
  - Tile `9`: GB Studio default template `assets/ui/cursor.png` (8×8 pointing cursor, MIT via GB Studio, `#e0f8cf` background keyed transparent).
  - Tiles `10–11`: original 8×8 next-page triangle (`▼`) and end-of-dialogue diamond (`◆`) generated in this repository by `src/lib/game/import-dialogue-ui.ts`.
- `content/game/images/gbs-mono.png` — GB Studio default template `assets/fonts/gbs-mono.png` (128×112, 16×14 grid of 8×8 monospace ASCII/Latin-1 glyphs, MIT via GB Studio; `#e0f8cf` background preprocessed to transparent alpha at import).

Unused GB Studio stock music, emotes, variable-width font (`gbs-var.png`), and `.bak` template scenes (`menu`, `outside`, `stars`, `underground`) were intentionally skipped. All imported UI assets remain under `content/game/images/` (dev-only CMS serving) and are **not** copied into `public/`.

---

## Imported Maps & Content Notes

All 5 active GB Studio scenes were imported into `content/maps/*.tmj` with 8×8 tiles, flip flags preserved, RLE collision layers decoded, actors/signs/dialogue imported verbatim, and `EVENT_SWITCH_SCENE` triggers converted to named-spawn warps:

- `overworld.tmj` (32×24, 8×8) — primary spawn `default`, 8 actors/signs, 5 warps
- `indoors-hobbies.tmj` (20×18, 8×8) — About Me & Hobbies room
- `indoors-education.tmj` (20×18, 8×8) — Education & Interests room
- `indoors-current-experience.tmj` (20×18, 8×8) — **Note**: imported dialogue prose still describes **Twipe** (pre-DeltaBlue); preserved verbatim without rewriting.
- `indoors-past-experience.tmj` (20×18, 8×8) — Previous Work Experience room (`wearefront`, De Cronos Groep, UnifiedPost)
- `starter-courtyard.tmj` (14×10, 16×16) — migrated from v1 JSON to `.tmj` to prove both 8×8 and 16×16 tile sizes work on the same pipeline.
