import {
  resolveGameImageUrl,
  splitDialoguePages,
  tilesetIdFromSource,
  tilesetSourceForId,
  type SpriteRecord,
  type TilesetRecord,
} from "./tiled-schema";

export const DIALOGUE_CONFIG_PATH = "content/ui/dialogue.json" as const;
export const DEFAULT_DIALOGUE_TILESET_ID = "gb-dialogue-ui" as const;
export const DEFAULT_DIALOGUE_BITMAP_FONT = "../game/images/gbs-mono.png" as const;

export interface DialogueFrameSlots {
  topLeft: number;
  top: number;
  topRight: number;
  left: number;
  fill: number;
  right: number;
  bottomLeft: number;
  bottom: number;
  bottomRight: number;
}

export const DIALOGUE_SLOT_KEYS = [
  "topLeft",
  "top",
  "topRight",
  "left",
  "fill",
  "right",
  "bottomLeft",
  "bottom",
  "bottomRight",
] as const;

export type DialogueFrameSlotKey = (typeof DIALOGUE_SLOT_KEYS)[number];

export interface DialogueArrowConfig {
  /** 0-based tile ID inside the dialogue tileset, or null if unused/sprite-backed. */
  tileId: number | null;
  /** Optional 0-based tile ID rendered on the final page once fully revealed. */
  endTileId: number | null;
  /** Optional sprite sheet ID (from content/sprites/) instead of a tileset tile. */
  spriteId: string | null;
  /** Frame index within `spriteId` when `spriteId` is set. */
  spriteFrame: number;
  /** Offset from the inner right edge of the box (native px). */
  offsetX: number;
  /** Offset from the inner bottom edge of the box (native px). */
  offsetY: number;
  /** Vertical bob amplitude in integer native px (0 disables bobbing). */
  bobPx: number;
  /** Bobbing cycle duration in milliseconds. */
  bobPeriodMs: number;
}

export type DialogueFontMode = "bitmap" | "css";

export interface DialogueFontConfig {
  mode: DialogueFontMode;
  /** Relative image path for bitmap font (e.g. "../game/images/gbs-mono.png"). */
  bitmapImage: string;
  /** Native pixel width per bitmap glyph. */
  glyphWidth: number;
  /** Native pixel height per bitmap glyph. */
  glyphHeight: number;
  /** Number of glyph columns in the bitmap font sheet. */
  columns: number;
  /** First character code in the bitmap font sheet (32 for ASCII space). */
  firstCharCode: number;
  /** CSS font-family used when `mode === "css"`. */
  cssFamily: string;
  /** CSS font-size in native px used when `mode === "css"`. */
  cssSize: number;
  /** Line height in integer native px (used by both bitmap and CSS modes). */
  lineHeight: number;
}

export interface DialoguePadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DialogueStyleConfig {
  version: 1;
  /** Relative path to a Tiled `.tsj` tileset (e.g. "../tilesets/gb-dialogue-ui.tsj"). */
  tileset: string;
  slots: DialogueFrameSlots;
  arrow: DialogueArrowConfig;
  font: DialogueFontConfig;
  textColor: string;
  backgroundColor: string;
  padding: DialoguePadding;
  position: "bottom" | "top";
  /** Horizontal inset from viewport edges in integer native px. */
  marginX: number;
  /** Vertical inset from top/bottom viewport edge in integer native px. */
  marginY: number;
  /** Box height in integer native px (default 48 = 6 tiles of 8px). */
  boxHeight: number;
  /** Maximum lines rendered per page (default 3). */
  linesPerPage: number;
  /** Typewriter reveal rate in characters per second (default 45 ≈ ~0.75-1 char/frame). */
  charsPerSecond: number;
}

export interface LoadedDialogueConfig {
  filePath: string;
  config: DialogueStyleConfig;
  tileset: TilesetRecord | null;
  bitmapFontUrl: string | null;
  arrowSprite: SpriteRecord | null;
}

export function createDefaultDialogueStyleConfig(): DialogueStyleConfig {
  return {
    version: 1,
    tileset: tilesetSourceForId(DEFAULT_DIALOGUE_TILESET_ID),
    slots: {
      topLeft: 0,
      top: 1,
      topRight: 2,
      left: 3,
      fill: 4,
      right: 5,
      bottomLeft: 6,
      bottom: 7,
      bottomRight: 8,
    },
    arrow: {
      tileId: 10,
      endTileId: 11,
      spriteId: null,
      spriteFrame: 0,
      offsetX: 6,
      offsetY: 5,
      bobPx: 1,
      bobPeriodMs: 520,
    },
    font: {
      mode: "bitmap",
      bitmapImage: DEFAULT_DIALOGUE_BITMAP_FONT,
      glyphWidth: 8,
      glyphHeight: 8,
      columns: 16,
      firstCharCode: 32,
      cssFamily: "monospace",
      cssSize: 8,
      lineHeight: 10,
    },
    textColor: "#071821",
    backgroundColor: "#e0f8cf",
    padding: {
      top: 8,
      right: 8,
      bottom: 8,
      left: 8,
    },
    position: "bottom",
    marginX: 0,
    marginY: 0,
    boxHeight: 48,
    linesPerPage: 3,
    charsPerSecond: 45,
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asInt(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function asNullableInt(value: unknown, label: string, min: number, max: number): number | null {
  if (value === null || value === undefined) return null;
  return asInt(value, label, min, max);
}

function asColor(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty color string.`);
  }
  const trimmed = value.trim();
  if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    throw new Error(`${label} must be a valid hex color (e.g. #071821).`);
  }
  return trimmed.toLowerCase();
}

export function validateDialogueStyleConfig(raw: unknown): DialogueStyleConfig {
  if (!isRecord(raw)) {
    throw new Error("Dialogue config must be a JSON object.");
  }

  const defaults = createDefaultDialogueStyleConfig();

  const version = raw.version ?? 1;
  if (version !== 1) {
    throw new Error(`Unsupported dialogue config version ${JSON.stringify(version)}. Expected 1.`);
  }

  const rawTileset =
    typeof raw.tileset === "string" && raw.tileset.trim() ? raw.tileset.trim() : defaults.tileset;
  const tileset = tilesetSourceForId(tilesetIdFromSource(rawTileset));

  const rawSlots = isRecord(raw.slots) ? raw.slots : defaults.slots;
  const slots: DialogueFrameSlots = {
    topLeft: asInt(rawSlots.topLeft ?? defaults.slots.topLeft, "slots.topLeft", 0, 4096),
    top: asInt(rawSlots.top ?? defaults.slots.top, "slots.top", 0, 4096),
    topRight: asInt(rawSlots.topRight ?? defaults.slots.topRight, "slots.topRight", 0, 4096),
    left: asInt(rawSlots.left ?? defaults.slots.left, "slots.left", 0, 4096),
    fill: asInt(rawSlots.fill ?? defaults.slots.fill, "slots.fill", 0, 4096),
    right: asInt(rawSlots.right ?? defaults.slots.right, "slots.right", 0, 4096),
    bottomLeft: asInt(
      rawSlots.bottomLeft ?? defaults.slots.bottomLeft,
      "slots.bottomLeft",
      0,
      4096,
    ),
    bottom: asInt(rawSlots.bottom ?? defaults.slots.bottom, "slots.bottom", 0, 4096),
    bottomRight: asInt(
      rawSlots.bottomRight ?? defaults.slots.bottomRight,
      "slots.bottomRight",
      0,
      4096,
    ),
  };

  const rawArrow = isRecord(raw.arrow) ? raw.arrow : defaults.arrow;
  const spriteId =
    typeof rawArrow.spriteId === "string" && rawArrow.spriteId.trim()
      ? rawArrow.spriteId.trim()
      : null;
  const arrow: DialogueArrowConfig = {
    tileId: asNullableInt(
      rawArrow.tileId !== undefined ? rawArrow.tileId : defaults.arrow.tileId,
      "arrow.tileId",
      0,
      4096,
    ),
    endTileId: asNullableInt(
      rawArrow.endTileId !== undefined ? rawArrow.endTileId : defaults.arrow.endTileId,
      "arrow.endTileId",
      0,
      4096,
    ),
    spriteId,
    spriteFrame: asInt(
      rawArrow.spriteFrame ?? defaults.arrow.spriteFrame,
      "arrow.spriteFrame",
      0,
      4096,
    ),
    offsetX: asInt(rawArrow.offsetX ?? defaults.arrow.offsetX, "arrow.offsetX", 0, 64),
    offsetY: asInt(rawArrow.offsetY ?? defaults.arrow.offsetY, "arrow.offsetY", 0, 64),
    bobPx: asInt(rawArrow.bobPx ?? defaults.arrow.bobPx, "arrow.bobPx", 0, 8),
    bobPeriodMs: asInt(
      rawArrow.bobPeriodMs ?? defaults.arrow.bobPeriodMs,
      "arrow.bobPeriodMs",
      120,
      3000,
    ),
  };

  const rawFont = isRecord(raw.font) ? raw.font : defaults.font;
  const mode = rawFont.mode ?? defaults.font.mode;
  if (mode !== "bitmap" && mode !== "css") {
    throw new Error('font.mode must be "bitmap" or "css".');
  }
  const bitmapImage =
    typeof rawFont.bitmapImage === "string" && rawFont.bitmapImage.trim()
      ? rawFont.bitmapImage.trim()
      : defaults.font.bitmapImage;
  const cssFamily =
    typeof rawFont.cssFamily === "string" && rawFont.cssFamily.trim()
      ? rawFont.cssFamily.trim()
      : defaults.font.cssFamily;
  const font: DialogueFontConfig = {
    mode,
    bitmapImage,
    glyphWidth: asInt(rawFont.glyphWidth ?? defaults.font.glyphWidth, "font.glyphWidth", 4, 24),
    glyphHeight: asInt(rawFont.glyphHeight ?? defaults.font.glyphHeight, "font.glyphHeight", 4, 24),
    columns: asInt(rawFont.columns ?? defaults.font.columns, "font.columns", 1, 64),
    firstCharCode: asInt(
      rawFont.firstCharCode ?? defaults.font.firstCharCode,
      "font.firstCharCode",
      0,
      127,
    ),
    cssFamily,
    cssSize: asInt(rawFont.cssSize ?? defaults.font.cssSize, "font.cssSize", 5, 24),
    lineHeight: asInt(rawFont.lineHeight ?? defaults.font.lineHeight, "font.lineHeight", 6, 32),
  };

  const rawPadding = isRecord(raw.padding) ? raw.padding : defaults.padding;
  const padding: DialoguePadding = {
    top: asInt(rawPadding.top ?? defaults.padding.top, "padding.top", 0, 40),
    right: asInt(rawPadding.right ?? defaults.padding.right, "padding.right", 0, 40),
    bottom: asInt(rawPadding.bottom ?? defaults.padding.bottom, "padding.bottom", 0, 40),
    left: asInt(rawPadding.left ?? defaults.padding.left, "padding.left", 0, 40),
  };

  const position = raw.position ?? defaults.position;
  if (position !== "bottom" && position !== "top") {
    throw new Error('position must be "bottom" or "top".');
  }

  return {
    version: 1,
    tileset,
    slots,
    arrow,
    font,
    textColor: asColor(raw.textColor ?? defaults.textColor, "textColor"),
    backgroundColor: asColor(raw.backgroundColor ?? defaults.backgroundColor, "backgroundColor"),
    padding,
    position,
    marginX: asInt(raw.marginX ?? defaults.marginX, "marginX", 0, 40),
    marginY: asInt(raw.marginY ?? defaults.marginY, "marginY", 0, 40),
    boxHeight: asInt(raw.boxHeight ?? defaults.boxHeight, "boxHeight", 24, 128),
    linesPerPage: asInt(raw.linesPerPage ?? defaults.linesPerPage, "linesPerPage", 1, 8),
    charsPerSecond: asInt(raw.charsPerSecond ?? defaults.charsPerSecond, "charsPerSecond", 5, 240),
  };
}

export function resolveDialogueBitmapFontUrl(config: DialogueStyleConfig): string | null {
  if (!config.font.bitmapImage.trim()) return null;
  return resolveGameImageUrl(config.font.bitmapImage);
}

// ---------------------------------------------------------------------------
// 9-Slice Tile Layout Math (pure integer pixels, zero sub-pixel offsets)
// ---------------------------------------------------------------------------

export interface NineSliceCell {
  x: number;
  y: number;
  width: number;
  height: number;
  tileId: number;
  role: DialogueFrameSlotKey;
}

/**
 * Computes exact integer-aligned tile placements for a 9-slice frame of size
 * `boxWidth x boxHeight` using tiles of size `tileWidth x tileHeight`.
 * Edges and center fill repeat cleanly and clip at exact integer remainders.
 */
export function computeNineSliceLayout(
  boxWidth: number,
  boxHeight: number,
  tileWidth: number,
  tileHeight: number,
  slots: DialogueFrameSlots,
): NineSliceCell[] {
  const bw = Math.max(0, Math.floor(boxWidth));
  const bh = Math.max(0, Math.floor(boxHeight));
  const tw = Math.max(1, Math.floor(tileWidth));
  const th = Math.max(1, Math.floor(tileHeight));

  if (bw === 0 || bh === 0) return [];

  const leftW = Math.min(tw, bw);
  const rightW = Math.min(tw, Math.max(0, bw - leftW));
  const topH = Math.min(th, bh);
  const bottomH = Math.min(th, Math.max(0, bh - topH));

  const innerStartX = leftW;
  const innerEndX = bw - rightW;
  const innerStartY = topH;
  const innerEndY = bh - bottomH;

  const cells: NineSliceCell[] = [];

  // 1. Center fill (tiled across inner area)
  for (let y = innerStartY; y < innerEndY; y += th) {
    const h = Math.min(th, innerEndY - y);
    for (let x = innerStartX; x < innerEndX; x += tw) {
      const w = Math.min(tw, innerEndX - x);
      cells.push({ x, y, width: w, height: h, tileId: slots.fill, role: "fill" });
    }
  }

  // 2. Top & bottom edges (repeated horizontally between corners)
  for (let x = innerStartX; x < innerEndX; x += tw) {
    const w = Math.min(tw, innerEndX - x);
    if (topH > 0) {
      cells.push({ x, y: 0, width: w, height: topH, tileId: slots.top, role: "top" });
    }
    if (bottomH > 0) {
      cells.push({
        x,
        y: bh - bottomH,
        width: w,
        height: bottomH,
        tileId: slots.bottom,
        role: "bottom",
      });
    }
  }

  // 3. Left & right edges (repeated vertically between corners)
  for (let y = innerStartY; y < innerEndY; y += th) {
    const h = Math.min(th, innerEndY - y);
    if (leftW > 0) {
      cells.push({ x: 0, y, width: leftW, height: h, tileId: slots.left, role: "left" });
    }
    if (rightW > 0) {
      cells.push({
        x: bw - rightW,
        y,
        width: rightW,
        height: h,
        tileId: slots.right,
        role: "right",
      });
    }
  }

  // 4. Four corners
  if (leftW > 0 && topH > 0) {
    cells.push({ x: 0, y: 0, width: leftW, height: topH, tileId: slots.topLeft, role: "topLeft" });
  }
  if (rightW > 0 && topH > 0) {
    cells.push({
      x: bw - rightW,
      y: 0,
      width: rightW,
      height: topH,
      tileId: slots.topRight,
      role: "topRight",
    });
  }
  if (leftW > 0 && bottomH > 0) {
    cells.push({
      x: 0,
      y: bh - bottomH,
      width: leftW,
      height: bottomH,
      tileId: slots.bottomLeft,
      role: "bottomLeft",
    });
  }
  if (rightW > 0 && bottomH > 0) {
    cells.push({
      x: bw - rightW,
      y: bh - bottomH,
      width: rightW,
      height: bottomH,
      tileId: slots.bottomRight,
      role: "bottomRight",
    });
  }

  return cells;
}

// ---------------------------------------------------------------------------
// Text Wrapping, Paging (`---`), Typewriter Slicing & Reduced Motion
// ---------------------------------------------------------------------------

export interface DialoguePage {
  lines: string[];
  text: string;
  totalChars: number;
}

/**
 * Estimates maximum characters per line inside the box interior.
 * - In bitmap mode: exact integer `Math.floor(innerWidth / glyphWidth)`.
 * - In CSS mode: conservative monospace width estimate (`~0.62 * cssSize`).
 */
export function computeMaxCharsPerLine(viewportWidth: number, config: DialogueStyleConfig): number {
  const boxWidth = Math.max(16, viewportWidth - config.marginX * 2);
  const innerWidth = Math.max(8, boxWidth - config.padding.left - config.padding.right);
  if (config.font.mode === "bitmap") {
    return Math.max(1, Math.floor(innerWidth / Math.max(1, config.font.glyphWidth)));
  }
  const approxCharW = Math.max(4, Math.ceil(config.font.cssSize * 0.62));
  return Math.max(1, Math.floor(innerWidth / approxCharW));
}

/**
 * Word-wraps a single paragraph line to at most `maxCharsPerLine` characters.
 * Preserves short lines verbatim and hard-breaks single words longer than `maxCharsPerLine`.
 */
export function wrapDialogueLine(line: string, maxCharsPerLine: number): string[] {
  const limit = Math.max(1, Math.floor(maxCharsPerLine));
  const trimmedRight = line.replace(/\s+$/g, "");
  if (trimmedRight.length === 0) return [""];
  if (trimmedRight.length <= limit) return [trimmedRight];

  const out: string[] = [];
  const words = trimmedRight.split(/\s+/).filter((w) => w.length > 0);
  let current = "";

  for (const word of words) {
    if (current.length === 0) {
      if (word.length <= limit) {
        current = word;
      } else {
        let rest = word;
        while (rest.length > limit) {
          out.push(rest.slice(0, limit));
          rest = rest.slice(limit);
        }
        current = rest;
      }
      continue;
    }

    if (current.length + 1 + word.length <= limit) {
      current = `${current} ${word}`;
    } else {
      out.push(current);
      if (word.length <= limit) {
        current = word;
      } else {
        let rest = word;
        while (rest.length > limit) {
          out.push(rest.slice(0, limit));
          rest = rest.slice(limit);
        }
        current = rest;
      }
    }
  }

  if (current.length > 0) {
    out.push(current);
  }
  return out;
}

/**
 * Splits dialogue text on `---` separators (preserving the repo's existing page format),
 * auto-wraps each line to `maxCharsPerLine`, and chunks wrapped lines into pages of
 * `linesPerPage` lines each.
 */
export function paginateDialogueText(
  rawText: string,
  options: { maxCharsPerLine: number; linesPerPage: number },
): DialoguePage[] {
  const manualPages = splitDialoguePages(rawText);
  const maxLines = Math.max(1, Math.floor(options.linesPerPage));
  const result: DialoguePage[] = [];

  for (const rawPage of manualPages) {
    const rawLines = rawPage.replace(/\r\n/g, "\n").split("\n");
    const wrappedLines: string[] = [];
    for (const line of rawLines) {
      wrappedLines.push(...wrapDialogueLine(line, options.maxCharsPerLine));
    }

    for (let i = 0; i < wrappedLines.length; i += maxLines) {
      const slice = wrappedLines.slice(i, i + maxLines);
      const totalChars = slice.reduce((sum, l) => sum + l.length, 0);
      result.push({
        lines: slice,
        text: slice.join("\n"),
        totalChars,
      });
    }
  }

  return result;
}

/**
 * Slices a page's wrapped lines to display exactly `visibleChars` characters total,
 * keeping line breaks stable during typewriter reveal.
 */
export function sliceVisiblePageLines(lines: readonly string[], visibleChars: number): string[] {
  let remaining = Math.max(0, Math.floor(visibleChars));
  return lines.map((line) => {
    if (remaining <= 0) return "";
    if (remaining >= line.length) {
      remaining -= line.length;
      return line;
    }
    const partial = line.slice(0, remaining);
    remaining = 0;
    return partial;
  });
}

export interface DialogueRevealBehavior {
  instant: boolean;
  charsPerSecond: number;
  animateArrow: boolean;
}

export function getDialogueRevealBehavior(
  prefersReducedMotion: boolean,
  charsPerSecond: number,
): DialogueRevealBehavior {
  if (prefersReducedMotion) {
    return {
      instant: true,
      charsPerSecond: Number.POSITIVE_INFINITY,
      animateArrow: false,
    };
  }
  return {
    instant: false,
    charsPerSecond: Math.max(1, charsPerSecond),
    animateArrow: true,
  };
}

// ---------------------------------------------------------------------------
// Bitmap Font Glyph Mapping (ASCII + Windows-1252 / Latin-1 for GB Studio fonts)
// ---------------------------------------------------------------------------

const WIN1252_MAP: Readonly<Record<number, number>> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

/**
 * Maps a single character to its `(col, row)` glyph cell in a GB Studio-compatible
 * bitmap font sheet (16 columns starting at `firstCharCode`, typically `0x20`).
 */
export function mapCharToBitmapCell(
  char: string,
  columns: number,
  firstCharCode = 32,
): { col: number; row: number; index: number } {
  const cols = Math.max(1, Math.floor(columns));
  const rawCode = char.charCodeAt(0);
  const mappedCode = WIN1252_MAP[rawCode] ?? rawCode;
  let index = mappedCode - firstCharCode;
  if (index < 0 || index >= 224) {
    // Fall back to '?' (0x3F) when outside the 224-glyph Latin-1/Win-1252 range.
    index = Math.max(0, 0x3f - firstCharCode);
  }
  return {
    col: index % cols,
    row: Math.floor(index / cols),
    index,
  };
}
