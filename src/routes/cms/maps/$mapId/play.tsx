import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Camera,
  Layer,
  Sprite,
  TileLayer,
  Viewport,
  getObjects,
  useGameLoop,
  useInput,
  type Direction,
} from "../../../../engine";
import {
  bundleToEngineTileMap,
  getMapDisplayName,
  getMapNote,
  getMapPlayerSpriteId,
  moveWithCollision,
  playerHitboxForTileSize,
  rectanglesOverlap,
  splitDialoguePages,
  type LoadedMapBundle,
  type SpriteRecord,
} from "../../../../lib/game/tiled-schema";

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

const VIEWPORT_WIDTH = 160;
const VIEWPORT_HEIGHT = 144;
const PLAYER_SPEED = 56; // native pixels per second
const WALK_STEP_SECONDS = 0.16;

function directionVector(dir: Direction): { x: number; y: number } {
  if (dir === "up") return { x: 0, y: -1 };
  if (dir === "down") return { x: 0, y: 1 };
  if (dir === "left") return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

function MapPlayPage() {
  const { mapId } = Route.useParams();
  const { spawn: requestedSpawn, facing: requestedFacing } = Route.useSearch();
  const navigate = useNavigate();

  const [bundle, setBundle] = useState<LoadedMapBundle | null>(null);
  const [sprites, setSprites] = useState<Record<string, SpriteRecord>>({});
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
        const [mapRes, spRes] = await Promise.all([
          fetch(`/__cms/api/maps/${encodeURIComponent(mapId)}`),
          fetch("/__cms/api/sprites"),
        ]);
        const data = (await mapRes.json()) as LoadedMapBundle & { error?: string };
        if (!mapRes.ok || !data.map) {
          throw new Error(data.error ?? "Failed to load map.");
        }
        const spData = spRes.ok ? ((await spRes.json()) as { sprites?: SpriteRecord[] }) : {};
        if (cancelled) return;

        const spMap: Record<string, SpriteRecord> = {};
        for (const sp of spData.sprites ?? []) {
          spMap[sp.id] = sp;
        }
        setSprites(spMap);
        setBundle(data);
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

  const handleWarp = useCallback(
    (targetMap: string, targetSpawn: string, facing?: Direction) => {
      void navigate({
        to: "/cms/maps/$mapId/play",
        params: { mapId: targetMap },
        search: { spawn: targetSpawn, facing },
      });
    },
    [navigate],
  );

  if (loading && !bundle) {
    return (
      <div className="mx-auto w-full max-w-5xl px-gutter py-10">
        <p className="text-small">Loading play mode...</p>
      </div>
    );
  }

  if (!bundle) {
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

  const displayName = getMapDisplayName(bundle.map, bundle.id);
  const mapNote = getMapNote(bundle.map);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-gutter py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2 text-xs">
            <Link to="/cms/maps" className="link">
              Maps
            </Link>
            <span>/</span>
            <Link to="/cms/maps/$mapId" params={{ mapId: bundle.id }} className="link font-mono">
              {bundle.id}
            </Link>
            <span>/</span>
            <span>play</span>
          </div>
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            {displayName}
          </h1>
          <p className="font-mono text-xs tabular-nums">
            {bundle.map.width}×{bundle.map.height} tiles ({bundle.map.tilewidth}×
            {bundle.map.tileheight}px) · viewport {VIEWPORT_WIDTH}×{VIEWPORT_HEIGHT} native px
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
            params={{ mapId: bundle.id }}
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

      <PlayStage
        key={`${bundle.id}-${requestedSpawn ?? "default"}-${resetTick}`}
        bundle={bundle}
        sprites={sprites}
        requestedSpawn={requestedSpawn}
        requestedFacing={requestedFacing}
        pixelSnap={pixelSnap}
        onWarp={handleWarp}
      />
    </div>
  );
}

function PlayStage({
  bundle,
  sprites,
  requestedSpawn,
  requestedFacing,
  pixelSnap,
  onWarp,
}: {
  bundle: LoadedMapBundle;
  sprites: Record<string, SpriteRecord>;
  requestedSpawn?: string;
  requestedFacing?: Direction;
  pixelSnap: "device" | "native";
  onWarp: (targetMap: string, targetSpawn: string, facing?: Direction) => void;
}) {
  const engineMap = useMemo(() => bundleToEngineTileMap(bundle), [bundle]);
  const visualLayers = useMemo(
    () => engineMap.tileLayers.filter((layer) => layer.visible && layer.name !== "collision"),
    [engineMap],
  );

  const playerSpriteRec = useMemo(() => {
    const id = getMapPlayerSpriteId(bundle.map);
    return sprites[id] ?? sprites.player ?? sprites["starter-player"] ?? Object.values(sprites)[0];
  }, [bundle.map, sprites]);

  const spawn = useMemo(() => {
    const spawns = getObjects(engineMap, "spawn");
    if (requestedSpawn) {
      const exact = spawns.find((s) => s.name === requestedSpawn);
      if (exact) return exact;
    }
    return spawns.find((s) => s.name === "default") ?? spawns[0] ?? { x: 0, y: 0, properties: {} };
  }, [engineMap, requestedSpawn]);

  const warps = useMemo(() => getObjects(engineMap, "warp"), [engineMap]);
  const interactables = useMemo(
    () => [...getObjects(engineMap, "npc"), ...getObjects(engineMap, "sign")],
    [engineMap],
  );

  const bounds = useMemo(
    () => ({
      width: engineMap.width * engineMap.tileWidth,
      height: engineMap.height * engineMap.tileHeight,
    }),
    [engineMap],
  );

  const spriteSize = useMemo(
    () => ({
      width: playerSpriteRec?.sprite.frameWidth ?? 16,
      height: playerSpriteRec?.sprite.frameHeight ?? 16,
    }),
    [playerSpriteRec],
  );

  const hitbox = useMemo(
    () => playerHitboxForTileSize(engineMap.tileWidth, engineMap.tileHeight),
    [engineMap.tileHeight, engineMap.tileWidth],
  );

  const initialFacing: Direction =
    requestedFacing ??
    (spawn.properties.facing === "up" ||
    spawn.properties.facing === "down" ||
    spawn.properties.facing === "left" ||
    spawn.properties.facing === "right"
      ? spawn.properties.facing
      : "down");

  const input = useInput({ enabled: true });

  const [dialogueState, setDialogueState] = useState<{
    speaker: string;
    pages: string[];
    index: number;
  } | null>(null);
  const dialogueOpenRef = useRef(false);
  dialogueOpenRef.current = dialogueState !== null;

  const warpingRef = useRef(false);
  // Prevent immediate re-warp if a spawn sits touching a warp edge.
  const warpCooldownRef = useRef(0.25);

  const getSpriteFrame = useCallback(
    (facing: Direction, moving: boolean, walkIndex: number) => {
      const dirCfg = playerSpriteRec?.sprite.directions[facing];
      if (!dirCfg) return { frame: 0, flipX: false };
      if (!moving) return { frame: dirCfg.idle, flipX: Boolean(dirCfg.flipX) };
      const frames = dirCfg.walk.length > 0 ? dirCfg.walk : [dirCfg.idle];
      return {
        frame: frames[walkIndex % frames.length] ?? dirCfg.idle,
        flipX: Boolean(dirCfg.flipX),
      };
    },
    [playerSpriteRec],
  );

  const initialFrame = getSpriteFrame(initialFacing, false, 0);
  const playerRef = useRef({
    x: spawn.x,
    y: spawn.y,
    frame: initialFrame.frame,
    flipX: initialFrame.flipX,
    facing: initialFacing,
    walkTimer: 0,
    walkStep: 0,
  });

  const stageRef = useRef<HTMLDivElement>(null);

  useGameLoop((dt) => {
    const state = playerRef.current;

    if (warpCooldownRef.current > 0) {
      warpCooldownRef.current = Math.max(0, warpCooldownRef.current - dt);
    }

    // Dialogue advance / close
    if (dialogueOpenRef.current) {
      if (input.consume("a")) {
        setDialogueState((prev) => {
          if (!prev) return null;
          if (prev.index + 1 < prev.pages.length) {
            return { ...prev, index: prev.index + 1 };
          }
          return null;
        });
      } else if (input.consume("b")) {
        setDialogueState(null);
      }
      return;
    }

    // Interact with facing / nearby NPC or sign
    if (input.consume("a")) {
      const fv = directionVector(state.facing);
      const probe = {
        x: state.x + hitbox.offsetX + fv.x * 8 - 2,
        y: state.y + hitbox.offsetY + fv.y * 8 - 2,
        width: hitbox.width + 4,
        height: hitbox.height + 4,
      };
      for (const obj of interactables) {
        const text = typeof obj.properties.dialogue === "string" ? obj.properties.dialogue : "";
        if (!text.trim()) continue;
        const box = {
          x: obj.x,
          y: obj.y,
          width: Math.max(8, obj.width || 16),
          height: Math.max(8, obj.height || 16),
        };
        if (rectanglesOverlap(probe, box)) {
          const pages = splitDialoguePages(text);
          if (pages.length > 0) {
            setDialogueState({
              speaker: obj.name || (obj.type === "sign" ? "Sign" : "NPC"),
              pages,
              index: 0,
            });
            return;
          }
        }
      }
    }

    const move = input.vector();
    const dir = input.direction();
    if (dir !== null) {
      state.facing = dir;
    }

    if (move.x !== 0 || move.y !== 0) {
      const next = moveWithCollision(
        engineMap,
        { x: state.x, y: state.y },
        move.x * PLAYER_SPEED * dt,
        move.y * PLAYER_SPEED * dt,
        spriteSize,
        hitbox,
      );
      state.x = next.x;
      state.y = next.y;

      state.walkTimer += dt;
      if (state.walkTimer >= WALK_STEP_SECONDS) {
        state.walkTimer -= WALK_STEP_SECONDS;
        state.walkStep += 1;
      }
      const anim = getSpriteFrame(state.facing, true, state.walkStep);
      state.frame = anim.frame;
      state.flipX = anim.flipX;

      if (stageRef.current) {
        stageRef.current.dataset.playerX = String(Math.round(state.x));
        stageRef.current.dataset.playerY = String(Math.round(state.y));
      }

      // Check step warps
      if (!warpingRef.current && warpCooldownRef.current <= 0) {
        const feet = {
          x: state.x + hitbox.offsetX,
          y: state.y + hitbox.offsetY,
          width: hitbox.width,
          height: hitbox.height,
        };
        for (const warp of warps) {
          const trigger =
            typeof warp.properties.trigger === "string" ? warp.properties.trigger : "step";
          if (trigger !== "step") continue;
          const targetMap =
            typeof warp.properties.targetMap === "string" ? warp.properties.targetMap : "";
          const targetSpawn =
            typeof warp.properties.targetSpawn === "string"
              ? warp.properties.targetSpawn
              : "default";
          if (!targetMap) continue;
          const warpRect = {
            x: warp.x,
            y: warp.y,
            width: Math.max(8, warp.width),
            height: Math.max(8, warp.height),
          };
          if (rectanglesOverlap(feet, warpRect)) {
            warpingRef.current = true;
            const facing =
              warp.properties.facing === "up" ||
              warp.properties.facing === "down" ||
              warp.properties.facing === "left" ||
              warp.properties.facing === "right"
                ? warp.properties.facing
                : undefined;
            onWarp(targetMap, targetSpawn, facing);
            return;
          }
        }
      }
    } else {
      state.walkTimer = 0;
      const idle = getSpriteFrame(state.facing, false, 0);
      state.frame = idle.frame;
      state.flipX = idle.flipX;
    }
  });

  const followPlayer = useCallback(
    () => ({
      x: playerRef.current.x + spriteSize.width / 2,
      y: playerRef.current.y + spriteSize.height / 2,
    }),
    [spriteSize.height, spriteSize.width],
  );

  const trackPlayer = useCallback(
    () => ({
      x: playerRef.current.x,
      y: playerRef.current.y,
      frame: playerRef.current.frame,
      flipX: playerRef.current.flipX,
    }),
    [],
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

  return (
    <div
      ref={stageRef}
      data-map-id={bundle.id}
      data-player-x={Math.round(spawn.x)}
      data-player-y={Math.round(spawn.y)}
      data-dialogue-open={dialogueState ? "true" : "false"}
      className="grid grid-cols-1 items-start gap-8 md:grid-cols-[1fr_16rem]"
    >
      <div className="flex flex-col items-center gap-4 border border-rule p-6">
        <Viewport width={VIEWPORT_WIDTH} height={VIEWPORT_HEIGHT} maxScale={4}>
          <Camera follow={followPlayer} bounds={bounds} pixelSnap={pixelSnap}>
            {visualLayers.map((layer, index) => (
              <TileLayer key={layer.name} map={engineMap} layer={layer} z={index} />
            ))}
            <Layer z={visualLayers.length + 1}>
              {interactables.map((obj) => {
                const spId =
                  typeof obj.properties.spriteId === "string" ? obj.properties.spriteId : "";
                if (!spId) return null;
                const sp = sprites[spId];
                if (!sp) return null;
                const facing: Direction =
                  obj.properties.facing === "up" ||
                  obj.properties.facing === "down" ||
                  obj.properties.facing === "left" ||
                  obj.properties.facing === "right"
                    ? obj.properties.facing
                    : "down";
                const dirCfg = sp.sprite.directions[facing];
                return (
                  <Sprite
                    key={obj.id}
                    sheet={sp.imageUrl}
                    width={sp.sprite.frameWidth}
                    height={sp.sprite.frameHeight}
                    columns={sp.sprite.columns}
                    margin={sp.sprite.margin}
                    spacing={sp.sprite.spacing}
                    x={obj.x}
                    y={obj.y}
                    frame={dirCfg?.idle ?? 0}
                    flipX={Boolean(dirCfg?.flipX)}
                    label={obj.name || obj.type}
                  />
                );
              })}
              {playerSpriteRec ? (
                <Sprite
                  sheet={playerSpriteRec.imageUrl}
                  width={playerSpriteRec.sprite.frameWidth}
                  height={playerSpriteRec.sprite.frameHeight}
                  columns={playerSpriteRec.sprite.columns}
                  margin={playerSpriteRec.sprite.margin}
                  spacing={playerSpriteRec.sprite.spacing}
                  track={trackPlayer}
                  label="Player"
                />
              ) : null}
            </Layer>
          </Camera>
        </Viewport>

        {dialogueState ? (
          <div
            role="dialog"
            aria-label={`Dialogue: ${dialogueState.speaker}`}
            className="flex w-full max-w-[640px] flex-col gap-2 border-2 border-ink bg-page p-4"
          >
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold">{dialogueState.speaker}</span>
              <span className="font-mono tabular-nums">
                {dialogueState.index + 1} / {dialogueState.pages.length}
              </span>
            </div>
            <p className="whitespace-pre-line font-mono text-small leading-relaxed">
              {dialogueState.pages[dialogueState.index]}
            </p>
            <div className="flex items-baseline justify-end gap-4 text-xs">
              <button
                type="button"
                onClick={() => setDialogueState(null)}
                className="link cursor-pointer"
              >
                Close (Esc)
              </button>
              <button
                type="button"
                onClick={() =>
                  setDialogueState((prev) =>
                    prev && prev.index + 1 < prev.pages.length
                      ? { ...prev, index: prev.index + 1 }
                      : null,
                  )
                }
                className="cursor-pointer border border-ink bg-ink px-3 py-1 font-medium text-page"
              >
                {dialogueState.index + 1 < dialogueState.pages.length ? "Next (A / Space)" : "Done"}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <aside className="flex flex-col gap-5 border border-rule p-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-small font-semibold">Controls</h2>
          <p className="text-xs">
            <span className="font-mono">Arrows / WASD</span> walk (collision enforced, step warps
            active). <span className="font-mono">Z / Space / A</span> interact &amp; advance
            dialogue.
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
            <span className="flex h-9 w-9 items-center justify-center border border-rule/50 text-xs">
              ·
            </span>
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
              {bounds.width}×{bounds.height} px
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>Warps</dt>
            <dd>{warps.length}</dd>
          </div>
          <div className="flex justify-between">
            <dt>NPCs / signs</dt>
            <dd>{interactables.length}</dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}
