import { useState, type ReactNode } from "react";
import type { Action, Input } from "../../engine";

export interface GameBoyShellProps {
  /** Engine Input instance wired to both keyboard and the on-screen shell buttons. */
  input: Input;
  /** The 160x144 `<Viewport>` / `<PlayStage>` rendered inside the screen bezel. */
  children: ReactNode;
  /** Optional accessible label for the handheld region. */
  label?: string;
}

const COLORS = {
  body: "#c4c1bc",
  bodyDark: "#ada9a3",
  bodyLight: "#d8d5d0",
  bezel: "#87848b",
  bezelDark: "#6d6a72",
  stripePurple: "#9f4374",
  stripeBlue: "#413479",
  batteryLed: "#c43c35",
  buttonDark: "#3a3b43",
  buttonDarkPressed: "#26272d",
  buttonPurple: "#9b2257",
  buttonPurplePressed: "#7a1b45",
  labelBlue: "#36386c",
  trayTint: "rgba(135, 132, 139, 0.22)",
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
 * Pure HTML/CSS/React DMG Game Boy handheld shell ported from the private Expo
 * groundwork. Scales fluidly around a pixel-perfect integer-scaled 160x144
 * `<Viewport>` screen: centered on desktop viewports, and ~95% width × ~80%
 * viewport height on small mobile screens so the site header remains visible.
 */
export function GameBoyShell({
  input,
  children,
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

  return (
    <section
      aria-label={label}
      data-gameboy-shell="true"
      className="relative mx-auto flex h-[80dvh] min-h-[540px] max-h-[720px] w-[95vw] max-[356px]:w-full flex-col justify-between overflow-hidden rounded-[14px] rounded-br-[48px] px-3 pt-4 pb-5 select-none max-[356px]:px-2 sm:h-auto sm:min-h-[630px] sm:max-h-none sm:w-[424px] sm:rounded-[18px] sm:rounded-br-[58px] sm:px-5 sm:pt-5 sm:pb-7"
      style={{
        backgroundColor: COLORS.body,
        boxShadow:
          "inset 2px 2px 0 rgba(255,255,255,0.45), inset -3px -3px 0 rgba(0,0,0,0.16), 0 14px 32px rgba(0,0,0,0.28)",
        border: `1px solid ${COLORS.bodyDark}`,
      }}
    >
      {/* Top DMG chassis groove accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 left-0 h-3 border-b"
        style={{ borderColor: "rgba(0,0,0,0.12)" }}
      >
        <span
          className="absolute top-0.5 left-5 font-mono text-[7px] font-semibold tracking-widest uppercase"
          style={{ color: "rgba(54, 56, 108, 0.55)" }}
        >
          ◀ OFF·ON ▶
        </span>
      </div>

      {/* Screen bezel / lens shield */}
      <div
        data-gameboy-bezel="true"
        className="mt-2 flex w-full flex-col rounded-[8px] rounded-br-[28px] px-3 pt-2.5 pb-3.5 sm:rounded-[10px] sm:rounded-br-[34px] sm:px-[30px] sm:pt-3 sm:pb-5"
        style={{
          backgroundColor: COLORS.bezel,
          boxShadow: "inset 0 1px 3px rgba(0,0,0,0.35)",
        }}
      >
        {/* Classic DMG magenta & blue stripes */}
        <div className="mb-2 flex items-center gap-2">
          {/* Compact mobile battery dot so mobile bezel keeps full 320px screen width */}
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full sm:hidden"
            style={{
              backgroundColor: COLORS.batteryLed,
              boxShadow: "0 0 6px rgba(196, 60, 53, 0.75)",
            }}
          />
          <div className="flex flex-1 flex-col gap-[3px]">
            <div className="h-[2px] w-full" style={{ backgroundColor: COLORS.stripePurple }} />
            <div className="h-[2px] w-full" style={{ backgroundColor: COLORS.stripeBlue }} />
          </div>
          <span
            aria-hidden="true"
            className="hidden shrink-0 font-mono text-[7px] tracking-wider uppercase sm:inline"
            style={{ color: "rgba(255,255,255,0.72)" }}
          >
            DOT MATRIX WITH STEREO SOUND
          </span>
          <div className="flex w-5 flex-col gap-[3px] sm:w-8">
            <div className="h-[2px] w-full" style={{ backgroundColor: COLORS.stripePurple }} />
            <div className="h-[2px] w-full" style={{ backgroundColor: COLORS.stripeBlue }} />
          </div>
        </div>

        {/* Screen cavity + desktop side battery LED */}
        <div className="relative flex w-full items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute left-[-23px] hidden flex-col items-center gap-1 sm:flex"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor: COLORS.batteryLed,
                boxShadow: "0 0 6px rgba(196, 60, 53, 0.8)",
              }}
            />
            <span
              className="font-mono text-[6px] tracking-wider uppercase"
              style={{ color: "rgba(255,255,255,0.68)" }}
            >
              BATT
            </span>
          </div>

          <div
            data-gameboy-screen-cavity="true"
            className="flex w-full items-center justify-center overflow-hidden rounded-[2px] bg-[#0f1912]"
            style={{
              boxShadow: "inset 0 2px 5px rgba(0,0,0,0.6)",
            }}
          >
            {children}
          </div>
        </div>
      </div>

      {/* Engraved brand mark below bezel */}
      <div className="mt-1.5 flex items-baseline gap-1.5 px-1">
        <span
          className="font-sans text-[11px] font-bold tracking-wider uppercase"
          style={{ color: COLORS.labelBlue }}
        >
          JEROEN
        </span>
        <span
          className="font-serif text-[13px] font-semibold italic"
          style={{ color: COLORS.labelBlue }}
        >
          RESUME BOY
        </span>
        <span
          className="font-mono text-[8px] font-semibold tracking-wider uppercase opacity-70"
          style={{ color: COLORS.labelBlue }}
        >
          DMG-01
        </span>
      </div>

      {/* Controls deck: D-Pad + angled B/A + Select/Start + Speaker */}
      <div className="flex flex-1 flex-col justify-between pt-3 sm:pt-5">
        <div
          className="flex w-full items-center justify-between px-1 sm:px-2"
          style={{ touchAction: "none" }}
        >
          {/* Classic DMG Cross D-Pad */}
          <div
            role="group"
            aria-label="Directional pad"
            className="relative grid h-[108px] w-[108px] grid-cols-3 grid-rows-3 sm:h-[114px] sm:w-[114px]"
            style={{ touchAction: "none" }}
          >
            <span />
            <button
              type="button"
              aria-label="Up"
              {...up.props}
              className="flex cursor-pointer items-start justify-center rounded-t-[4px] pt-1.5 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
              style={{
                backgroundColor: up.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: up.pressed
                  ? "inset 0 2px 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: up.pressed ? "translateY(1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                className="text-[9px] leading-none"
                style={{ color: "rgba(255,255,255,0.28)" }}
              >
                ▲
              </span>
            </button>
            <span />

            <button
              type="button"
              aria-label="Left"
              {...left.props}
              className="flex cursor-pointer items-center justify-start rounded-l-[4px] pl-1.5 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
              style={{
                backgroundColor: left.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: left.pressed
                  ? "inset 2px 0 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: left.pressed ? "translateX(1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                className="text-[9px] leading-none"
                style={{ color: "rgba(255,255,255,0.28)" }}
              >
                ◀
              </span>
            </button>

            <div
              aria-hidden="true"
              className="flex items-center justify-center"
              style={{ backgroundColor: COLORS.buttonDark }}
            >
              <span
                className="h-5 w-5 rounded-full"
                style={{
                  background: "radial-gradient(circle at 35% 35%, #2b2c33, #45464f)",
                  boxShadow: "inset 0 1px 3px rgba(0,0,0,0.45)",
                }}
              />
            </div>

            <button
              type="button"
              aria-label="Right"
              {...right.props}
              className="flex cursor-pointer items-center justify-end rounded-r-[4px] pr-1.5 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
              style={{
                backgroundColor: right.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: right.pressed
                  ? "inset -2px 0 3px rgba(0,0,0,0.45)"
                  : "inset 0 2px 0 rgba(255,255,255,0.12), 0 3px 4px rgba(0,0,0,0.28)",
                transform: right.pressed ? "translateX(-1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                className="text-[9px] leading-none"
                style={{ color: "rgba(255,255,255,0.28)" }}
              >
                ▶
              </span>
            </button>

            <span />
            <button
              type="button"
              aria-label="Down"
              {...down.props}
              className="flex cursor-pointer items-end justify-center rounded-b-[4px] pb-1.5 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover"
              style={{
                backgroundColor: down.pressed ? COLORS.buttonDarkPressed : COLORS.buttonDark,
                boxShadow: down.pressed
                  ? "inset 0 -2px 3px rgba(0,0,0,0.45)"
                  : "0 3px 4px rgba(0,0,0,0.28)",
                transform: down.pressed ? "translateY(-1px)" : undefined,
              }}
            >
              <span
                aria-hidden="true"
                className="text-[9px] leading-none"
                style={{ color: "rgba(255,255,255,0.28)" }}
              >
                ▼
              </span>
            </button>
            <span />
          </div>

          {/* Angled B / A Action Buttons (authentic DMG -21deg) */}
          <div
            role="group"
            aria-label="Action buttons"
            className="flex flex-col items-center gap-1.5"
            style={{ transform: "rotate(-21deg)", touchAction: "none" }}
          >
            <div
              className="flex items-center gap-4 rounded-full px-2.5 py-2 sm:gap-5 sm:px-3"
              style={{
                backgroundColor: COLORS.trayTint,
                boxShadow: "inset 0 1px 3px rgba(0,0,0,0.18)",
              }}
            >
              <button
                type="button"
                aria-label="B button"
                {...btnB.props}
                className="h-11 w-11 cursor-pointer rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover sm:h-12 sm:w-12"
                style={{
                  backgroundColor: btnB.pressed ? COLORS.buttonPurplePressed : COLORS.buttonPurple,
                  boxShadow: btnB.pressed
                    ? "inset 0 2px 4px rgba(0,0,0,0.5)"
                    : "inset 0 2px 2px rgba(255,255,255,0.25), 0 4px 5px rgba(0,0,0,0.3)",
                  transform: btnB.pressed ? "scale(0.95)" : undefined,
                }}
              />
              <button
                type="button"
                aria-label="A button"
                {...btnA.props}
                className="h-11 w-11 cursor-pointer rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover sm:h-12 sm:w-12"
                style={{
                  backgroundColor: btnA.pressed ? COLORS.buttonPurplePressed : COLORS.buttonPurple,
                  boxShadow: btnA.pressed
                    ? "inset 0 2px 4px rgba(0,0,0,0.5)"
                    : "inset 0 2px 2px rgba(255,255,255,0.25), 0 4px 5px rgba(0,0,0,0.3)",
                  transform: btnA.pressed ? "scale(0.95)" : undefined,
                }}
              />
            </div>
            <div
              aria-hidden="true"
              className="flex w-full justify-around px-2 font-mono text-[11px] font-bold tracking-widest"
              style={{ color: COLORS.labelBlue }}
            >
              <span>B</span>
              <span>A</span>
            </div>
          </div>
        </div>

        {/* Select / Start pills + bottom-right speaker grille */}
        <div className="relative mt-4 flex items-end justify-center pb-1 sm:mt-6">
          <div
            role="group"
            aria-label="Select and Start buttons"
            className="flex items-center gap-4 sm:gap-5"
            style={{ touchAction: "none" }}
          >
            {(
              [
                ["select", "SELECT", btnSelect],
                ["start", "START", btnStart],
              ] as const
            ).map(([id, text, hook]) => (
              <div
                key={id}
                className="flex flex-col items-center gap-1"
                style={{ transform: "rotate(-21deg)" }}
              >
                <div
                  className="rounded-full p-1"
                  style={{
                    backgroundColor: COLORS.trayTint,
                    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.18)",
                  }}
                >
                  <button
                    type="button"
                    aria-label={text}
                    {...hook.props}
                    className="block h-3 w-11 cursor-pointer rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link-hover sm:w-12"
                    style={{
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
                  className="font-mono text-[8px] font-bold tracking-widest uppercase"
                  style={{ color: COLORS.labelBlue }}
                >
                  {text}
                </span>
              </div>
            ))}
          </div>

          {/* Classic DMG 6-slot speaker grille in bottom-right corner */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-2 bottom-0 flex gap-1.5"
            style={{ transform: "rotate(-28deg)" }}
          >
            {[0, 1, 2, 3, 4, 5].map((slot) => (
              <span
                key={slot}
                className="h-8 w-[4px] rounded-full sm:h-9"
                style={{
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
