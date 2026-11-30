import { describe, expect, it } from "vite-plus/test";
import {
  computeMaxCharsPerLine,
  computeNineSliceLayout,
  createDefaultDialogueStyleConfig,
  getDialogueRevealBehavior,
  mapCharToBitmapCell,
  paginateDialogueText,
  sliceVisiblePageLines,
  validateDialogueStyleConfig,
  wrapDialogueLine,
} from "./dialogue-schema";

describe("dialogue-schema", () => {
  describe("config validation", () => {
    it("accepts and round-trips the default dialogue config", () => {
      const defaults = createDefaultDialogueStyleConfig();
      const validated = validateDialogueStyleConfig(defaults);
      expect(validated).toEqual(defaults);
      expect(validated.tileset).toBe("../tilesets/gb-dialogue-ui.tsj");
      expect(validated.boxHeight).toBe(48);
      expect(validated.linesPerPage).toBe(3);
    });

    it("normalizes tileset paths and hex colors and fills defaults for omitted fields", () => {
      const validated = validateDialogueStyleConfig({
        version: 1,
        tileset: "gb-dialogue-ui",
        textColor: "#071821",
        backgroundColor: "#E0F8CF",
        boxHeight: 56,
        linesPerPage: 4,
        charsPerSecond: 60,
        arrow: { tileId: 9, endTileId: null },
      });
      expect(validated.tileset).toBe("../tilesets/gb-dialogue-ui.tsj");
      expect(validated.backgroundColor).toBe("#e0f8cf");
      expect(validated.boxHeight).toBe(56);
      expect(validated.linesPerPage).toBe(4);
      expect(validated.arrow.tileId).toBe(9);
      expect(validated.arrow.endTileId).toBeNull();
    });

    it("rejects invalid version, bad hex colors, out-of-range heights, and unknown font modes", () => {
      expect(() => validateDialogueStyleConfig("not-an-object")).toThrow();
      expect(() => validateDialogueStyleConfig({ version: 2 })).toThrow(/version/i);
      expect(() => validateDialogueStyleConfig({ textColor: "rgb(0,0,0)" })).toThrow(/hex color/i);
      expect(() => validateDialogueStyleConfig({ boxHeight: 12 })).toThrow(/boxHeight/i);
      expect(() => validateDialogueStyleConfig({ font: { mode: "canvas" } })).toThrow(
        /font\.mode/i,
      );
      expect(() => validateDialogueStyleConfig({ position: "middle" })).toThrow(/position/i);
    });
  });

  describe("computeNineSliceLayout", () => {
    const slots = createDefaultDialogueStyleConfig().slots;

    it("lays out an exact multiple 160x48 box using 8x8 tiles with integer coordinates", () => {
      const cells = computeNineSliceLayout(160, 48, 8, 8, slots);
      // 20 cols x 6 rows = 120 tiles total:
      // 4 corners + 18*2 horizontal edges + 4*2 vertical edges + 18*4 fill = 4 + 36 + 8 + 72 = 120
      expect(cells).toHaveLength(120);

      for (const cell of cells) {
        expect(Number.isInteger(cell.x)).toBe(true);
        expect(Number.isInteger(cell.y)).toBe(true);
        expect(Number.isInteger(cell.width)).toBe(true);
        expect(Number.isInteger(cell.height)).toBe(true);
      }

      expect(cells.filter((c) => c.role === "topLeft")).toEqual([
        { x: 0, y: 0, width: 8, height: 8, tileId: 0, role: "topLeft" },
      ]);
      expect(cells.filter((c) => c.role === "topRight")).toEqual([
        { x: 152, y: 0, width: 8, height: 8, tileId: 2, role: "topRight" },
      ]);
      expect(cells.filter((c) => c.role === "bottomLeft")).toEqual([
        { x: 0, y: 40, width: 8, height: 8, tileId: 6, role: "bottomLeft" },
      ]);
      expect(cells.filter((c) => c.role === "bottomRight")).toEqual([
        { x: 152, y: 40, width: 8, height: 8, tileId: 8, role: "bottomRight" },
      ]);
      expect(cells.filter((c) => c.role === "top")).toHaveLength(18);
      expect(cells.filter((c) => c.role === "bottom")).toHaveLength(18);
      expect(cells.filter((c) => c.role === "left")).toHaveLength(4);
      expect(cells.filter((c) => c.role === "right")).toHaveLength(4);
      expect(cells.filter((c) => c.role === "fill")).toHaveLength(72);
    });

    it("clips edge and fill remainders cleanly when box size is not a multiple of tile size", () => {
      // 28x20 with 8x8 tiles -> inner is 12x4 -> 2 horizontal chunks (8 + 4) x 1 vertical chunk (4)
      const cells = computeNineSliceLayout(28, 20, 8, 8, slots);
      const topEdges = cells.filter((c) => c.role === "top");
      expect(topEdges).toEqual([
        { x: 8, y: 0, width: 8, height: 8, tileId: 1, role: "top" },
        { x: 16, y: 0, width: 4, height: 8, tileId: 1, role: "top" },
      ]);
      const leftEdges = cells.filter((c) => c.role === "left");
      expect(leftEdges).toEqual([{ x: 0, y: 8, width: 8, height: 4, tileId: 3, role: "left" }]);
      const fillCells = cells.filter((c) => c.role === "fill");
      expect(fillCells).toEqual([
        { x: 8, y: 8, width: 8, height: 4, tileId: 4, role: "fill" },
        { x: 16, y: 8, width: 4, height: 4, tileId: 4, role: "fill" },
      ]);
    });
  });

  describe("paging, wrapping, and typewriter slicing", () => {
    it("computes exact 18 chars/line for default 160px GB viewport with 8px padding and 8px bitmap font", () => {
      const cfg = createDefaultDialogueStyleConfig();
      expect(computeMaxCharsPerLine(160, cfg)).toBe(18);
    });

    it("wraps long lines cleanly and hard-breaks oversized single words", () => {
      expect(wrapDialogueLine("Hello world from Belgium", 12)).toEqual([
        "Hello world",
        "from Belgium",
      ]);
      expect(wrapDialogueLine("Supercalifragilistic", 8)).toEqual(["Supercal", "ifragili", "stic"]);
    });

    it("splits on --- page separators, auto-wraps lines, and chunks to linesPerPage", () => {
      const raw =
        "Hi and welcome! My name is Jeroen and I love building fast web tools.\n---\nSecond page\nwith two lines.";
      const pages = paginateDialogueText(raw, { maxCharsPerLine: 18, linesPerPage: 3 });

      expect(pages.length).toBe(3);
      expect(pages[0].lines).toEqual([
        "Hi and welcome! My",
        "name is Jeroen and",
        "I love building",
      ]);
      expect(pages[1].lines).toEqual(["fast web tools."]);
      expect(pages[2].lines).toEqual(["Second page", "with two lines."]);
    });

    it("slices visible characters across lines stably during typewriter reveal", () => {
      const lines = ["Hello", "world!"];
      expect(sliceVisiblePageLines(lines, 0)).toEqual(["", ""]);
      expect(sliceVisiblePageLines(lines, 3)).toEqual(["Hel", ""]);
      expect(sliceVisiblePageLines(lines, 5)).toEqual(["Hello", ""]);
      expect(sliceVisiblePageLines(lines, 8)).toEqual(["Hello", "wor"]);
      expect(sliceVisiblePageLines(lines, 20)).toEqual(["Hello", "world!"]);
    });
  });

  describe("reduced motion & bitmap font mapping", () => {
    it("switches to instant page reveal and disables arrow bobbing under prefers-reduced-motion", () => {
      expect(getDialogueRevealBehavior(false, 45)).toEqual({
        instant: false,
        charsPerSecond: 45,
        animateArrow: true,
      });
      expect(getDialogueRevealBehavior(true, 45)).toEqual({
        instant: true,
        charsPerSecond: Number.POSITIVE_INFINITY,
        animateArrow: false,
      });
    });

    it("maps ASCII, accented Latin-1 (é), and Windows-1252 punctuation to GB Studio font cells", () => {
      expect(mapCharToBitmapCell(" ", 16, 32)).toEqual({ col: 0, row: 0, index: 0 });
      expect(mapCharToBitmapCell("A", 16, 32)).toEqual({ col: 1, row: 2, index: 33 });
      // é = 0xE9 -> 0xE9 - 0x20 = 201 -> row 12, col 9
      expect(mapCharToBitmapCell("é", 16, 32)).toEqual({ col: 9, row: 12, index: 201 });
      // Right single quote ’ (U+2019) -> Win-1252 0x92 -> index 114 -> row 7, col 2
      expect(mapCharToBitmapCell("’", 16, 32)).toEqual({ col: 2, row: 7, index: 114 });
    });
  });
});
