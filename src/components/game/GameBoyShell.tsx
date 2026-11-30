import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Action, Input } from "../../engine";
import {
  GAMEBOY_BASE_HEIGHT,
  GAMEBOY_BASE_WIDTH,
  computeGameBoyLayout,
  type GameBoyLayout,
} from "../../lib/game/gameboy-layout";

export interface GameBoyShellProps {
  /** Engine Input instance wired to both keyboard and the on-screen shell buttons. */
  input: Input;
  /** The 160x144 `<Viewport>` / `<PlayStage>` rendered inside the screen bezel. */
  children: ReactNode | ((layout: GameBoyLayout) => ReactNode);
  /** Computed single-scale shell geometry. Defaults to canonical 1.0x (376x618). */
  layout?: GameBoyLayout;
  /** Preferred side for the BATT LED controls popover ("left" on wide screens, "below" on narrow). */
  popoverPlacement?: "left" | "below";
  /** Optional accessible label for the handheld region. */
  label?: string;
}

const DEFAULT_LAYOUT = computeGameBoyLayout({
  availableWidth: GAMEBOY_BASE_WIDTH,
  availableHeight: GAMEBOY_BASE_HEIGHT,
});

const CONTROL_HINTS = [
  { keys: "Arrows / WASD", action: "Walk" },
  { keys: "Z / Space / Enter", action: "Talk & advance" },
  { keys: "X / Esc", action: "Close dialogue" },
] as const;

const COLORS = {
  body: "#c4c1bc",
  bodyDark: "#a8a49e",
  bezel: "#87848b",
  stripePurple: "#9f4374",
  stripeBlue: "#413479",
  batteryLed: "#d6362e",
  screenCavity: "#0f1912",
  buttonDark: "#3a3b43",
  buttonDarkPressed: "#26272d",
  buttonPurple: "#9b2257",
  buttonPurplePressed: "#7a1b45",
  labelBlue: "#36386c",
  trayTint: "rgba(135, 132, 139, 0.24)",
  groove: "rgba(0, 0, 0, 0.13)",
} as const;

function useShellButton(input: Input, action: Action) {
  const [pressed, setPressed] = useState(false);

  const release = () => {
    setPressed(false);
    input.release(action);
  };

  return {
    pressed,
    props: {
      "data-gb-button": action,
      "data-pressed": pressed ? "true" : "false",
      onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setPressed(true);
        input.press(action);
      },
      onPointerUp: () => {
        release();
      },
      onPointerCancel: () => {
        release();
      },
      onLostPointerCapture: () => {
        release();
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          setPressed(true);
          input.press(action);
        }
      },
      onKeyUp: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          release();
        }
      },
      onBlur: () => {
        if (pressed) release();
      },
    },
  };
}

/**
 * Pure HTML/CSS/React Game Boy handheld shell.
 *
 * Uses one continuous ~90:148 geometry driven by a single uniform `layout.scale`
 * (no separate mobile/desktop DOM fork, no `overflow: hidden` clipping), with
 * the 160x144 `<Viewport>` filling its exact integer-sized bezel cavity cleanly
 * and an interactive BATT LED popover exposing keyboard controls.
 */
export function GameBoyShell({
  input,
  children,
  layout = DEFAULT_LAYOUT,
  popoverPlacement = "left",
  label = "Playable Game Boy resume",
}: GameBoyShellProps) {
  const up = useShellButton(input, "up");
  const down = useShellButton(input, "down");
  const left = useShellButton(input, "left");
  const right = useShellButton(input, "right");
  const btnB = useShellButton(input, "b");
  const btnA = useShellButton(input, "a");
  const btnSelect = useShellButton(input, "select");
  const btnStart = useShellButton(input, "start");

  const [helpOpen, setHelpOpen] = useState(false);
  const helpTriggerRef = useRef<HTMLButtonElement>(null);
  const helpPopoverRef = useRef<HTMLDivElement>(null);
  const pointerInteractingRef = useRef(false);
  const popoverId = useId();

  useEffect(() => {
    if (!helpOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (helpTriggerRef.current?.contains(target)) return;
      if (helpPopoverRef.current?.contains(target)) return;
      setHelpOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHelpOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [helpOpen]);

  const s = layout.scale;
  const px = (base: number) => Math.round(base * s * 100) / 100;

  const topBarHeight = px(17);
  const dpadSize = px(100);
  const abBtnSize = px(44);
  const abGap = px(18);
  const abTrayPadX = px(9);
  const abTrayPadY = px(7);
  const selectWidth = px(42);
  const selectHeight = px(11);
  const showSideBattery = layout.bezelPadX >= 16;

  const batteryButtonHandlers = {
    ref: helpTriggerRef,
    type: "button" as const,
    "aria-label": "Show controls",
    "aria-expanded": helpOpen,
    "aria-controls": popoverId,
    "data-gameboy-battery-btn": "true",
    onPointerDown: () => {
      pointerInteractingRef.current = true;
    },
    onClick: () => {
      pointerInteractingRef.current = false;
      setHelpOpen((prev) => !prev);
    },
    onFocus: () => {
      if (!pointerInteractingRef.current) {
        setHelpOpen(true);
      }
    },
  };

  const renderControlsPopover = (anchorMode: "side" | "inline") => {
    if (!helpOpen) return null;

    const positionStyle: React.CSSProperties =
      popoverPlacement === "left" && anchorMode === "side"
        ? {
            right: "calc(100% + 14px)",
            top: "50%",
            transform: "translateY(-50%)",
          }
        : {
            left: 8,
            top:
              anchorMode === "side"
                ? Math.round(layout.screenSlotHeight * 0.62)
                : layout.screenSlotHeight + 18,
          };

    return (
      <div
        ref={helpPopoverRef}
        id={popoverId}
        role="dialog"
        aria-label="Controls"
        data-gameboy-controls-popover="true"
        className="border border-rule bg-page text-ink"
        style={{
          position: "absolute",
          zIndex: 60,
          width: 224,
          maxWidth: "calc(100vw - 24px)",
          borderRadius: 6,
          padding: "10px 12px",
          boxShadow: "0 10px 28px rgba(0, 0, 0, 0.35)",
          textAlign: "left",
          userSelect: "text",
          WebkitUserSelect: "text",
          ...positionStyle,
        }}
      >
        <p className="mb-2 font-mono text-[11px] font-semibold tracking-wider uppercase text-headline">
          Controls
        </p>
        <dl className="flex flex-col gap-1.5 text-xs">
          {CONTROL_HINTS.map((item) => (
            <div key={item.keys} className="flex flex-col gap-0.5">
              <dt className="font-mono font-medium text-ink">{item.keys}</dt>
              <dd className="text-ink/80">{item.action}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  };

  return (
    <section
      aria-label={label}
      data-gameboy-shell="true"
      data-gb-scale={s.toFixed(3)}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        width: layout.shellWidth,
        height: layout.shellHeight,
        marginInline: "auto",
        borderRadius: `${px(14)}px ${px(14)}px ${px(56)}px ${px(14)}px`,
        backgroundColor: COLORS.body,
        border: `1px solid ${COLORS.bodyDark}`,
        boxShadow:
          "inset 2px 2px 0 rgba(255,255,255,0.48), inset -3px -3px 0 rgba(0,0,0,0.16), 0 14px 36px rgba(0,0,0,0.3)",
        userSelect: "none",
        WebkitUserSelect: "none",
        flexShrink: 0,
      }}
    >
      {/* Top chassis mold groove + inset OFF / ON indicator */}
      <div
        aria-hidden="true"
        data-gameboy-topbar="true"
        style={{
          position: "relative",
          height: topBarHeight,
          width: "100%",
          borderBottom: `1px solid ${COLORS.groove}`,
          display: "flex",
          alignItems: "center",
          boxSizing: "border-box",
          flexShrink: 0,
        }}
      >
        <span
          style={{
            position: "absolute",
            left: px(20),
            top: 0,
            bottom: 0,
            width: 1,
            backgroundColor: COLORS.groove,
          }}
        />
        <span
          style={{
            position: "absolute",
            right: px(20),
            top: 0,
            bottom: 0,
            width: 1,
            backgroundColor: COLORS.groove,
          }}
        />
        <span
          data-gameboy-power-label="true"
          style={{
            marginLeft: px(28),
            display: "inline-flex",
            alignItems: "center",
            gap: px(3),
            fontFamily: "var(--font-mono)",
            fontSize: px(7),
            fontWeight: 600,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "rgba(54, 56, 108, 0.62)",
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          <span>◀ OFF</span>
          <span>ON ▶</span>
        </span>
      </div>

      {/* Grey screen bezel / lens shield */}
      <div
        data-gameboy-bezel="true"
        style={{
          width: layout.bezelWidth,
          marginTop: px(5),
          marginInline: "auto",
          boxSizing: "border-box",
          borderRadius: `${px(9)}px ${px(9)}px ${px(30)}px ${px(9)}px`,
          backgroundColor: COLORS.bezel,
          boxShadow: "inset 0 1px 3px rgba(0,0,0,0.36)",
          paddingTop: px(6),
          paddingBottom: px(12),
          paddingLeft: layout.bezelPadX,
          paddingRight: layout.bezelPadX,
          display: "flex",
          flexDirection: "column",
          flexShrink: 0,
        }}
      >
        {/* Classic magenta + navy stripes & bezel header */}
        <div
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            gap: px(7),
            marginBottom: px(5),
            minHeight: px(12),
          }}
        >
          {!showSideBattery ? (
            <div
              style={{ position: "relative", zIndex: 50, display: "flex", alignItems: "center" }}
            >
              <button
                {...batteryButtonHandlers}
                data-gameboy-battery="true"
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 18,
                  height: 18,
                  padding: 0,
                  margin: "-3px 0 -3px -4px",
                  border: 0,
                  borderRadius: "50%",
                  background: "transparent",
                  flexShrink: 0,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: px(7),
                    height: px(7),
                    borderRadius: "50%",
                    backgroundColor: COLORS.batteryLed,
                    boxShadow:
                      "inset 1px 1px 1px rgba(255,255,255,0.35), 0 0 6px rgba(214, 54, 46, 0.85)",
                  }}
                />
              </button>
              {renderControlsPopover("inline")}
            </div>
          ) : null}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: px(2.5) }}>
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripePurple }} />
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripeBlue }} />
          </div>
          <span
            aria-hidden="true"
            data-gameboy-bezel-title="true"
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: px(6.4),
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: "rgba(255,255,255,0.78)",
              whiteSpace: "nowrap",
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            MADE WITH HTML, CSS AND REACT
          </span>
          <div style={{ width: px(22), display: "flex", flexDirection: "column", gap: px(2.5) }}>
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripePurple }} />
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripeBlue }} />
          </div>
        </div>

        {/* Screen cavity + interactive left BATT LED */}
        <div
          style={{
            position: "relative",
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {showSideBattery ? (
            <div
              data-gameboy-battery="true"
              style={{
                position: "absolute",
                left: -layout.bezelPadX,
                width: layout.bezelPadX,
                top: "40%",
                transform: "translateY(-50%)",
                zIndex: 50,
                display: "flex",
                justifyContent: "center",
              }}
            >
              <button
                {...batteryButtonHandlers}
                className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: px(3),
                  padding: "4px 2px",
                  border: 0,
                  background: "transparent",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: px(7),
                    height: px(7),
                    borderRadius: "50%",
                    backgroundColor: COLORS.batteryLed,
                    boxShadow:
                      "inset 1px 1px 1px rgba(255,255,255,0.35), 0 0 6px rgba(214, 54, 46, 0.85)",
                  }}
                />
                <span
                  aria-hidden="true"
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: px(5.2),
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    color: "rgba(255,255,255,0.78)",
                    lineHeight: 1,
                  }}
                >
                  BATT
                </span>
              </button>
              {renderControlsPopover("side")}
            </div>
          ) : null}

          <div
            data-gameboy-screen-cavity="true"
            style={{
              position: "relative",
              isolation: "isolate",
              width: layout.screenSlotWidth,
              height: layout.screenSlotHeight,
              borderRadius: px(2),
              backgroundColor: COLORS.screenCavity,
              boxShadow: "inset 0 1px 3px rgba(0,0,0,0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {typeof children === "function" ? children(layout) : children}
          </div>
        </div>
      </div>

      {/* Engraved wordmark directly beneath bezel (all uppercase, no suffix) */}
      <div
        data-gameboy-wordmark="true"
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: px(6),
          marginTop: px(6),
          paddingLeft: layout.outerPadX + px(4),
          paddingRight: layout.outerPadX + px(4),
          lineHeight: 1.1,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontFamily: "var(--font-sans)",
            fontSize: px(10.5),
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: COLORS.labelBlue,
          }}
        >
          JEROEN
        </span>
        <span
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: px(13.5),
            fontWeight: 700,
            fontStyle: "italic",
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: COLORS.labelBlue,
          }}
        >
          RESUME BOY
        </span>
      </div>

      {/* Controls deck: Cross D-Pad + Angled B/A + Select/Start + Bottom-Right Speaker */}
      <div
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          paddingTop: px(14),
          paddingBottom: px(16),
          paddingLeft: px(18),
          paddingRight: px(16),
          boxSizing: "border-box",
          touchAction: "none",
        }}
      >
        {/* Row 1: Cross D-Pad (left, no circular backdrop) and angled B/A action buttons (right) */}
        <div
          style={{
            display: "flex",
            width: "100%",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Cross D-Pad directly on the chassis */}
          <div
            role="group"
            aria-label="Directional pad"
            data-gameboy-dpad="true"
            style={{
              display: "grid",
              width: dpadSize,
              height: dpadSize,
              gridTemplateColumns: "repeat(3, 1fr)",
              gridTemplateRows: "repeat(3, 1fr)",
              flexShrink: 0,
              touchAction: "none",
            }}
          >
            <span />
            <button
              type="button"
              aria-label="Up"
              {...up.props}
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "center",
                paddingTop: px(5),
                border: 0,
                borderRadius: `${px(4)}px ${px(4)}px 0 0`,
                cursor: "pointer",
                backgroundColor: up.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: up.pressed
                  ? "inset 0 2px 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: up.pressed ? "translateY(1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                style={{ fontSize: px(8.5), lineHeight: 1, color: "rgba(255,255,255,0.28)" }}
              >
                ▲
              </span>
            </button>
            <span />

            <button
              type="button"
              aria-label="Left"
              {...left.props}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-start",
                paddingLeft: px(5),
                border: 0,
                borderRadius: `${px(4)}px 0 0 ${px(4)}px`,
                cursor: "pointer",
                backgroundColor: left.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: left.pressed
                  ? "inset 2px 0 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: left.pressed ? "translateX(1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                style={{ fontSize: px(8.5), lineHeight: 1, color: "rgba(255,255,255,0.28)" }}
              >
                ◀
              </span>
            </button>

            <div
              aria-hidden="true"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: COLORS.buttonDark,
              }}
            >
              <span
                style={{
                  width: px(18),
                  height: px(18),
                  borderRadius: "50%",
                  background: "radial-gradient(circle at 35% 35%, #2b2c33, #45464f)",
                  boxShadow: "inset 0 1px 3px rgba(0,0,0,0.45)",
                }}
              />
            </div>

            <button
              type="button"
              aria-label="Right"
              {...right.props}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                paddingRight: px(5),
                border: 0,
                borderRadius: `0 ${px(4)}px ${px(4)}px 0`,
                cursor: "pointer",
                backgroundColor: right.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: right.pressed
                  ? "inset -2px 0 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: right.pressed ? "translateX(-1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                style={{ fontSize: px(8.5), lineHeight: 1, color: "rgba(255,255,255,0.28)" }}
              >
                ▶
              </span>
            </button>

            <span />
            <button
              type="button"
              aria-label="Down"
              {...down.props}
              style={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center",
                paddingBottom: px(5),
                border: 0,
                borderRadius: `0 0 ${px(4)}px ${px(4)}px`,
                cursor: "pointer",
                backgroundColor: down.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: down.pressed
                  ? "inset 0 -2px 3px rgba(0,0,0,0.45)"
                  : "0 3px 4px rgba(0,0,0,0.28)",
                transform: down.pressed ? "translateY(-1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                style={{ fontSize: px(8.5), lineHeight: 1, color: "rgba(255,255,255,0.28)" }}
              >
                ▼
              </span>
            </button>
            <span />
          </div>

          {/* Angled B / A Action Buttons (authentic -21deg, B left / A right) */}
          <div
            role="group"
            aria-label="Action buttons"
            data-gameboy-ab="true"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: px(6),
              transform: "rotate(-21deg)",
              transformOrigin: "center center",
              marginRight: px(4),
              flexShrink: 0,
              touchAction: "none",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: abGap,
                padding: `${abTrayPadY}px ${abTrayPadX}px`,
                borderRadius: 9999,
                backgroundColor: COLORS.trayTint,
                boxShadow: "inset 0 1px 3px rgba(0,0,0,0.2)",
              }}
            >
              <button
                type="button"
                aria-label="B button"
                {...btnB.props}
                style={{
                  display: "block",
                  width: abBtnSize,
                  height: abBtnSize,
                  border: 0,
                  borderRadius: "50%",
                  cursor: "pointer",
                  backgroundColor: btnB.pressed ? COLORS.buttonPurplePressed : COLORS.buttonPurple,
                  boxShadow: btnB.pressed
                    ? "inset 0 2px 4px rgba(0,0,0,0.5)"
                    : "inset 0 2px 2px rgba(255,255,255,0.25), 0 4px 5px rgba(0,0,0,0.3)",
                  transform: btnB.pressed ? "scale(0.95)" : undefined,
                  flexShrink: 0,
                }}
              />
              <button
                type="button"
                aria-label="A button"
                {...btnA.props}
                style={{
                  display: "block",
                  width: abBtnSize,
                  height: abBtnSize,
                  border: 0,
                  borderRadius: "50%",
                  cursor: "pointer",
                  backgroundColor: btnA.pressed ? COLORS.buttonPurplePressed : COLORS.buttonPurple,
                  boxShadow: btnA.pressed
                    ? "inset 0 2px 4px rgba(0,0,0,0.5)"
                    : "inset 0 2px 2px rgba(255,255,255,0.25), 0 4px 5px rgba(0,0,0,0.3)",
                  transform: btnA.pressed ? "scale(0.95)" : undefined,
                  flexShrink: 0,
                }}
              />
            </div>

            <div
              aria-hidden="true"
              style={{
                display: "flex",
                alignItems: "center",
                gap: abGap,
                paddingInline: abTrayPadX,
                fontFamily: "var(--font-mono)",
                fontSize: px(11),
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: COLORS.labelBlue,
                lineHeight: 1,
              }}
            >
              <span data-gb-label="b" style={{ width: abBtnSize, textAlign: "center" }}>
                B
              </span>
              <span data-gb-label="a" style={{ width: abBtnSize, textAlign: "center" }}>
                A
              </span>
            </div>
          </div>
        </div>

        {/* Row 2: Angled SELECT / START pills + Bottom-right 6-slot diagonal speaker grille */}
        <div
          style={{
            position: "relative",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            paddingTop: px(8),
            paddingBottom: px(4),
          }}
        >
          <div
            role="group"
            aria-label="Select and Start buttons"
            data-gameboy-select-start="true"
            style={{
              display: "flex",
              alignItems: "center",
              gap: px(16),
              transform: `translateX(${px(-12)}px)`,
              touchAction: "none",
            }}
          >
            {(
              [
                ["select", "SELECT", btnSelect],
                ["start", "START", btnStart],
              ] as const
            ).map(([id, text, hook]) => (
              <div
                key={id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: px(4),
                  transform: "rotate(-21deg)",
                }}
              >
                <div
                  style={{
                    borderRadius: 9999,
                    padding: px(3.5),
                    backgroundColor: COLORS.trayTint,
                    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
                  }}
                >
                  <button
                    type="button"
                    aria-label={text}
                    {...hook.props}
                    style={{
                      display: "block",
                      width: selectWidth,
                      height: selectHeight,
                      border: 0,
                      borderRadius: 9999,
                      cursor: "pointer",
                      backgroundColor: hook.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                      boxShadow: hook.pressed
                        ? "inset 0 1px 3px rgba(0,0,0,0.5)"
                        : "inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 2px rgba(0,0,0,0.25)",
                      transform: hook.pressed ? "scale(0.95)" : undefined,
                    }}
                  />
                </div>
                <span
                  aria-hidden="true"
                  data-gb-label={id}
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: px(7.5),
                    fontWeight: 700,
                    letterSpacing: "0.09em",
                    textTransform: "uppercase",
                    color: COLORS.labelBlue,
                    lineHeight: 1,
                    whiteSpace: "nowrap",
                  }}
                >
                  {text}
                </span>
              </div>
            ))}
          </div>

          {/* 6-slot diagonal speaker grille, fully inside bottom-right body */}
          <div
            aria-hidden="true"
            data-gameboy-speaker="true"
            style={{
              position: "absolute",
              right: px(10),
              bottom: px(2),
              display: "flex",
              gap: px(6),
              transform: "rotate(-28deg)",
              transformOrigin: "center center",
              pointerEvents: "none",
            }}
          >
            {[0, 1, 2, 3, 4, 5].map((slot) => (
              <span
                key={slot}
                style={{
                  display: "block",
                  width: px(4.5),
                  height: px(34),
                  borderRadius: 9999,
                  backgroundColor: "rgba(46, 47, 53, 0.28)",
                  boxShadow: "inset 1px 1px 1px rgba(0,0,0,0.35), 1px 0 0 rgba(255,255,255,0.35)",
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
