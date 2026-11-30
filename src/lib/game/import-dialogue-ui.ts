import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_DIALOGUE_BITMAP_FONT,
  DEFAULT_DIALOGUE_TILESET_ID,
  DIALOGUE_CONFIG_PATH,
  createDefaultDialogueStyleConfig,
} from "./dialogue-schema";
import { decodePng, encodePng, preprocessPngChromaKey, type DecodedPng } from "./png-chroma";
import { validateTilesetJson } from "./tiled-schema";

export interface ImportDialogueUiOptions {
  /** Path to the read-only GB Studio project root (e.g. `/tmp/jeroenptrs-private-readonly/game/resume`). */
  sourceDir: string;
  /** Target repository root directory. */
  targetRootDir: string;
  /** Whether to overwrite an existing `content/ui/dialogue.json`. Defaults to false if already present. */
  overwriteConfig?: boolean;
}

export interface ImportDialogueUiSummary {
  frameTilesetImage: string;
  frameTilesetFile: string;
  bitmapFontImage: string;
  dialogueConfigFile: string;
  wroteConfig: boolean;
}

const INK_DARK: readonly [number, number, number, number] = [0x07, 0x18, 0x21, 0xff];
const INK_MID: readonly [number, number, number, number] = [0x30, 0x68, 0x50, 0xff];

// Original 8x8 downward next-page arrow (▼)
const NEXT_ARROW_GRID = [
  "........",
  "........",
  ".######.",
  "..####..",
  "...##...",
  "...++...",
  "........",
  "........",
];

// Original 8x8 end-of-dialogue diamond/dot (◆)
const END_MARK_GRID = [
  "........",
  "........",
  "...##...",
  "..####..",
  "..####..",
  "...++...",
  "........",
  "........",
];

function blitRgba(
  src: DecodedPng,
  dst: DecodedPng,
  dstX: number,
  dstY: number,
  keyBgHex: [number, number, number] | null = null,
): void {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + x) * 4;
      const r = src.rgba[si];
      const g = src.rgba[si + 1];
      const b = src.rgba[si + 2];
      const a = src.rgba[si + 3];
      if (keyBgHex && r === keyBgHex[0] && g === keyBgHex[1] && b === keyBgHex[2]) {
        continue;
      }
      const dx = dstX + x;
      const dy = dstY + y;
      if (dx < 0 || dy < 0 || dx >= dst.width || dy >= dst.height) continue;
      const di = (dy * dst.width + dx) * 4;
      dst.rgba[di] = r;
      dst.rgba[di + 1] = g;
      dst.rgba[di + 2] = b;
      dst.rgba[di + 3] = a;
    }
  }
}

function drawGlyphGrid(dst: DecodedPng, dstX: number, dstY: number, rows: readonly string[]): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const color = ch === "#" ? INK_DARK : ch === "+" ? INK_MID : null;
      if (!color) continue;
      const dx = dstX + x;
      const dy = dstY + y;
      if (dx < 0 || dy < 0 || dx >= dst.width || dy >= dst.height) continue;
      const di = (dy * dst.width + dx) * 4;
      dst.rgba[di] = color[0];
      dst.rgba[di + 1] = color[1];
      dst.rgba[di + 2] = color[2];
      dst.rgba[di + 3] = color[3];
    }
  }
}

/**
 * Imports stock GB Studio UI assets (`assets/ui/frame.png`, `assets/ui/cursor.png`,
 * `assets/fonts/gbs-mono.png`) into `content/game/images/` + `content/tilesets/gb-dialogue-ui.tsj`
 * and seeds `content/ui/dialogue.json`.
 */
export async function runDialogueUiImport(
  options: ImportDialogueUiOptions,
): Promise<ImportDialogueUiSummary> {
  const { sourceDir, targetRootDir, overwriteConfig = false } = options;

  const frameBuf = await readFile(path.join(sourceDir, "assets/ui/frame.png"));
  const cursorBuf = await readFile(path.join(sourceDir, "assets/ui/cursor.png"));
  const fontBuf = await readFile(path.join(sourceDir, "assets/fonts/gbs-mono.png"));

  const frameDecoded = decodePng(frameBuf);
  const cursorDecoded = decodePng(cursorBuf);
  if (frameDecoded.width !== 24 || frameDecoded.height !== 24) {
    throw new Error(`Expected 24x24 frame.png, got ${frameDecoded.width}x${frameDecoded.height}.`);
  }
  if (cursorDecoded.width !== 8 || cursorDecoded.height !== 8) {
    throw new Error(`Expected 8x8 cursor.png, got ${cursorDecoded.width}x${cursorDecoded.height}.`);
  }

  // Compose 24x32 (3x4 grid of 8x8 tiles):
  // - Tiles 0..8: verbatim GB Studio 9-slice frame.png
  // - Tile 9: GB Studio cursor.png (#e0f8cf background keyed transparent)
  // - Tile 10: original 8x8 downward next-page arrow (▼)
  // - Tile 11: original 8x8 end-of-dialogue diamond (◆)
  const sheet: DecodedPng = {
    width: 24,
    height: 32,
    rgba: new Uint8Array(24 * 32 * 4),
  };
  blitRgba(frameDecoded, sheet, 0, 0, null);
  blitRgba(cursorDecoded, sheet, 0, 24, [0xe0, 0xf8, 0xcf]);
  drawGlyphGrid(sheet, 8, 24, NEXT_ARROW_GRID);
  drawGlyphGrid(sheet, 16, 24, END_MARK_GRID);

  const imagesDir = path.resolve(targetRootDir, "content/game/images");
  const tilesetsDir = path.resolve(targetRootDir, "content/tilesets");
  const uiDir = path.resolve(targetRootDir, "content/ui");
  await Promise.all([
    mkdir(imagesDir, { recursive: true }),
    mkdir(tilesetsDir, { recursive: true }),
    mkdir(uiDir, { recursive: true }),
  ]);

  const sheetRel = "content/game/images/gb-dialogue-ui.png";
  await writeFile(path.resolve(targetRootDir, sheetRel), encodePng(sheet));

  // Preprocess gbs-mono.png: key #e0f8cf background to transparent alpha so ink layers on any fill.
  const processedFont = preprocessPngChromaKey(fontBuf, "#e0f8cf");
  const fontRel = "content/game/images/gbs-mono.png";
  await writeFile(path.resolve(targetRootDir, fontRel), processedFont.buffer);

  const tilesetDoc = validateTilesetJson({
    type: "tileset",
    name: "GB Dialogue UI",
    image: "../game/images/gb-dialogue-ui.png",
    imagewidth: sheet.width,
    imageheight: sheet.height,
    tilewidth: 8,
    tileheight: 8,
    columns: 3,
    tilecount: 12,
    margin: 0,
    spacing: 0,
  });

  const tilesetRel = `content/tilesets/${DEFAULT_DIALOGUE_TILESET_ID}.tsj`;
  await writeFile(
    path.resolve(targetRootDir, tilesetRel),
    `${JSON.stringify(tilesetDoc, null, 2)}\n`,
    "utf-8",
  );

  const configAbs = path.resolve(targetRootDir, DIALOGUE_CONFIG_PATH);
  let wroteConfig = false;
  let exists = false;
  try {
    await readFile(configAbs, "utf-8");
    exists = true;
  } catch {
    exists = false;
  }

  if (!exists || overwriteConfig) {
    const defaultCfg = createDefaultDialogueStyleConfig();
    defaultCfg.font.bitmapImage = DEFAULT_DIALOGUE_BITMAP_FONT;
    await writeFile(configAbs, `${JSON.stringify(defaultCfg, null, 2)}\n`, "utf-8");
    wroteConfig = true;
  }

  return {
    frameTilesetImage: sheetRel,
    frameTilesetFile: tilesetRel,
    bitmapFontImage: fontRel,
    dialogueConfigFile: DIALOGUE_CONFIG_PATH,
    wroteConfig,
  };
}
