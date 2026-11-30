import { useState, type ReactNode } from "react";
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
  /** Computed single-scale DMG geometry. Defaults to canonical 1.0x (376x618). */
  layout?: GameBoyLayout;
  /** Optional accessible label for the handheld region. */
  label?: string;
}

const DEFAULT_LAYOUT = computeGameBoyLayout({
  availableWidth: GAMEBOY_BASE_WIDTH,
  availableHeight: GAMEBOY_BASE_HEIGHT,
});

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
  dpadWell: "rgba(46, 47, 53, 0.08)",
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
 * Pure HTML/CSS/React DMG-01 Game Boy handheld shell.
 *
 * Uses one continuous ~90:148 geometry driven by a single uniform `layout.scale`
 * (no separate mobile/desktop DOM fork, no `overflow: hidden` clipping), with
 * the 160x144 `<Viewport>` rendered untransformed and centered inside the dark
 * screen cavity at an exact integer device-pixel scale.
 */
export function GameBoyShell({
  input,
  children,
  layout = DEFAULT_LAYOUT,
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

  const s = layout.scale;
  const px = (base: number) => Math.round(base * s * 100) / 100;

  const topBarHeight = px(18);
  const dpadSize = px(102);
  const abBtnSize = px(44);
  const abGap = px(18);
  const abTrayPadX = px(9);
  const abTrayPadY = px(7);
  const selectWidth = px(42);
  const selectHeight = px(11);
  const showSideBattery = layout.bezelPadX >= 14;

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
      {/* Top DMG chassis mold groove + inset OFF·ON indicator */}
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

      {/* Grey DMG screen bezel / lens shield */}
      <div
        data-gameboy-bezel="true"
        style={{
          width: layout.bezelWidth,
          marginTop: px(6),
          marginInline: "auto",
          boxSizing: "border-box",
          borderRadius: `${px(9)}px ${px(9)}px ${px(30)}px ${px(9)}px`,
          backgroundColor: COLORS.bezel,
          boxShadow: "inset 0 1px 3px rgba(0,0,0,0.36)",
          paddingTop: px(7),
          paddingBottom: px(14),
          paddingLeft: layout.bezelPadX,
          paddingRight: layout.bezelPadX,
          display: "flex",
          flexDirection: "column",
          flexShrink: 0,
        }}
      >
        {/* Classic DMG magenta + navy stripes & DOT MATRIX header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: px(7),
            marginBottom: px(6),
            minHeight: px(12),
          }}
        >
          {!showSideBattery ? (
            <span
              aria-hidden="true"
              style={{
                width: px(6),
                height: px(6),
                borderRadius: "50%",
                backgroundColor: COLORS.batteryLed,
                boxShadow: "0 0 6px rgba(214, 54, 46, 0.85)",
                flexShrink: 0,
              }}
            />
          ) : null}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: px(2.5) }}>
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripePurple }} />
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripeBlue }} />
          </div>
          <span
            aria-hidden="true"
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
            DOT MATRIX WITH STEREO SOUND
          </span>
          <div style={{ width: px(24), display: "flex", flexDirection: "column", gap: px(2.5) }}>
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripePurple }} />
            <div style={{ height: Math.max(1.5, px(2)), backgroundColor: COLORS.stripeBlue }} />
          </div>
        </div>

        {/* Screen cavity + left BATT LED */}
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
              aria-hidden="true"
              data-gameboy-battery="true"
              style={{
                position: "absolute",
                left: -layout.bezelPadX,
                width: layout.bezelPadX,
                top: "40%",
                transform: "translateY(-50%)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: px(3),
                pointerEvents: "none",
              }}
            >
              <span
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
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: px(5.2),
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  color: "rgba(255,255,255,0.75)",
                  lineHeight: 1,
                }}
              >
                BATT
              </span>
            </div>
          ) : null}

          <div
            data-gameboy-screen-cavity="true"
            style={{
              width: layout.screenSlotWidth,
              height: layout.screenSlotHeight,
              borderRadius: px(2),
              backgroundColor: COLORS.screenCavity,
              boxShadow: "inset 0 2px 5px rgba(0,0,0,0.65)",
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

      {/* Engraved DMG wordmark directly beneath bezel */}
      <div
        data-gameboy-wordmark="true"
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: px(6),
          marginTop: px(7),
          paddingLeft: layout.outerPadX + px(4),
          paddingRight: layout.outerPadX + px(4),
          lineHeight: 1.1,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontFamily: "var(--font-sans)",
            fontSize: px(10),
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
            fontWeight: 600,
            fontStyle: "italic",
            color: COLORS.labelBlue,
          }}
        >
          RESUME BOY
        </span>
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: px(7.5),
            fontWeight: 600,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: COLORS.labelBlue,
            opacity: 0.72,
          }}
        >
          DMG-01
        </span>
      </div>

      {/* Controls deck: D-Pad + Angled B/A + Select/Start + Bottom-Right Speaker */}
      <div
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          paddingTop: px(18),
          paddingBottom: px(18),
          paddingLeft: px(18),
          paddingRight: px(16),
          boxSizing: "border-box",
          touchAction: "none",
        }}
      >
        {/* Row 1: Cross D-Pad (left) and angled B/A action buttons (right) */}
        <div
          style={{
            display: "flex",
            width: "100%",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Classic DMG Cross D-Pad inside subtle recessed well */}
          <div
            role="group"
            aria-label="Directional pad"
            data-gameboy-dpad="true"
            style={{
              position: "relative",
              width: dpadSize + px(10),
              height: dpadSize + px(10),
              borderRadius: "50%",
              backgroundColor: COLORS.dpadWell,
              boxShadow: "inset 0 1px 2px rgba(0,0,0,0.12)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              touchAction: "none",
            }}
          >
            <div
              style={{
                display: "grid",
                width: dpadSize,
                height: dpadSize,
                gridTemplateColumns: "repeat(3, 1fr)",
                gridTemplateRows: "repeat(3, 1fr)",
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
          </div>

          {/* Angled B / A Action Buttons (authentic DMG -21deg, B left / A right) */}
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

            {/* Labels aligned with exact button widths & gap so B sits dead-center under B and A under A */}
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
            paddingTop: px(12),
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

          {/* Classic DMG 6-slot diagonal speaker grille, fully inside bottom-right body */}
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
