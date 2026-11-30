import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useViewport } from "../../engine";
import {
  computeMaxCharsPerLine,
  computeNineSliceLayout,
  getDialogueRevealBehavior,
  mapCharToBitmapCell,
  paginateDialogueText,
  sliceVisiblePageLines,
  type DialogueStyleConfig,
} from "../../lib/game/dialogue-schema";
import type { SpriteRecord, TilesetRecord } from "../../lib/game/tiled-schema";

export interface DialogueOverlayHandle {
  /** Skips typewriter to full page, advances to next page, or closes on the final page. */
  advance: () => void;
  /** Replays typewriter from the first page. */
  replay: () => void;
}

export interface DialogueOverlaySnapshot {
  pageIndex: number;
  totalPages: number;
  revealed: boolean;
  visibleChars: number;
  totalChars: number;
  reducedMotion: boolean;
}

export interface DialogueOverlayProps {
  text: string;
  speaker?: string;
  config: DialogueStyleConfig;
  tileset: TilesetRecord | null;
  bitmapFontUrl: string | null;
  arrowSprite?: SpriteRecord | null;
  /** Optional explicit reduced-motion override (e.g. CMS preview toggle). */
  reducedMotionOverride?: boolean;
  /** Called when advancing past the final revealed page. */
  onClose?: () => void;
  /** Optional listener notified whenever page/reveal progress updates. */
  onStateChange?: (snapshot: DialogueOverlaySnapshot) => void;
  /** Optional imperative handle so keyboard/D-pad handlers can call `advance()` / `replay()`. */
  controlRef?: React.RefObject<DialogueOverlayHandle | null>;
}

const DEFAULT_BITMAP_INK = "#071821";

function usePrefersReducedMotion(override?: boolean): boolean {
  const [mediaMatches, setMediaMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setMediaMatches(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setMediaMatches(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return override !== undefined ? override : mediaMatches;
}

function tileSourceRect(tileset: TilesetRecord, tileId: number) {
  const ts = tileset.tileset;
  const cols = Math.max(1, ts.columns);
  const clamped = Math.max(0, Math.min(tileId, Math.max(0, ts.tilecount - 1)));
  const col = clamped % cols;
  const row = Math.floor(clamped / cols);
  return {
    srcX: ts.margin + col * (ts.tilewidth + ts.spacing),
    srcY: ts.margin + row * (ts.tileheight + ts.spacing),
    tileW: ts.tilewidth,
    tileH: ts.tileheight,
    imgW: ts.imagewidth,
    imgH: ts.imageheight,
  };
}

function spriteFrameSourceRect(sprite: SpriteRecord, frame: number) {
  const sp = sprite.sprite;
  const cols = Math.max(1, sp.columns);
  const clamped = Math.max(0, frame);
  const col = clamped % cols;
  const row = Math.floor(clamped / cols);
  return {
    srcX: sp.margin + col * (sp.frameWidth + sp.spacing),
    srcY: sp.margin + row * (sp.frameHeight + sp.spacing),
    frameW: sp.frameWidth,
    frameH: sp.frameHeight,
    imgW: sp.imageWidth,
    imgH: sp.imageHeight,
  };
}

/**
 * Pure HTML/CSS/React DOM dialogue overlay rendered inside `<Viewport>` at native
 * resolution (e.g. 160x144) so every tile, bitmap glyph, and indicator scales at
 * exact integer device pixels with `image-rendering: pixelated`.
 */
export function DialogueOverlay({
  text,
  speaker,
  config,
  tileset,
  bitmapFontUrl,
  arrowSprite = null,
  reducedMotionOverride,
  onClose,
  onStateChange,
  controlRef,
}: DialogueOverlayProps) {
  const viewport = useViewport();
  const reducedMotion = usePrefersReducedMotion(reducedMotionOverride);
  const behavior = useMemo(
    () => getDialogueRevealBehavior(reducedMotion, config.charsPerSecond),
    [config.charsPerSecond, reducedMotion],
  );

  const boxWidth = Math.max(16, Math.floor(viewport.width - config.marginX * 2));
  const boxHeight = Math.max(16, Math.min(viewport.height, Math.floor(config.boxHeight)));

  const maxCharsPerLine = useMemo(
    () => computeMaxCharsPerLine(viewport.width, config),
    [config, viewport.width],
  );

  const pages = useMemo(
    () =>
      paginateDialogueText(text, {
        maxCharsPerLine,
        linesPerPage: config.linesPerPage,
      }),
    [config.linesPerPage, maxCharsPerLine, text],
  );

  const [pageIndex, setPageIndex] = useState(0);
  const [replayNonce, setReplayNonce] = useState(0);

  // Reset to page 0 whenever the dialogue source text changes.
  useEffect(() => {
    setPageIndex(0);
  }, [text]);

  const safePageIndex = pages.length === 0 ? 0 : Math.min(pageIndex, pages.length - 1);
  const currentPage = pages[safePageIndex] ?? { lines: [""], text: "", totalChars: 0 };

  const [visibleChars, setVisibleChars] = useState<number>(() =>
    behavior.instant ? currentPage.totalChars : 0,
  );

  // Drive typewriter reveal using rAF wall-clock time; instant under prefers-reduced-motion.
  useEffect(() => {
    const target = currentPage.totalChars;
    if (behavior.instant || target === 0) {
      setVisibleChars(target);
      return;
    }

    setVisibleChars(0);
    let rafId = 0;
    let startedAt: number | null = null;
    let cancelled = false;

    const tick = (now: number) => {
      if (cancelled) return;
      if (startedAt === null) {
        startedAt = now;
      }
      const elapsedSec = Math.max(0, (now - startedAt) / 1000);
      // Show at least 1 character on the first reveal frame so it feels responsive.
      const nextCount = Math.min(
        target,
        Math.max(1, Math.floor(elapsedSec * behavior.charsPerSecond) + 1),
      );
      setVisibleChars((prev) => (prev >= target ? prev : Math.max(prev, nextCount)));
      if (nextCount < target) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    behavior.charsPerSecond,
    behavior.instant,
    currentPage.text,
    currentPage.totalChars,
    replayNonce,
    safePageIndex,
  ]);

  const revealed = visibleChars >= currentPage.totalChars;
  const hasMorePages = safePageIndex + 1 < pages.length;

  const stateRef = useRef({
    revealed,
    hasMorePages,
    safePageIndex,
    totalChars: currentPage.totalChars,
    pagesLength: pages.length,
  });
  stateRef.current = {
    revealed,
    hasMorePages,
    safePageIndex,
    totalChars: currentPage.totalChars,
    pagesLength: pages.length,
  };

  useEffect(() => {
    onStateChange?.({
      pageIndex: safePageIndex,
      totalPages: Math.max(1, pages.length),
      revealed,
      visibleChars: Math.min(visibleChars, currentPage.totalChars),
      totalChars: currentPage.totalChars,
      reducedMotion,
    });
  }, [
    currentPage.totalChars,
    onStateChange,
    pages.length,
    reducedMotion,
    revealed,
    safePageIndex,
    visibleChars,
  ]);

  const advance = useCallback(() => {
    const st = stateRef.current;
    if (!st.revealed) {
      setVisibleChars(st.totalChars);
      return;
    }
    if (st.hasMorePages) {
      setPageIndex(st.safePageIndex + 1);
      return;
    }
    onClose?.();
  }, [onClose]);

  const replay = useCallback(() => {
    setPageIndex(0);
    setReplayNonce((n) => n + 1);
  }, []);

  useImperativeHandle(controlRef, () => ({ advance, replay }), [advance, replay]);

  // 9-slice tile layout memoized by box size, tileset tile dimensions, and slot IDs.
  const nineSliceCells = useMemo(() => {
    if (!tileset) return [];
    return computeNineSliceLayout(
      boxWidth,
      boxHeight,
      tileset.tileset.tilewidth,
      tileset.tileset.tileheight,
      config.slots,
    );
  }, [boxHeight, boxWidth, config.slots, tileset]);

  const visibleLines = useMemo(
    () => sliceVisiblePageLines(currentPage.lines, visibleChars),
    [currentPage.lines, visibleChars],
  );

  const innerX = Math.floor(config.padding.left);
  const innerY = Math.floor(config.padding.top);
  const innerW = Math.max(8, Math.floor(boxWidth - config.padding.left - config.padding.right));
  const innerH = Math.max(8, Math.floor(boxHeight - config.padding.top - config.padding.bottom));

  const useBitmapFont = config.font.mode === "bitmap" && Boolean(bitmapFontUrl);
  const tintBitmap = useBitmapFont && config.textColor.trim().toLowerCase() !== DEFAULT_BITMAP_INK;

  // Arrow indicator (shown once page is fully revealed)
  let arrowKind: "next" | "end" | "none" = "none";
  let arrowElement: React.ReactNode = null;

  if (revealed) {
    if (hasMorePages) {
      if (config.arrow.spriteId && arrowSprite) {
        arrowKind = "next";
        const rect = spriteFrameSourceRect(arrowSprite, config.arrow.spriteFrame);
        const arrowX = Math.floor(boxWidth - config.arrow.offsetX - rect.frameW);
        const arrowY = Math.floor(boxHeight - config.arrow.offsetY - rect.frameH);
        const bobStyle: CSSProperties = {
          position: "absolute",
          left: arrowX,
          top: arrowY,
          width: rect.frameW,
          height: rect.frameH,
          backgroundImage: `url("${arrowSprite.imageUrl}")`,
          backgroundPosition: `${-rect.srcX}px ${-rect.srcY}px`,
          backgroundSize: `${rect.imgW}px ${rect.imgH}px`,
          backgroundRepeat: "no-repeat",
          imageRendering: "pixelated",
          ["--dialogue-bob-px" as string]: `${config.arrow.bobPx}px`,
          ["--dialogue-bob-period" as string]: `${config.arrow.bobPeriodMs}ms`,
        };
        arrowElement = (
          <div
            aria-hidden="true"
            data-dialogue-indicator="next"
            className={
              behavior.animateArrow && config.arrow.bobPx > 0 ? "dialogue-arrow-bob" : undefined
            }
            style={bobStyle}
          />
        );
      } else if (config.arrow.tileId !== null && tileset) {
        arrowKind = "next";
        const rect = tileSourceRect(tileset, config.arrow.tileId);
        const arrowX = Math.floor(boxWidth - config.arrow.offsetX - rect.tileW);
        const arrowY = Math.floor(boxHeight - config.arrow.offsetY - rect.tileH);
        const bobStyle: CSSProperties = {
          position: "absolute",
          left: arrowX,
          top: arrowY,
          width: rect.tileW,
          height: rect.tileH,
          backgroundImage: `url("${tileset.imageUrl}")`,
          backgroundPosition: `${-rect.srcX}px ${-rect.srcY}px`,
          backgroundSize: `${rect.imgW}px ${rect.imgH}px`,
          backgroundRepeat: "no-repeat",
          imageRendering: "pixelated",
          ["--dialogue-bob-px" as string]: `${config.arrow.bobPx}px`,
          ["--dialogue-bob-period" as string]: `${config.arrow.bobPeriodMs}ms`,
        };
        arrowElement = (
          <div
            aria-hidden="true"
            data-dialogue-indicator="next"
            className={
              behavior.animateArrow && config.arrow.bobPx > 0 ? "dialogue-arrow-bob" : undefined
            }
            style={bobStyle}
          />
        );
      }
    } else if (config.arrow.endTileId !== null && tileset) {
      arrowKind = "end";
      const rect = tileSourceRect(tileset, config.arrow.endTileId);
      const arrowX = Math.floor(boxWidth - config.arrow.offsetX - rect.tileW);
      const arrowY = Math.floor(boxHeight - config.arrow.offsetY - rect.tileH);
      arrowElement = (
        <div
          aria-hidden="true"
          data-dialogue-indicator="end"
          style={{
            position: "absolute",
            left: arrowX,
            top: arrowY,
            width: rect.tileW,
            height: rect.tileH,
            backgroundImage: `url("${tileset.imageUrl}")`,
            backgroundPosition: `${-rect.srcX}px ${-rect.srcY}px`,
            backgroundSize: `${rect.imgW}px ${rect.imgH}px`,
            backgroundRepeat: "no-repeat",
            imageRendering: "pixelated",
          }}
        />
      );
    }
  }

  const boxLeft = Math.floor(config.marginX);
  const boxTop =
    config.position === "top"
      ? Math.floor(config.marginY)
      : Math.floor(viewport.height - boxHeight - config.marginY);

  return (
    <div
      role="dialog"
      aria-label={speaker ? `Dialogue: ${speaker}` : "Dialogue"}
      aria-live="polite"
      data-dialogue-overlay="true"
      data-dialogue-page={safePageIndex + 1}
      data-dialogue-total-pages={Math.max(1, pages.length)}
      data-dialogue-revealed={revealed ? "true" : "false"}
      data-dialogue-visible-chars={Math.min(visibleChars, currentPage.totalChars)}
      data-dialogue-total-chars={currentPage.totalChars}
      data-dialogue-reduced-motion={reducedMotion ? "true" : "false"}
      data-dialogue-arrow={arrowKind}
      onClick={advance}
      style={{
        position: "absolute",
        left: boxLeft,
        top: boxTop,
        width: boxWidth,
        height: boxHeight,
        zIndex: 500,
        backgroundColor: config.backgroundColor,
        cursor: "pointer",
        userSelect: "none",
        imageRendering: "pixelated",
        boxSizing: "border-box",
        ...(tileset
          ? {}
          : {
              border: `2px solid ${config.textColor}`,
            }),
      }}
    >
      {/* 9-slice tile frame layer (pure DOM integer cells) */}
      {tileset ? (
        <div
          aria-hidden="true"
          data-dialogue-frame="nine-slice"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            overflow: "hidden",
          }}
        >
          {nineSliceCells.map((cell, idx) => {
            const rect = tileSourceRect(tileset, cell.tileId);
            return (
              <div
                key={`${cell.role}-${cell.x}-${cell.y}-${idx}`}
                data-slice-role={cell.role}
                style={{
                  position: "absolute",
                  left: cell.x,
                  top: cell.y,
                  width: cell.width,
                  height: cell.height,
                  backgroundImage: `url("${tileset.imageUrl}")`,
                  backgroundPosition: `${-rect.srcX}px ${-rect.srcY}px`,
                  backgroundSize: `${rect.imgW}px ${rect.imgH}px`,
                  backgroundRepeat: "no-repeat",
                  imageRendering: "pixelated",
                }}
              />
            );
          })}
        </div>
      ) : null}

      {/* Accessible text copy for screen readers */}
      <span className="sr-only">{currentPage.text}</span>

      {/* Visual text layer (pixel-perfect bitmap glyphs or crisp CSS font) */}
      <div
        aria-hidden="true"
        data-dialogue-text="true"
        data-dialogue-font-mode={useBitmapFont ? "bitmap" : "css"}
        style={{
          position: "absolute",
          left: innerX,
          top: innerY,
          width: innerW,
          height: innerH,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        {useBitmapFont && bitmapFontUrl
          ? visibleLines.map((line, lineIdx) => {
              const lineTop = lineIdx * config.font.lineHeight;
              return (
                <div
                  key={lineIdx}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: lineTop,
                    height: config.font.glyphHeight,
                  }}
                >
                  {Array.from(line).map((char, charIdx) => {
                    if (char === " ") return null;
                    const cell = mapCharToBitmapCell(
                      char,
                      config.font.columns,
                      config.font.firstCharCode,
                    );
                    const gx = cell.col * config.font.glyphWidth;
                    const gy = cell.row * config.font.glyphHeight;
                    const glyphStyle: CSSProperties = tintBitmap
                      ? {
                          position: "absolute",
                          left: charIdx * config.font.glyphWidth,
                          top: 0,
                          width: config.font.glyphWidth,
                          height: config.font.glyphHeight,
                          backgroundColor: config.textColor,
                          maskImage: `url("${bitmapFontUrl}")`,
                          WebkitMaskImage: `url("${bitmapFontUrl}")`,
                          maskPosition: `${-gx}px ${-gy}px`,
                          WebkitMaskPosition: `${-gx}px ${-gy}px`,
                          maskRepeat: "no-repeat",
                          WebkitMaskRepeat: "no-repeat",
                          imageRendering: "pixelated",
                        }
                      : {
                          position: "absolute",
                          left: charIdx * config.font.glyphWidth,
                          top: 0,
                          width: config.font.glyphWidth,
                          height: config.font.glyphHeight,
                          backgroundImage: `url("${bitmapFontUrl}")`,
                          backgroundPosition: `${-gx}px ${-gy}px`,
                          backgroundRepeat: "no-repeat",
                          imageRendering: "pixelated",
                        };
                    return <span key={charIdx} style={glyphStyle} />;
                  })}
                </div>
              );
            })
          : visibleLines.map((line, lineIdx) => (
              <div
                key={lineIdx}
                style={{
                  position: "absolute",
                  left: 0,
                  top: lineIdx * config.font.lineHeight,
                  height: config.font.lineHeight,
                  lineHeight: `${config.font.lineHeight}px`,
                  fontFamily: config.font.cssFamily,
                  fontSize: `${config.font.cssSize}px`,
                  color: config.textColor,
                  whiteSpace: "pre",
                  fontSmooth: "never",
                  WebkitFontSmoothing: "none",
                }}
              >
                {line}
              </div>
            ))}
      </div>

      {/* Next-page bobbing arrow or end-of-dialogue indicator */}
      {arrowElement}
    </div>
  );
}
