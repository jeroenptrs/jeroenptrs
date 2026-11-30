import { useCallback, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  GAME_VIEWPORT_HEIGHT,
  GAME_VIEWPORT_WIDTH,
  PlayStage,
  type PlayStageSceneInfo,
} from "../../../../components/game/PlayStage";
import { useInput, type Direction } from "../../../../engine";

export const Route = createFileRoute("/cms/maps/$mapId/play")({
  validateSearch: (search: Record<string, unknown>): { spawn?: string; facing?: Direction } => ({
    ...(typeof search.spawn === "string" ? { spawn: search.spawn } : {}),
    ...(search.facing === "up" ||
    search.facing === "down" ||
    search.facing === "left" ||
    search.facing === "right"
      ? { facing: search.facing }
      : {}),
  }),
  head: () => ({
    meta: [{ title: "Play Map — Local CMS" }],
  }),
  component: MapPlayPage,
});

function MapPlayPage() {
  const { mapId } = Route.useParams();
  const { spawn: routeSpawn, facing: routeFacing } = Route.useSearch();
  const navigate = useNavigate();

  const input = useInput({ enabled: true });
  const [pixelSnap, setPixelSnap] = useState<"device" | "native">("device");
  const [resetNonce, setResetNonce] = useState(0);
  const [sceneInfo, setSceneInfo] = useState<PlayStageSceneInfo | null>(null);

  const handleWarpNavigate = useCallback(
    (target: { mapId: string; spawn: string; facing?: Direction }) => {
      void navigate({
        to: "/cms/maps/$mapId/play",
        params: { mapId: target.mapId },
        search: { spawn: target.spawn, facing: target.facing },
        replace: true,
      });
    },
    [navigate],
  );

  const buttonProps = (action: Direction | "a") => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      input.press(action);
    },
    onPointerUp: () => {
      input.release(action);
    },
    onPointerCancel: () => {
      input.release(action);
    },
    onLostPointerCapture: () => {
      input.release(action);
    },
  });

  const activeMapId = sceneInfo?.mapId ?? mapId;
  const displayName = sceneInfo?.displayName ?? mapId;
  const mapNote = sceneInfo?.mapNote ?? "";

  return (
    <div data-cms-page="map-play" className="flex w-full flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2 text-xs">
            <Link to="/cms/maps" className="link">
              Maps
            </Link>
            <span>/</span>
            <Link to="/cms/maps/$mapId" params={{ mapId: activeMapId }} className="link font-mono">
              {activeMapId}
            </Link>
            <span>/</span>
            <span>play</span>
          </div>
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            {displayName}
          </h1>
          {sceneInfo && sceneInfo.tilesWidth > 0 ? (
            <p className="font-mono text-xs tabular-nums">
              {sceneInfo.tilesWidth}×{sceneInfo.tilesHeight} tiles ({sceneInfo.tileWidth}×
              {sceneInfo.tileHeight}px), viewport {GAME_VIEWPORT_WIDTH}×{GAME_VIEWPORT_HEIGHT}{" "}
              native px
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-baseline gap-4 text-small">
          <button
            type="button"
            onClick={() => setPixelSnap((prev) => (prev === "device" ? "native" : "device"))}
            className="link cursor-pointer"
          >
            Snap: {pixelSnap}
          </button>
          <button
            type="button"
            onClick={() => setResetNonce((n) => n + 1)}
            className="link cursor-pointer"
          >
            Reset to spawn
          </button>
          <Link to="/cms/dialogue" className="link">
            Dialogue style
          </Link>
          <Link
            to="/cms/maps/$mapId"
            params={{ mapId: activeMapId }}
            className="border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover"
          >
            Back to editor
          </Link>
        </div>
      </div>

      {mapNote ? (
        <p className="border border-rule px-4 py-2 text-xs">
          <strong>Note:</strong> {mapNote}
        </p>
      ) : null}

      {sceneInfo?.error ? (
        <p role="alert" className="border border-rule px-4 py-2 text-small">
          {sceneInfo.error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex flex-col items-center gap-4 border border-rule p-6">
          <PlayStage
            mapId={mapId}
            spawn={routeSpawn}
            facing={routeFacing}
            input={input}
            pixelSnap={pixelSnap}
            maxScale={4}
            resetNonce={resetNonce}
            onWarpNavigate={handleWarpNavigate}
            onSceneInfo={setSceneInfo}
          />
        </div>

        <aside className="flex flex-col gap-5 border border-rule p-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-small font-semibold">Controls</h2>
            <p className="text-xs">
              <span className="font-mono">Arrows / WASD</span> walk (collision enforced, step warps
              active). <span className="font-mono">Z / Space / Enter / A</span> interact, skip
              reveal &amp; advance dialogue. <span className="font-mono">X / Esc</span> close.
            </p>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div
              role="group"
              aria-label="On-screen directional pad"
              className="grid grid-cols-3 gap-1.5 select-none"
              style={{ touchAction: "none" }}
            >
              <span />
              <button
                type="button"
                aria-label="Move up"
                {...buttonProps("up")}
                className="flex h-9 w-9 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
              >
                ↑
              </button>
              <span />
              <button
                type="button"
                aria-label="Move left"
                {...buttonProps("left")}
                className="flex h-9 w-9 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
              >
                ←
              </button>
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center border border-rule/50"
              />
              <button
                type="button"
                aria-label="Move right"
                {...buttonProps("right")}
                className="flex h-9 w-9 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
              >
                →
              </button>
              <span />
              <button
                type="button"
                aria-label="Move down"
                {...buttonProps("down")}
                className="flex h-9 w-9 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
              >
                ↓
              </button>
              <span />
            </div>

            <button
              type="button"
              aria-label="Interact (A)"
              {...buttonProps("a")}
              className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center border border-ink bg-page font-mono text-small font-semibold text-ink hover:border-link-hover hover:text-link-hover active:bg-ink active:text-page"
            >
              A
            </button>
          </div>

          {sceneInfo && sceneInfo.tilesWidth > 0 ? (
            <dl className="flex flex-col gap-1 border-t border-rule pt-4 font-mono text-xs tabular-nums">
              <div className="flex justify-between">
                <dt>Spawn</dt>
                <dd>
                  ({sceneInfo.spawn.x}, {sceneInfo.spawn.y}) px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt>Bounds</dt>
                <dd>
                  {sceneInfo.bounds.width}×{sceneInfo.bounds.height} px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt>Warps</dt>
                <dd>{sceneInfo.warpsCount}</dd>
              </div>
              <div className="flex justify-between">
                <dt>NPCs / signs</dt>
                <dd>{sceneInfo.interactablesCount}</dd>
              </div>
            </dl>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
