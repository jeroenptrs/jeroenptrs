import { describe, expect, it } from "vite-plus/test";
import { pickPixelRatio } from "../../engine";
import {
  GAMEBOY_BASE_ASPECT,
  GAMEBOY_NATIVE_HEIGHT,
  GAMEBOY_NATIVE_WIDTH,
  computeGameBoyLayout,
} from "./gameboy-layout";

describe("computeGameBoyLayout", () => {
  it("sizes the screen cavity to exact integer Viewport dimensions (0px gap) across 360..1440px widths", () => {
    const cases = [
      // [label, availW, availH, expectedScale]
      ["360x800", 352, 640, 2],
      ["390x844", 382, 675, 2],
      ["420x900", 404, 720, 2],
      ["700x1024", 668, 891, 2],
      ["900x730", 868, 597, 2],
      ["1280x800", 1248, 667, 2],
      ["1440x900", 1408, 767, 2],
    ] as const;

    for (const [, availW, availH, expectedScale] of cases) {
      const layout = computeGameBoyLayout({
        availableWidth: availW,
        availableHeight: availH,
        devicePixelRatio: 1,
      });

      expect(layout.shellWidth).toBeLessThanOrEqual(availW);
      expect(layout.shellHeight).toBeLessThanOrEqual(availH);
      expect(layout.shellWidth / layout.shellHeight).toBeCloseTo(GAMEBOY_BASE_ASPECT, 2);

      const ratio = pickPixelRatio({
        availableWidth: layout.screenSlotWidth,
        availableHeight: layout.screenSlotHeight,
        nativeWidth: GAMEBOY_NATIVE_WIDTH,
        nativeHeight: GAMEBOY_NATIVE_HEIGHT,
        devicePixelRatio: 1,
        maxScale: 3,
      });
      expect(ratio.scale).toBe(expectedScale);
      expect(layout.screenScale).toBe(expectedScale);
      // Cavity matches exact integer Viewport size with 0px dark gap
      expect(layout.screenSlotWidth).toBe(GAMEBOY_NATIVE_WIDTH * ratio.scale);
      expect(layout.screenSlotHeight).toBe(GAMEBOY_NATIVE_HEIGHT * ratio.scale);
      expect(layout.bezelWidth).toBeGreaterThanOrEqual(layout.screenSlotWidth + 8);
    }
  });

  it("matches pickPixelRatio with 0px gap on high-DPI (dpr=2) screens too", () => {
    const layout = computeGameBoyLayout({
      availableWidth: 1408,
      availableHeight: 767,
      devicePixelRatio: 2,
    });

    const ratio = pickPixelRatio({
      availableWidth: layout.screenSlotWidth,
      availableHeight: layout.screenSlotHeight,
      nativeWidth: GAMEBOY_NATIVE_WIDTH,
      nativeHeight: GAMEBOY_NATIVE_HEIGHT,
      devicePixelRatio: 2,
      maxScale: 3,
    });
    expect(layout.screenSlotWidth).toBe(Math.round(GAMEBOY_NATIVE_WIDTH * ratio.scale));
    expect(layout.screenSlotHeight).toBe(Math.round(GAMEBOY_NATIVE_HEIGHT * ratio.scale));
  });

  it("scales up to 3x screen on tall desktop displays with 0px gap", () => {
    const layout = computeGameBoyLayout({
      availableWidth: 1888,
      availableHeight: 970,
      devicePixelRatio: 1,
    });

    expect(layout.screenScale).toBe(3);
    expect(layout.screenSlotWidth).toBe(480);
    expect(layout.screenSlotHeight).toBe(432);
    expect(layout.shellHeight).toBeLessThanOrEqual(970);
  });

  it("gracefully fits short viewports and narrow 320px phones without clipping or gap", () => {
    const shortDesktop = computeGameBoyLayout({
      availableWidth: 768,
      availableHeight: 460,
    });
    expect(shortDesktop.shellHeight).toBeLessThanOrEqual(460);
    expect(shortDesktop.screenSlotWidth).toBe(GAMEBOY_NATIVE_WIDTH * shortDesktop.screenScale);
    expect(shortDesktop.screenSlotHeight).toBe(GAMEBOY_NATIVE_HEIGHT * shortDesktop.screenScale);

    const tinyPhone = computeGameBoyLayout({
      availableWidth: 308,
      availableHeight: 454,
    });
    expect(tinyPhone.shellWidth).toBeLessThanOrEqual(308);
    expect(tinyPhone.shellHeight).toBeLessThanOrEqual(454);
    expect(tinyPhone.screenSlotWidth).toBe(GAMEBOY_NATIVE_WIDTH * tinyPhone.screenScale);
    expect(tinyPhone.screenSlotHeight).toBe(GAMEBOY_NATIVE_HEIGHT * tinyPhone.screenScale);
  });
});
