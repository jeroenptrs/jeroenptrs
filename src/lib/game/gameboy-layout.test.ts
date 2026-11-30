import { describe, expect, it } from "vite-plus/test";
import { pickPixelRatio } from "../../engine";
import {
  GAMEBOY_BASE_ASPECT,
  GAMEBOY_NATIVE_HEIGHT,
  GAMEBOY_NATIVE_WIDTH,
  computeGameBoyLayout,
} from "./gameboy-layout";

describe("computeGameBoyLayout", () => {
  it("fits the full DMG shell above the fold at 900x730 desktop with exact 2x screen", () => {
    const layout = computeGameBoyLayout({
      availableWidth: 868,
      availableHeight: 624,
    });

    expect(layout.shellWidth).toBeLessThanOrEqual(868);
    expect(layout.shellHeight).toBeLessThanOrEqual(624);
    expect(layout.shellWidth / layout.shellHeight).toBeCloseTo(GAMEBOY_BASE_ASPECT, 2);

    const ratio = pickPixelRatio({
      availableWidth: layout.screenSlotWidth,
      availableHeight: layout.screenSlotHeight,
      nativeWidth: GAMEBOY_NATIVE_WIDTH,
      nativeHeight: GAMEBOY_NATIVE_HEIGHT,
      devicePixelRatio: 1,
      maxScale: 3,
    });
    expect(ratio.scale).toBe(2);
    expect(layout.screenSlotWidth).toBeGreaterThanOrEqual(320);
    expect(layout.screenSlotHeight).toBeGreaterThanOrEqual(288);
  });

  it("scales smoothly at 1024x768 and 1440x900 without oversized empty screen margins", () => {
    for (const [availW, availH] of [
      [992, 662],
      [1408, 794],
    ] as const) {
      const layout = computeGameBoyLayout({
        availableWidth: availW,
        availableHeight: availH,
      });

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
      expect(ratio.scale).toBe(2);
      expect(layout.screenSlotWidth - 320).toBeLessThanOrEqual(42);
    }
  });

  it("scales up to 3x screen on tall desktop displays", () => {
    const layout = computeGameBoyLayout({
      availableWidth: 1888,
      availableHeight: 970,
    });

    const ratio = pickPixelRatio({
      availableWidth: layout.screenSlotWidth,
      availableHeight: layout.screenSlotHeight,
      nativeWidth: GAMEBOY_NATIVE_WIDTH,
      nativeHeight: GAMEBOY_NATIVE_HEIGHT,
      devicePixelRatio: 1,
      maxScale: 3,
    });
    expect(ratio.scale).toBe(3);
    expect(layout.shellHeight).toBeLessThanOrEqual(970);
  });

  it("fits 390x844 mobile cleanly (~95% width, <=80% height) while keeping 2x screen", () => {
    const layout = computeGameBoyLayout({
      availableWidth: 376,
      availableHeight: 675,
    });

    expect(layout.shellWidth).toBeGreaterThanOrEqual(370);
    expect(layout.shellWidth).toBeLessThanOrEqual(376);
    expect(layout.shellHeight).toBeLessThanOrEqual(675);
    expect(layout.shellWidth / layout.shellHeight).toBeCloseTo(GAMEBOY_BASE_ASPECT, 2);

    const ratio = pickPixelRatio({
      availableWidth: layout.screenSlotWidth,
      availableHeight: layout.screenSlotHeight,
      nativeWidth: GAMEBOY_NATIVE_WIDTH,
      nativeHeight: GAMEBOY_NATIVE_HEIGHT,
      devicePixelRatio: 1,
      maxScale: 3,
    });
    expect(ratio.scale).toBe(2);
  });

  it("gracefully fits short viewports and narrow 320px phones without clipping", () => {
    const shortDesktop = computeGameBoyLayout({
      availableWidth: 768,
      availableHeight: 460,
    });
    expect(shortDesktop.shellHeight).toBeLessThanOrEqual(460);
    expect(shortDesktop.shellWidth / shortDesktop.shellHeight).toBeCloseTo(GAMEBOY_BASE_ASPECT, 2);

    const tinyPhone = computeGameBoyLayout({
      availableWidth: 308,
      availableHeight: 454,
    });
    expect(tinyPhone.shellWidth).toBeLessThanOrEqual(308);
    expect(tinyPhone.shellHeight).toBeLessThanOrEqual(454);
    expect(tinyPhone.screenSlotWidth).toBeGreaterThanOrEqual(GAMEBOY_NATIVE_WIDTH);
  });
});
