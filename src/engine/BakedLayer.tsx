import { useRef, type CSSProperties } from "react";
import { LOOP_ORDER, useGameLoop } from "./loop";

export interface BakedChunk {
  /** Top-left world coordinate of this chunk in native pixels. */
  x: number;
  y: number;
  /** Chunk size in native pixels. */
  width: number;
  height: number;
  /** Image URL for this chunk (or horizontal frame strip when `animation` is set). */
  src: string;
}

export interface BakedLayerAnimation {
  /** Number of animation frames arranged horizontally in each chunk image. */
  frames: number;
  /** Duration of one frame in milliseconds (shared clock phase). */
  clockMs: number;
}

export interface BakedLayerProps {
  /** Single baked image URL (for maps that fit in one image). */
  src?: string;
  /** Native pixel width of the layer when using a single `src`. */
  width?: number;
  /** Native pixel height of the layer when using a single `src`. */
  height?: number;
  /** Chunked baked images for large maps. Takes precedence over `src` when provided. */
  chunks?: readonly BakedChunk[];
  /** Optional layer name surfaced on `data-layer`. */
  name?: string;
  /** Stacking order inside `<Camera>`. */
  z?: number;
  /** Layer opacity (0..1). Defaults to 1. */
  opacity?: number;
  /**
   * Optional horizontal strip animation stepped by a shared clock via
   * `background-position` (no React state updates per frame).
   */
  animation?: BakedLayerAnimation;
}

const IMAGE_STYLE: CSSProperties = {
  position: "absolute",
  display: "block",
  maxWidth: "none",
  imageRendering: "pixelated",
  pointerEvents: "none",
  userSelect: "none",
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function AnimatedBakedChunk({
  chunk,
  frames,
  clockMs,
}: {
  chunk: BakedChunk;
  frames: number;
  clockMs: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastFrame = useRef(-1);

  useGameLoop(
    (_dt, time) => {
      const node = ref.current;
      if (!node) return;
      const frame = prefersReducedMotion() ? 0 : Math.floor(time / clockMs) % frames;
      if (frame === lastFrame.current) return;
      lastFrame.current = frame;
      node.style.backgroundPosition = `${-frame * chunk.width}px 0px`;
    },
    { order: LOOP_ORDER.sprites, enabled: frames > 1 && clockMs > 0 },
  );

  return (
    <div
      ref={ref}
      data-engine="baked-chunk"
      style={{
        position: "absolute",
        left: chunk.x,
        top: chunk.y,
        width: chunk.width,
        height: chunk.height,
        backgroundImage: `url(${JSON.stringify(chunk.src)})`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${chunk.width * frames}px ${chunk.height}px`,
        backgroundPosition: "0px 0px",
        imageRendering: "pixelated",
        pointerEvents: "none",
      }}
    />
  );
}

/**
 * Draws one pre-baked static tile layer inside `<Camera>` using one (or a few
 * chunked) `image-rendering: pixelated` images instead of thousands of tile DOM nodes.
 */
export function BakedLayer(props: BakedLayerProps) {
  const { src, width = 0, height = 0, chunks, name, z = 0, opacity = 1, animation } = props;

  const resolvedChunks: readonly BakedChunk[] =
    chunks && chunks.length > 0
      ? chunks
      : src && width > 0 && height > 0
        ? [{ x: 0, y: 0, width, height, src }]
        : [];

  const isAnimated = Boolean(animation && animation.frames > 1 && animation.clockMs > 0);

  return (
    <div
      data-engine="baked-layer"
      data-layer={name}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: z,
        opacity,
        pointerEvents: "none",
      }}
    >
      {resolvedChunks.map((chunk) =>
        isAnimated && animation ? (
          <AnimatedBakedChunk
            key={`${chunk.x},${chunk.y}`}
            chunk={chunk}
            frames={animation.frames}
            clockMs={animation.clockMs}
          />
        ) : (
          <img
            key={`${chunk.x},${chunk.y}`}
            data-engine="baked-chunk"
            src={chunk.src}
            alt=""
            width={chunk.width}
            height={chunk.height}
            decoding="async"
            draggable={false}
            style={{
              ...IMAGE_STYLE,
              left: chunk.x,
              top: chunk.y,
              width: chunk.width,
              height: chunk.height,
            }}
          />
        ),
      )}
    </div>
  );
}
