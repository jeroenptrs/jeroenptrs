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
  const [popoverPlacement, setPopoverPlacement] = useState<"left" | "below">("left");

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dpr = window.devicePixelRatio || 1;
      const headerHeight = document.querySelector("header")?.getBoundingClientRect().height ?? 62;
      const footerHeight = document.querySelector("footer")?.getBoundingClientRect().height ?? 55;
      const stageWidth = stage.getBoundingClientRect().width || vw;

      const horizontalMargin = vw < 400 ? 8 : vw < 460 ? 16 : 32;
      const availableWidth = Math.max(220, Math.min(stageWidth, vw) - horizontalMargin);
      const verticalPad = 16;

      // On desktop/tablet (>= 640px), size inside viewport minus header & footer
      // so the full shell + header + footer fit cleanly with zero scrolling.
      // On narrow phones (< 640px), keep ~80% viewport height with header visible.
      const desktopHeight = Math.max(300, vh - headerHeight - footerHeight - verticalPad);
      const narrowHeight = Math.min(Math.max(300, vh - headerHeight - verticalPad), vh * 0.8);
      const availableHeight = vw < 640 ? narrowHeight : desktopHeight;

      const next = computeGameBoyLayout({
        availableWidth,
        availableHeight,
        devicePixelRatio: dpr,
        maxScreenScale: 3,
      });

      const sideRoom = (vw - next.shellWidth) / 2;
      setPopoverPlacement(sideRoom >= 245 ? "left" : "below");

      setLayout((prev) =>
        prev.shellWidth === next.shellWidth &&
        prev.shellHeight === next.shellHeight &&
        prev.screenSlotWidth === next.screenSlotWidth &&
        prev.screenSlotHeight === next.screenSlotHeight &&
        prev.bezelPadX === next.bezelPadX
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
          paddingTop: 8,
          paddingBottom: 8,
          boxSizing: "border-box",
        }}
      >
        <GameBoyShell input={input} layout={layout} popoverPlacement={popoverPlacement}>
          {(gb) => (
            <PlayStage
              mapId="overworld"
              input={input}
              maxScale={3}
              maxHeight={gb.screenSlotHeight}
            />
          )}
        </GameBoyShell>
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
