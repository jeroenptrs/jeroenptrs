/**
 * Pure single-scale sizing math for the DMG-01 Game Boy shell on `/resume`.
 *
 * Physical DMG-01 dimensions are 90mm × 148mm (aspect ratio ≈ 0.6081).
 * The canonical 1.0× shell coordinate system is 376 × 618 (ratio 0.6084),
 * which gives a 320 × 288 screen cavity (exact 2× of native 160 × 144)
 * with 8px outer body margin and 20px left/right bezel frame (room for the
 * classic red BATT LED + label).
 *
 * One single fit scale (`scale`) scales the entire handheld body, bezel,
 * D-pad, angled A/B buttons, Select/Start pills, typography, and speaker
 * grille together from available width/height (no mobile/desktop layout fork),
 * while `<Viewport>` renders untransformed inside the centered screen cavity
 * at an exact integer device-pixel scale.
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
const MAX_2X_SCALE = 1.12;
const MIN_3X_HEIGHT = 936;
const MAX_3X_SCALE = 1.5;

export interface GameBoyLayoutInput {
  /** Available width for the Game Boy shell inside its stage container (CSS px). */
  availableWidth: number;
  /** Available height for the Game Boy shell inside its stage container (CSS px). */
  availableHeight: number;
}

export interface GameBoyLayout {
  /** Single uniform scale applied to all DMG shell geometry. */
  scale: number;
  /** Total outer width of the Game Boy shell in CSS pixels. */
  shellWidth: number;
  /** Total outer height of the Game Boy shell in CSS pixels. */
  shellHeight: number;
  /** Horizontal outer padding between body edge and screen bezel. */
  outerPadX: number;
  /** Horizontal inner padding inside the grey bezel around the screen cavity. */
  bezelPadX: number;
  /** Width of the grey bezel lens shield. */
  bezelWidth: number;
  /** Width of the recessed dark screen cavity holding `<Viewport>`. */
  screenSlotWidth: number;
  /** Height of the recessed dark screen cavity holding `<Viewport>`. */
  screenSlotHeight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes one unified fit scale and exact pixel dimensions for the DMG-01
 * Game Boy shell from `(availableWidth, availableHeight)`.
 *
 * Uses one layout at every viewport size — never forks into separate mobile
 * vs desktop layouts — so the entire handheld (including Select/Start and the
 * speaker grille) always fits with zero clipping while keeping authentic
 * ~90:148 proportions and crisp integer `<Viewport>` scaling.
 */
export function computeGameBoyLayout(input: GameBoyLayoutInput): GameBoyLayout {
  const availableWidth = Math.max(220, input.availableWidth);
  const availableHeight = Math.max(300, input.availableHeight);

  // Cap at 1.12× when the stage cannot fit a 3× (480×432) screen so the 2×
  // (320×288) image never floats in huge empty margins; allow up to 1.5× on
  // tall monitors where 3× fits cleanly.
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

  let outerPadX = Math.max(4, Math.round(GAMEBOY_BASE_OUTER_PAD_X * scale));
  let bezelPadX = Math.max(8, Math.round(GAMEBOY_BASE_BEZEL_PAD_X * scale));
  let bezelWidth = shellWidth - outerPadX * 2;
  let screenSlotWidth = bezelWidth - bezelPadX * 2;
  let screenSlotHeight = Math.round(GAMEBOY_BASE_SCREEN_HEIGHT * scale);

  // Purely geometric preservation: if the shell is at least 344px wide (e.g. a
  // 360px–375px phone) and standard bezel padding would dip just below 320px,
  // tighten horizontal bezel margins slightly so 2× (320×288) stays intact.
  const min2xWidth = GAMEBOY_NATIVE_WIDTH * 2;
  const min2xHeight = GAMEBOY_NATIVE_HEIGHT * 2;
  if (shellWidth >= 344 && screenSlotWidth < min2xWidth) {
    const spare = shellWidth - min2xWidth;
    outerPadX = Math.max(4, Math.min(GAMEBOY_BASE_OUTER_PAD_X, Math.floor(spare * 0.25)));
    bezelWidth = shellWidth - outerPadX * 2;
    bezelPadX = Math.max(6, Math.floor((bezelWidth - min2xWidth) / 2));
    screenSlotWidth = bezelWidth - bezelPadX * 2;
    if (screenSlotHeight < min2xHeight && shellHeight >= 565) {
      screenSlotHeight = min2xHeight;
    }
  }

  screenSlotWidth = Math.max(GAMEBOY_NATIVE_WIDTH, screenSlotWidth);
  screenSlotHeight = Math.max(GAMEBOY_NATIVE_HEIGHT, screenSlotHeight);

  return {
    scale,
    shellWidth,
    shellHeight,
    outerPadX,
    bezelPadX,
    bezelWidth,
    screenSlotWidth,
    screenSlotHeight,
  };
}
