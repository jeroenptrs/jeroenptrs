import { useEffect, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { GameBoyShell } from "../components/game/GameBoyShell";
import { PlayStage } from "../components/game/PlayStage";
import { SiteLayout } from "../components/SiteLayout";
import { useInput } from "../engine";
import {
  GAMEBOY_BASE_HEIGHT,
  GAMEBOY_BASE_WIDTH,
  computeGameBoyLayout,
  type GameBoyLayout,
} from "../lib/game/gameboy-layout";

export const RESUME_ROUTE_META = [
  { title: "Interactive Resume — Jeroen Peeters" },
  { name: "robots", content: "noindex, nofollow" },
] as const;

export const Route = createFileRoute("/resume")({
  head: () => ({
    meta: [...RESUME_ROUTE_META],
  }),
  component: ResumeRoutePage,
});

const INITIAL_LAYOUT = computeGameBoyLayout({
  availableWidth: GAMEBOY_BASE_WIDTH,
  availableHeight: GAMEBOY_BASE_HEIGHT,
});

function PlayableResumeView() {
  const input = useInput({ enabled: true });
  const stageRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<GameBoyLayout>(INITIAL_LAYOUT);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rect = stage.getBoundingClientRect();
      // Measure actual space between the site header (top of stage) and bottom
      // of the viewport, reserving room for the compact keyboard hint below.
      const horizontalMargin = vw < 420 ? 14 : 32;
      const availableWidth = Math.max(220, Math.min(rect.width || vw, vw) - horizontalMargin);
      const hintAndVerticalPad = vw < 640 ? 20 : 42;
      const belowHeaderHeight = Math.max(300, vh - rect.top - hintAndVerticalPad);
      // On tall narrow screens, cap shell height near ~80% of viewport so the
      // header and proportions stay balanced without stretching awkwardly.
      const heightCap = vw < 640 ? Math.min(belowHeaderHeight, vh * 0.8) : belowHeaderHeight;
      const next = computeGameBoyLayout({
        availableWidth,
        availableHeight: heightCap,
      });

      setLayout((prev) =>
        prev.shellWidth === next.shellWidth &&
        prev.shellHeight === next.shellHeight &&
        prev.screenSlotWidth === next.screenSlotWidth &&
        prev.screenSlotHeight === next.screenSlotHeight
          ? prev
          : next,
      );
    };

    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(stage);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <SiteLayout showHomeLink fullBleedMain>
      <div
        ref={stageRef}
        data-resume-shell-page="true"
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "calc(100dvh - 64px)",
          paddingTop: 8,
          paddingBottom: 14,
          boxSizing: "border-box",
        }}
      >
        <GameBoyShell input={input} layout={layout}>
          {(gb) => (
            <PlayStage
              mapId="overworld"
              input={input}
              maxScale={3}
              maxHeight={gb.screenSlotHeight}
            />
          )}
        </GameBoyShell>
        <p className="mt-2.5 hidden flex-wrap items-center justify-center gap-x-5 gap-y-1 text-center font-mono text-xs opacity-75 sm:flex">
          <span>Arrows / WASD to walk</span>
          <span>Z / Space / Enter to talk</span>
          <span>X / Esc to close</span>
        </p>
      </div>
    </SiteLayout>
  );
}

export function ResumePageView({ isDev }: { isDev: boolean }) {
  if (!isDev) {
    return (
      <SiteLayout showHomeLink>
        <section data-resume-stub="true" className="mt-section mb-section flex flex-col gap-2">
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            Interactive Resume
          </h1>
          <p className="text-body">
            The playable Game Boy resume currently runs in development and preview only while game
            assets are being prepared for static hosting.
          </p>
          <Link to="/" className="link mt-4 self-start text-small">
            Return home
          </Link>
        </section>
      </SiteLayout>
    );
  }

  return <PlayableResumeView />;
}

function ResumeRoutePage() {
  return <ResumePageView isDev={import.meta.env.DEV} />;
}
