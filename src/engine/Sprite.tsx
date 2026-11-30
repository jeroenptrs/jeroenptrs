import { useRef, type CSSProperties } from "react";
import { LOOP_ORDER, useGameLoop } from "./loop";
import { snap } from "./math";
import { useViewport } from "./Viewport";

export interface SpriteState {
  /** The top-left corner in native pixels, in world coordinates. */
  x: number;
  y: number;
  /** The index of the frame in the sheet. Frames count in row-major order. */
  frame?: number;
  /** Mirrors the sprite horizontally (useful for 6-frame GB Studio sheets). */
  flipX?: boolean;
}

export interface SpriteProps {
  /** The URL of the sprite sheet. */
  sheet: string;
  /** The size of one frame in native pixels. */
  width: number;
  height: number;
  /** The number of frames per row in the sheet. Defaults to 1. */
  columns?: number;
  /** Gap around the outer edge of the sprite sheet. Defaults to 0. */
  margin?: number;
  /** Gap between adjacent frames in the sprite sheet. Defaults to 0. */
  spacing?: number;
  /** The position and frame of a sprite that does not move every frame. */
  x?: number;
  y?: number;
  frame?: number;
  flipX?: boolean;
  /**
   * Returns the position and frame of a sprite that moves. The sprite calls
   * this function every frame and writes the result to the DOM directly. When
   * you pass `track`, the sprite ignores `x`, `y`, and `frame`.
   */
  track?: () => SpriteState;
  /**
   * The stacking order inside the layer. By default the sprite uses the y
   * position of its bottom edge, so a sprite lower on the screen covers a
   * sprite higher on the screen.
   */
  z?: number;
  /** A text alternative for a sprite that carries meaning. */
  label?: string;
  className?: string;
}

const SPRITE_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  backgroundRepeat: "no-repeat",
  imageRendering: "pixelated",
};

/** Draws one frame of a sprite sheet at a position in the world. */
export function Sprite(props: SpriteProps) {
  const {
    sheet,
    width,
    height,
    columns = 1,
    margin = 0,
    spacing = 0,
    track,
    z,
    label,
    className,
  } = props;
  const { devicePixels } = useViewport();
  const element = useRef<HTMLDivElement>(null);
  const applied = useRef("");

  const styleFor = (state: SpriteState) => {
    const x = snap(state.x, devicePixels);
    const y = snap(state.y, devicePixels);
    const frame = state.frame ?? 0;
    const col = frame % columns;
    const row = Math.floor(frame / columns);
    const srcX = margin + col * (width + spacing);
    const srcY = margin + row * (height + spacing);
    const transform = state.flipX
      ? `translate3d(${x}px, ${y}px, 0) scaleX(-1)`
      : `translate3d(${x}px, ${y}px, 0)`;
    return {
      transform,
      backgroundPosition: `${-srcX}px ${-srcY}px`,
      zIndex: z ?? Math.round(state.y + height),
    };
  };

  const current = (): SpriteState =>
    track === undefined
      ? { x: props.x ?? 0, y: props.y ?? 0, frame: props.frame, flipX: props.flipX }
      : track();

  useGameLoop(
    () => {
      const node = element.current;
      if (node === null) return;
      const next = styleFor(current());
      const signature = `${next.transform}|${next.backgroundPosition}|${next.zIndex}`;
      // Most frames change nothing. Skip the DOM write for those frames.
      if (signature === applied.current) return;
      applied.current = signature;
      node.style.transform = next.transform;
      node.style.backgroundPosition = next.backgroundPosition;
      node.style.zIndex = String(next.zIndex);
    },
    { order: LOOP_ORDER.sprites, enabled: track !== undefined },
  );

  return (
    <div
      ref={element}
      data-engine="sprite"
      className={className}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      style={{
        ...SPRITE_STYLE,
        width,
        height,
        backgroundImage: `url(${JSON.stringify(sheet)})`,
        ...styleFor(current()),
      }}
    />
  );
}
