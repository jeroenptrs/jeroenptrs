import { pickPixelRatio } from "../../engine";

/**
 * Pure single-scale sizing math for the Game Boy shell on `/resume`.
 *
 * Physical DMG proportions are 90mm × 148mm (aspect ratio ≈ 0.6081).
 * The canonical 1.0× shell coordinate system is 376 × 618 (ratio 0.6084).
 *
 * One uniform fit scale (`scale`) scales the shell, bezel, D-pad, angled A/B
 * buttons, Select/Start pills, typography, and speaker grille together from
 * `(availableWidth, availableHeight)`. Inside the grey bezel, the recessed
 * screen cavity is sized to the **exact** integer-pixel-snapped `<Viewport>`
 * dimensions from `pickPixelRatio`, centered cleanly in the bezel so there is
 * never a dark border gap around the 160×144 framebuffer at any width.
 */

export const GAMEBOY_NATIVE_WIDTH = 160;
export const GAMEBOY_NATIVE_HEIGHT = 144;

export const GAMEBOY_BASE_WIDTH = 376;
export const GAMEBOY_BASE_HEIGHT = 618;
export const GAMEBOY_BASE_ASPECT = GAMEBOY_BASE_WIDTH / GAMEBOY_BASE_HEIGHT;

export const GAMEBOY_BASE_OUTER_PAD_X = 8;
export const GAMEBOY_BASE_BEZEL_PAD_X = 20;
export const GAMEBOY_BASE_SCREEN_WIDTH =
  GAMEBOY_BASE_WIDTH - 2 * (GAMEBOY_BASE_OUTER_PAD_X + GAMEBOY_BASE_BEZEL_PAD_X); // 320
export const GAMEBOY_BASE_SCREEN_HEIGHT = 288;

const MIN_SCALE = 0.55;
const MAX_2X_SCALE = 1.1;
const MIN_3X_HEIGHT = 936;
const MAX_3X_SCALE = 1.5;

export interface GameBoyLayoutInput {
  /** Available width for the Game Boy shell inside its stage container (CSS px). */
  availableWidth: number;
  /** Available height for the Game Boy shell inside its stage container (CSS px). */
  availableHeight: number;
  /** Display pixel ratio used by `<Viewport>` / `pickPixelRatio`. Defaults to 1. */
  devicePixelRatio?: number;
  /** Maximum integer CSS scale for `<Viewport>`. Defaults to 3. */
  maxScreenScale?: number;
}

export interface GameBoyLayout {
  /** Single uniform scale applied to all shell geometry. */
  scale: number;
  /** Total outer width of the Game Boy shell in CSS pixels. */
  shellWidth: number;
  /** Total outer height of the Game Boy shell in CSS pixels. */
  shellHeight: number;
  /** Horizontal outer padding between body edge and screen bezel. */
  outerPadX: number;
  /** Horizontal inner padding inside the grey bezel around the exact screen cavity. */
  bezelPadX: number;
  /** Width of the grey bezel lens shield. */
  bezelWidth: number;
  /** Exact width of the recessed screen cavity (matches `<Viewport>` CSS width). */
  screenSlotWidth: number;
  /** Exact height of the recessed screen cavity (matches `<Viewport>` CSS height). */
  screenSlotHeight: number;
  /** CSS scale factor selected for the 160×144 framebuffer. */
  screenScale: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes one unified fit scale and exact pixel dimensions for the Game Boy
 * shell from `(availableWidth, availableHeight)`.
 *
 * The grey bezel spans `bezelWidth`, while the dark screen cavity inside it is
 * sized to the exact integer-pixel-snapped `<Viewport>` size (`160 * screenScale`
 * × `144 * screenScale`) and centered inside the grey bezel — eliminating dark
 * border gaps at every viewport width while keeping pixels razor sharp.
 */
export function computeGameBoyLayout(input: GameBoyLayoutInput): GameBoyLayout {
  const availableWidth = Math.max(220, input.availableWidth);
  const availableHeight = Math.max(300, input.availableHeight);
  const dpr = input.devicePixelRatio && input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  const maxScreenScale = input.maxScreenScale ?? 3;

  const maxScale =
    availableHeight >= MIN_3X_HEIGHT && availableWidth >= GAMEBOY_BASE_WIDTH * 1.5
      ? MAX_3X_SCALE
      : MAX_2X_SCALE;

  const rawScale = Math.min(
    availableWidth / GAMEBOY_BASE_WIDTH,
    availableHeight / GAMEBOY_BASE_HEIGHT,
    maxScale,
  );
  const scale = clamp(rawScale, MIN_SCALE, maxScale);

  const shellWidth = Math.floor(GAMEBOY_BASE_WIDTH * scale);
  const shellHeight = Math.floor(GAMEBOY_BASE_HEIGHT * scale);

  // Outer plastic margin scales gently, tightening slightly on narrow shells
  // (344..375px) so a 320×288 (2×) integer screen fits inside the grey bezel.
  let outerPadX = Math.max(
    4,
    Math.min(GAMEBOY_BASE_OUTER_PAD_X, Math.round(GAMEBOY_BASE_OUTER_PAD_X * scale)),
  );
  let bezelWidth = shellWidth - outerPadX * 2;
  const minBezelPadX = shellWidth >= 344 ? 8 : 6;
  const min2xWidth = GAMEBOY_NATIVE_WIDTH * 2;
  const min2xHeight = GAMEBOY_NATIVE_HEIGHT * 2;

  if (shellWidth >= 344 && bezelWidth - minBezelPadX * 2 < min2xWidth) {
    outerPadX = Math.max(4, Math.floor((shellWidth - min2xWidth) * 0.25));
    bezelWidth = shellWidth - outerPadX * 2;
  }

  const maxInnerWidth = Math.max(GAMEBOY_NATIVE_WIDTH, bezelWidth - minBezelPadX * 2);
  let maxInnerHeight = Math.max(
    GAMEBOY_NATIVE_HEIGHT,
    Math.round(GAMEBOY_BASE_SCREEN_HEIGHT * scale),
  );
  // Preserve 2× vertical room (288px) on compact 360px/900×730 shells where
  // 288px still leaves ample room (> 200px) for the controls deck below.
  if (maxInnerWidth >= min2xWidth && maxInnerHeight < min2xHeight && shellHeight >= 560) {
    maxInnerHeight = min2xHeight;
  }

  // Pick the exact same device-pixel-snapped scale `<Viewport>` will select,
  // then size the recessed cavity to match it with 0px dark gap.
  const ratio = pickPixelRatio({
    availableWidth: maxInnerWidth,
    availableHeight: maxInnerHeight,
    nativeWidth: GAMEBOY_NATIVE_WIDTH,
    nativeHeight: GAMEBOY_NATIVE_HEIGHT,
    devicePixelRatio: dpr,
    maxScale: maxScreenScale,
  });

  const screenSlotWidth = Math.round(GAMEBOY_NATIVE_WIDTH * ratio.scale);
  const screenSlotHeight = Math.round(GAMEBOY_NATIVE_HEIGHT * ratio.scale);
  const bezelPadX = Math.max(4, Math.floor((bezelWidth - screenSlotWidth) / 2));

  return {
    scale,
    shellWidth,
    shellHeight,
    outerPadX,
    bezelPadX,
    bezelWidth,
    screenSlotWidth,
    screenSlotHeight,
    screenScale: ratio.scale,
  };
}
