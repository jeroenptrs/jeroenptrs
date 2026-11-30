import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Camera,
  Layer,
  Sprite,
  TileLayer,
  Viewport,
  getObjects,
  getTileLayer,
  useGameLoop,
  useInput,
  type Direction,
} from "../../../../engine";
import {
  clampPlayerPosition,
  toEngineTileMap,
  type ResumeMapDocument,
} from "../../../../lib/game/map-schema";
import { PLAYER_SPRITE } from "../../../../lib/game/tilesets";

export const Route = createFileRoute("/cms/maps/$mapId/play")({
  head: () => ({
    meta: [{ title: "Play Map — Local CMS" }],
  }),
  component: MapPlayPage,
});

const VIEWPORT_WIDTH = 160;
const VIEWPORT_HEIGHT = 144;
const PLAYER_SPEED = 60; // native pixels per second
const WALK_STEP_SECONDS = 0.16;

const DIRECTION_COLUMN: Record<Direction, number> = {
  down: 0,
  up: 1,
  left: 2,
  right: 3,
};

function MapPlayPage() {
  const { mapId } = Route.useParams();
  const [map, setMap] = useState<ResumeMapDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pixelSnap, setPixelSnap] = useState<"device" | "native">("device");
  const [resetTick, setResetTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);

    void (async () => {
      try {
        const response = await fetch(`/__cms/api/maps/${encodeURIComponent(mapId)}`);
        const data = (await response.json()) as {
          map?: ResumeMapDocument;
          error?: string;
        };
        if (!response.ok || !data.map) {
          throw new Error(data.error ?? "Failed to load map.");
        }
        if (!cancelled) {
          setMap(data.map);
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(error instanceof Error ? error.message : "Failed to load map.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapId]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-5xl px-gutter py-10">
        <p className="text-small">Loading play mode...</p>
      </div>
    );
  }

  if (!map) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-gutter py-10">
        <p role="alert" className="text-small">
          {errorMessage ?? "Map not found."}
        </p>
        <Link to="/cms/maps" className="link self-start text-small">
          Back to maps
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-gutter py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2 text-xs">
            <Link to="/cms/maps" className="link">
              Maps
            </Link>
            <span>/</span>
            <Link to="/cms/maps/$mapId" params={{ mapId: map.id }} className="link font-mono">
              {map.id}
            </Link>
            <span>/</span>
            <span>play</span>
          </div>
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            {map.name}
          </h1>
          <p className="font-mono text-xs tabular-nums">
            {map.width} × {map.height} tiles · viewport {VIEWPORT_WIDTH} × {VIEWPORT_HEIGHT} native
            px
          </p>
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
            onClick={() => setResetTick((prev) => prev + 1)}
            className="link cursor-pointer"
          >
            Reset to spawn
          </button>
          <Link
            to="/cms/maps/$mapId"
            params={{ mapId: map.id }}
            className="border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover"
          >
            Back to editor
          </Link>
        </div>
      </div>

      <PlayStage key={`${map.id}-${resetTick}`} map={map} pixelSnap={pixelSnap} />
    </div>
  );
}

function PlayStage({ map, pixelSnap }: { map: ResumeMapDocument; pixelSnap: "device" | "native" }) {
  const engineMap = useMemo(() => toEngineTileMap(map), [map]);
  const groundLayer = useMemo(
    () => getTileLayer(engineMap, "ground") ?? engineMap.tileLayers[0],
    [engineMap],
  );
  const overheadLayer = useMemo(() => getTileLayer(engineMap, "overhead"), [engineMap]);
  const spawn = useMemo(() => {
    const spawns = getObjects(engineMap, "spawn");
    return spawns.find((item) => item.name === "default") ?? spawns[0] ?? { x: 0, y: 0 };
  }, [engineMap]);

  const bounds = useMemo(
    () => ({
      width: engineMap.width * engineMap.tileWidth,
      height: engineMap.height * engineMap.tileHeight,
    }),
    [engineMap],
  );

  const input = useInput({ enabled: true });

  const playerRef = useRef<{
    x: number;
    y: number;
    frame: number;
    facing: Direction;
    walkTimer: number;
    walkPhase: 0 | 1;
  }>({
    x: spawn.x,
    y: spawn.y,
    frame: DIRECTION_COLUMN.down,
    facing: "down",
    walkTimer: 0,
    walkPhase: 0,
  });

  useGameLoop((dt) => {
    const move = input.vector();
    const dir = input.direction();
    const state = playerRef.current;

    if (dir !== null) {
      state.facing = dir;
    }

    if (move.x !== 0 || move.y !== 0) {
      const clamped = clampPlayerPosition(
        {
          x: state.x + move.x * PLAYER_SPEED * dt,
          y: state.y + move.y * PLAYER_SPEED * dt,
        },
        map,
        PLAYER_SPRITE,
      );
      state.x = clamped.x;
      state.y = clamped.y;

      state.walkTimer += dt;
      if (state.walkTimer >= WALK_STEP_SECONDS) {
        state.walkTimer -= WALK_STEP_SECONDS;
        state.walkPhase = state.walkPhase === 0 ? 1 : 0;
      }
      const row = state.walkPhase === 0 ? 1 : 2;
      state.frame = row * PLAYER_SPRITE.columns + DIRECTION_COLUMN[state.facing];
    } else {
      state.walkTimer = 0;
      state.frame = DIRECTION_COLUMN[state.facing];
    }
  });

  const followPlayer = useCallback(
    () => ({
      x: playerRef.current.x + PLAYER_SPRITE.width / 2,
      y: playerRef.current.y + PLAYER_SPRITE.height / 2,
    }),
    [],
  );

  const trackPlayer = useCallback(
    () => ({
      x: playerRef.current.x,
      y: playerRef.current.y,
      frame: playerRef.current.frame,
    }),
    [],
  );

  const dpadProps = (direction: Direction) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      input.press(direction);
    },
    onPointerUp: () => {
      input.release(direction);
    },
    onPointerCancel: () => {
      input.release(direction);
    },
    onLostPointerCapture: () => {
      input.release(direction);
    },
  });

  return (
    <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[1fr_15rem]">
      <div className="flex flex-col items-center gap-3 border border-rule p-6">
        <Viewport width={VIEWPORT_WIDTH} height={VIEWPORT_HEIGHT} maxScale={4}>
          <Camera follow={followPlayer} bounds={bounds} pixelSnap={pixelSnap}>
            {groundLayer ? <TileLayer map={engineMap} layer={groundLayer} z={0} /> : null}
            <Layer z={1}>
              <Sprite
                sheet={PLAYER_SPRITE.sheet}
                width={PLAYER_SPRITE.width}
                height={PLAYER_SPRITE.height}
                columns={PLAYER_SPRITE.columns}
                track={trackPlayer}
                label="Player"
              />
            </Layer>
            {overheadLayer ? <TileLayer map={engineMap} layer={overheadLayer} z={2} /> : null}
          </Camera>
        </Viewport>
      </div>

      <aside className="flex flex-col gap-6 border border-rule p-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-small font-semibold">Controls</h2>
          <p className="text-xs">
            Use <span className="font-mono">Arrow keys</span> or{" "}
            <span className="font-mono">WASD</span> to walk around. Movement is clamped to map
            bounds (collision & dialogue come in v2).
          </p>
        </div>

        <div className="flex flex-col items-center gap-2">
          <span className="text-xs font-medium">D-pad</span>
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
              {...dpadProps("up")}
              className="flex h-10 w-10 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
            >
              ↑
            </button>
            <span />
            <button
              type="button"
              aria-label="Move left"
              {...dpadProps("left")}
              className="flex h-10 w-10 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
            >
              ←
            </button>
            <span className="flex h-10 w-10 items-center justify-center border border-rule/50 text-xs">
              ·
            </span>
            <button
              type="button"
              aria-label="Move right"
              {...dpadProps("right")}
              className="flex h-10 w-10 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
            >
              →
            </button>
            <span />
            <button
              type="button"
              aria-label="Move down"
              {...dpadProps("down")}
              className="flex h-10 w-10 cursor-pointer items-center justify-center border border-rule bg-page font-mono text-small text-ink hover:border-link-hover active:bg-ink active:text-page"
            >
              ↓
            </button>
            <span />
          </div>
        </div>

        <dl className="flex flex-col gap-1 border-t border-rule pt-4 font-mono text-xs tabular-nums">
          <div className="flex justify-between">
            <dt>Spawn</dt>
            <dd>
              ({spawn.x}, {spawn.y}) px
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>Bounds</dt>
            <dd>
              {bounds.width} × {bounds.height} px
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>Tileset</dt>
            <dd>{map.tilesetId}</dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}
