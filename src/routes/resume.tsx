import { Link, createFileRoute } from "@tanstack/react-router";
import { GameBoyShell } from "../components/game/GameBoyShell";
import { PlayStage } from "../components/game/PlayStage";
import { SiteLayout } from "../components/SiteLayout";
import { useInput } from "../engine";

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

function PlayableResumeView() {
  const input = useInput({ enabled: true });

  return (
    <SiteLayout showHomeLink fullBleedMain>
      <div
        data-resume-shell-page="true"
        className="flex flex-1 flex-col items-center justify-center px-0 pt-2 pb-6 sm:px-gutter sm:py-8"
      >
        <GameBoyShell input={input}>
          <PlayStage mapId="overworld" input={input} maxScale={2} />
        </GameBoyShell>
        <p className="mt-4 hidden text-center font-mono text-xs opacity-75 sm:block">
          Arrows / WASD to walk · Z / Space / Enter to talk · X / Esc to close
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
