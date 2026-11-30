import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  DialogueOverlay,
  type DialogueOverlayHandle,
} from "../../../../components/game/DialogueOverlay";
import {
  BakedLayer,
  Camera,
  Layer,
  Sprite,
  TileLayer,
  Viewport,
  getObjects,
  useGameLoop,
  useInput,
  type Direction,
  type Input,
} from "../../../../engine";
import {
  SPRITE_LAYER_Z,
  resolveMapLayerPlans,
  type BakedLayerEntry,
} from "../../../../lib/game/baked-manifest";
import {
  createDefaultDialogueStyleConfig,
  type LoadedDialogueConfig,
} from "../../../../lib/game/dialogue-schema";
import {
  collectSceneImageUrls,
  evaluateStepWarps,
  getWarpFadeTimings,
  initialSuppressedWarpIds,
  prefersReducedMotionNow,
  preloadAndDecodeImages,
  type WarpTarget,
} from "../../../../lib/game/play-transition";
import {
  bundleToEngineTileMap,
  getMapDisplayName,
  getMapNote,
  getMapPlayerSpriteId,
  moveWithCollision,
  playerHitboxForTileSize,
  rectanglesOverlap,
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
const FALLBACK_DIALOGUE_CONFIG = createDefaultDialogueStyleConfig();

type TransitionPhase = "idle" | "fading-out" | "fading-in" | "cutting";

interface ActivePlayScene {
  bundle: LoadedMapBundle;
  spawnName?: string;
  facing?: Direction;
  nonce: number;
}

interface DialogueState {
  speaker: string;
  text: string;
}

function directionVector(dir: Direction): { x: number; y: number } {
  if (dir === "up") return { x: 0, y: -1 };
  if (dir === "down") return { x: 0, y: 1 };
  if (dir === "left") return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      resolve();
    }
  });
}

function MapPlayPage() {
  const { mapId } = Route.useParams();
  const { spawn: routeSpawn, facing: routeFacing } = Route.useSearch();
  const navigate = useNavigate();

  const [activeScene, setActiveScene] = useState<ActivePlayScene | null>(null);
  const [sprites, setSprites] = useState<Record<string, SpriteRecord>>({});
  const [dialogueUi, setDialogueUi] = useState<LoadedDialogueConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pixelSnap, setPixelSnap] = useState<"device" | "native">("device");
  const [transitionPhase, setTransitionPhase] = useState<TransitionPhase>("idle");
  const [fadeDurationMs, setFadeDurationMs] = useState(0);
  const [dialogueState, setDialogueState] = useState<DialogueState | null>(null);

  const bundleCacheRef = useRef<Map<string, LoadedMapBundle>>(new Map());
  const spritesRef = useRef<Record<string, SpriteRecord>>({});
  spritesRef.current = sprites;
  const dialogueUiRef = useRef<LoadedDialogueConfig | null>(null);
  dialogueUiRef.current = dialogueUi;

  const activeSceneRef = useRef<ActivePlayScene | null>(null);
  activeSceneRef.current = activeScene;

  const nonceRef = useRef(0);
  const warpInProgressRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogueControlRef = useRef<DialogueOverlayHandle | null>(null);

  const fetchMapBundle = useCallback(async (id: string): Promise<LoadedMapBundle> => {
    const cached = bundleCacheRef.current.get(id);
    if (cached) return cached;
    const res = await fetch(`/__cms/api/maps/${encodeURIComponent(id)}`);
    const data = (await res.json()) as LoadedMapBundle & { error?: string };
    if (!res.ok || !data.map) {
      throw new Error(data.error ?? `Failed to load map "${id}".`);
    }
    bundleCacheRef.current.set(id, data);
    return data;
  }, []);

  const ensureSpritesLoaded = useCallback(async (): Promise<Record<string, SpriteRecord>> => {
    if (Object.keys(spritesRef.current).length > 0) return spritesRef.current;
    const spRes = await fetch("/__cms/api/sprites");
    const spData = spRes.ok ? ((await spRes.json()) as { sprites?: SpriteRecord[] }) : {};
    const spMap: Record<string, SpriteRecord> = {};
    for (const sp of spData.sprites ?? []) {
      spMap[sp.id] = sp;
    }
    spritesRef.current = spMap;
    setSprites(spMap);
    return spMap;
  }, []);

  const ensureDialogueUiLoaded = useCallback(async (): Promise<LoadedDialogueConfig | null> => {
    if (dialogueUiRef.current) return dialogueUiRef.current;
    try {
      const res = await fetch("/__cms/api/dialogue");
      if (!res.ok) return null;
      const data = (await res.json()) as LoadedDialogueConfig;
      if (!data.config) return null;
      dialogueUiRef.current = data;
      setDialogueUi(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  // Preload destination maps + their images quietly in the background whenever a scene becomes active.
  useEffect(() => {
    if (!activeScene) return;
    const targetIds = new Set<string>();
    for (const layer of activeScene.bundle.map.layers) {
      if (layer.type !== "objectgroup") continue;
      for (const obj of layer.objects) {
        if (obj.type !== "warp") continue;
        const target = obj.properties?.find((p) => p.name === "targetMap")?.value;
        if (typeof target === "string" && target && target !== activeScene.bundle.id) {
          targetIds.add(target);
        }
      }
    }
    if (targetIds.size === 0) return;

    let cancelled = false;
    void (async () => {
      for (const id of targetIds) {
        if (cancelled) return;
        try {
          const targetBundle = await fetchMapBundle(id);
          if (cancelled) return;
          await preloadAndDecodeImages(collectSceneImageUrls(targetBundle, spritesRef.current));
        } catch {
          // Best-effort background preload; live warp handles errors cleanly.
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeScene, fetchMapBundle]);

  // Initial load or external URL change (back/forward or direct deep link).
  // Never runs a reset when an in-component warp already swapped `activeScene` to match the URL.
  useEffect(() => {
    if (warpInProgressRef.current) return;
    if (
      activeSceneRef.current?.bundle.id === mapId &&
      activeSceneRef.current.spawnName === routeSpawn &&
      activeSceneRef.current.facing === routeFacing
    ) {
      return;
    }

    let cancelled = false;
    if (!activeSceneRef.current) {
      setLoading(true);
    }
    setErrorMessage(null);

    void (async () => {
      try {
        const [loadedBundle, loadedSprites, loadedDialogueUi] = await Promise.all([
          fetchMapBundle(mapId),
          ensureSpritesLoaded(),
          ensureDialogueUiLoaded(),
        ]);
        const urls = collectSceneImageUrls(loadedBundle, loadedSprites);
        if (loadedDialogueUi?.tileset?.imageUrl) urls.push(loadedDialogueUi.tileset.imageUrl);
        if (loadedDialogueUi?.bitmapFontUrl) urls.push(loadedDialogueUi.bitmapFontUrl);
        if (loadedDialogueUi?.arrowSprite?.imageUrl)
          urls.push(loadedDialogueUi.arrowSprite.imageUrl);
        await preloadAndDecodeImages(urls);
        if (cancelled) return;

        nonceRef.current += 1;
        setDialogueState(null);
        setActiveScene({
          bundle: loadedBundle,
          spawnName: routeSpawn,
          facing: routeFacing,
          nonce: nonceRef.current,
        });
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
  }, [ensureDialogueUiLoaded, ensureSpritesLoaded, fetchMapBundle, mapId, routeFacing, routeSpawn]);

  const input = useInput({ enabled: true });

  // Handle warps entirely in-component: freeze input & current frame -> fade out ->
  // preload & decode destination -> atomic scene swap -> replace URL -> fade in.
  const handleWarp = useCallback(
    (warp: WarpTarget) => {
      if (warpInProgressRef.current) return;
      warpInProgressRef.current = true;

      // Freeze input immediately while keeping the current rendered scene intact.
      input.reset();
      setDialogueState(null);

      const { fadeOutMs, fadeInMs } = getWarpFadeTimings(prefersReducedMotionNow());
      if (fadeOutMs > 0) {
        setFadeDurationMs(fadeOutMs);
        setTransitionPhase("fading-out");
      } else {
        setFadeDurationMs(0);
        setTransitionPhase("cutting");
      }

      void (async () => {
        try {
          const loadDestination = (async () => {
            const [targetBundle, loadedSprites] = await Promise.all([
              fetchMapBundle(warp.targetMap),
              ensureSpritesLoaded(),
            ]);
            await preloadAndDecodeImages(collectSceneImageUrls(targetBundle, loadedSprites));
            return targetBundle;
          })();

          // Wait for both fade-out (if motion allowed) and decoded destination assets.
          // Wait one animation frame before sleeping so the CSS opacity transition has
          // started and finishes completely (opacity === 1) before swapping scenes.
          const waitFadeOut =
            fadeOutMs > 0
              ? nextAnimationFrame().then(() => sleep(fadeOutMs + 20))
              : Promise.resolve();
          const [targetBundle] = await Promise.all([loadDestination, waitFadeOut]);

          // Atomic scene swap while fully faded out (or instant cut under reduced motion).
          nonceRef.current += 1;
          const nextScene: ActivePlayScene = {
            bundle: targetBundle,
            spawnName: warp.targetSpawn,
            facing: warp.facing,
            nonce: nonceRef.current,
          };
          activeSceneRef.current = nextScene;
          setActiveScene(nextScene);

          // Sync URL in place without remounting or re-triggering spawn init.
          void navigate({
            to: "/cms/maps/$mapId/play",
            params: { mapId: warp.targetMap },
            search: { spawn: warp.targetSpawn, facing: warp.facing },
            replace: true,
          });

          // Let the new map + player at targetSpawn paint cleanly before fading in.
          await nextAnimationFrame();
          if (fadeInMs > 0) {
            await nextAnimationFrame();
            setFadeDurationMs(fadeInMs);
            setTransitionPhase("fading-in");
            await nextAnimationFrame();
            await sleep(fadeInMs + 20);
          }
        } catch (error) {
          setErrorMessage(error instanceof Error ? error.message : "Failed to load target map.");
        } finally {
          input.reset();
          setFadeDurationMs(0);
          setTransitionPhase("idle");
          warpInProgressRef.current = false;
        }
      })();
    },
    [ensureSpritesLoaded, fetchMapBundle, input, navigate],
  );

  const handleResetToSpawn = useCallback(() => {
    if (warpInProgressRef.current || !activeSceneRef.current) return;
    input.reset();
    setDialogueState(null);
    nonceRef.current += 1;
    setActiveScene({
      ...activeSceneRef.current,
      nonce: nonceRef.current,
    });
  }, [input]);

  const sceneMeta = useMemo(() => {
    if (!activeScene) return null;
    const engineMap = bundleToEngineTileMap(activeScene.bundle);
    const spawns = getObjects(engineMap, "spawn");
    const activeSpawn = (activeScene.spawnName
      ? spawns.find((s) => s.name === activeScene.spawnName)
      : undefined) ??
      spawns.find((s) => s.name === "default") ??
      spawns[0] ?? { x: 0, y: 0, properties: {} };
    const warps = getObjects(engineMap, "warp");
    const interactables = [...getObjects(engineMap, "npc"), ...getObjects(engineMap, "sign")];
    const bounds = {
      width: engineMap.width * engineMap.tileWidth,
      height: engineMap.height * engineMap.tileHeight,
    };
    return { activeSpawn, warps, interactables, bounds };
  }, [activeScene]);

  if (loading && !activeScene) {
    return (
      <div className="mx-auto w-full max-w-5xl px-gutter py-10">
        <p className="text-small">Loading play mode...</p>
      </div>
    );
  }

  if (!activeScene || !sceneMeta) {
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

  const { bundle } = activeScene;
  const displayName = getMapDisplayName(bundle.map, bundle.id);
  const mapNote = getMapNote(bundle.map);
  const frozen = transitionPhase !== "idle";

  const buttonProps = (action: Direction | "a") => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (warpInProgressRef.current) return;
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

  const { activeSpawn, warps, interactables, bounds } = sceneMeta;
  const veilOpacity = transitionPhase === "fading-out" ? 1 : 0;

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
          <button type="button" onClick={handleResetToSpawn} className="link cursor-pointer">
            Reset to spawn
          </button>
          <Link to="/cms/dialogue" className="link">
            Dialogue style
          </Link>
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

      {errorMessage ? (
        <p role="alert" className="border border-rule px-4 py-2 text-small">
          {errorMessage}
        </p>
      ) : null}

      <div
        ref={stageRef}
        data-map-id={bundle.id}
        data-transition={transitionPhase}
        data-dialogue-open={dialogueState ? "true" : "false"}
        className="grid grid-cols-1 items-start gap-8 md:grid-cols-[1fr_16rem]"
      >
        <div className="flex flex-col items-center gap-4 border border-rule p-6">
          <div className="relative w-full">
            <Viewport width={VIEWPORT_WIDTH} height={VIEWPORT_HEIGHT} maxScale={4}>
              <PlayWorld
                key={activeScene.nonce}
                scene={activeScene}
                sprites={sprites}
                input={input}
                pixelSnap={pixelSnap}
                frozen={frozen}
                freezeRef={warpInProgressRef}
                dialogueOpen={dialogueState !== null}
                stageRef={stageRef}
                onDialogueChange={setDialogueState}
                onDialogueAdvance={() => dialogueControlRef.current?.advance()}
                onWarp={handleWarp}
              />
              {dialogueState ? (
                <DialogueOverlay
                  text={dialogueState.text}
                  speaker={dialogueState.speaker}
                  config={dialogueUi?.config ?? FALLBACK_DIALOGUE_CONFIG}
                  tileset={dialogueUi?.tileset ?? null}
                  bitmapFontUrl={dialogueUi?.bitmapFontUrl ?? null}
                  arrowSprite={dialogueUi?.arrowSprite ?? null}
                  controlRef={dialogueControlRef}
                  onClose={() => setDialogueState(null)}
                />
              ) : null}
              {/* Game Boy-style blackout transition curtain inside the stage */}
              <div
                aria-hidden="true"
                data-engine="warp-veil"
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 1000,
                  backgroundColor: "#111210",
                  opacity: veilOpacity,
                  pointerEvents: "none",
                  transition:
                    fadeDurationMs > 0 ? `opacity ${fadeDurationMs}ms ease-in-out` : "none",
                }}
              />
            </Viewport>
          </div>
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
                ({activeSpawn.x}, {activeSpawn.y}) px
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
    </div>
  );
}

function PlayWorld({
  scene,
  sprites,
  input,
  pixelSnap,
  frozen,
  freezeRef,
  dialogueOpen,
  stageRef,
  onDialogueChange,
  onDialogueAdvance,
  onWarp,
}: {
  scene: ActivePlayScene;
  sprites: Record<string, SpriteRecord>;
  input: Input;
  pixelSnap: "device" | "native";
  frozen: boolean;
  freezeRef: React.RefObject<boolean>;
  dialogueOpen: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onDialogueChange: React.Dispatch<React.SetStateAction<DialogueState | null>>;
  onDialogueAdvance: () => void;
  onWarp: (warp: WarpTarget) => void;
}) {
  const { bundle, spawnName, facing: requestedFacing } = scene;
  const engineMap = useMemo(() => bundleToEngineTileMap(bundle), [bundle]);
  const layerPlans = useMemo(() => resolveMapLayerPlans(bundle.map), [bundle.map]);
  const tileLayersByName = useMemo(() => {
    const byName = new Map(engineMap.tileLayers.map((layer) => [layer.name, layer]));
    return byName;
  }, [engineMap]);
  const bakedLayersByIndex = useMemo(() => {
    const byIndex = new Map<number, BakedLayerEntry>();
    if (bundle.bakedFresh && bundle.baked) {
      for (const entry of bundle.baked.layers) {
        byIndex.set(entry.layerIndex, entry);
      }
    }
    return byIndex;
  }, [bundle.baked, bundle.bakedFresh]);

  useEffect(() => {
    if (import.meta.env.DEV && !bundle.bakedFresh) {
      console.warn(
        `[play] Baked tilemap layers for "${bundle.id}" unavailable (${bundle.bakedReason ?? "missing or stale"}); falling back to live DOM <TileLayer>.`,
      );
    }
  }, [bundle.bakedFresh, bundle.bakedReason, bundle.id]);

  const playerSpriteRec = useMemo(() => {
    const id = getMapPlayerSpriteId(bundle.map);
    return sprites[id] ?? sprites.player ?? sprites["starter-player"] ?? Object.values(sprites)[0];
  }, [bundle.map, sprites]);

  const spawn = useMemo(() => {
    const spawns = getObjects(engineMap, "spawn");
    if (spawnName) {
      const exact = spawns.find((s) => s.name === spawnName);
      if (exact) return exact;
    }
    return spawns.find((s) => s.name === "default") ?? spawns[0] ?? { x: 0, y: 0, properties: {} };
  }, [engineMap, spawnName]);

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

  // Any warp overlapped on arrival stays suppressed until the player steps off it.
  const suppressedWarpsRef = useRef<Set<number>>(
    initialSuppressedWarpIds({ x: spawn.x, y: spawn.y }, hitbox, warps),
  );

  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  const dialogueOpenRef = useRef(dialogueOpen);
  dialogueOpenRef.current = dialogueOpen;

  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.dataset.playerX = String(Math.round(playerRef.current.x));
      stageRef.current.dataset.playerY = String(Math.round(playerRef.current.y));
    }
  }, [stageRef]);

  useGameLoop((dt) => {
    // Freeze the player on their exact last walking frame while fading/warping.
    if (frozenRef.current || freezeRef.current) return;

    const state = playerRef.current;

    if (dialogueOpenRef.current) {
      if (input.consume("a") || input.consume("start")) {
        onDialogueAdvance();
      } else if (input.consume("b")) {
        onDialogueChange(null);
      }
      return;
    }

    if (input.consume("a") || input.consume("start")) {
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
          onDialogueChange({
            speaker: obj.name || (obj.type === "sign" ? "Sign" : "NPC"),
            text,
          });
          return;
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

      const { triggered, nextSuppressed } = evaluateStepWarps(
        { x: state.x, y: state.y },
        hitbox,
        warps,
        suppressedWarpsRef.current,
      );
      suppressedWarpsRef.current = nextSuppressed;
      if (triggered) {
        onWarp(triggered);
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

  return (
    <Camera follow={followPlayer} bounds={bounds} pixelSnap={pixelSnap}>
      {layerPlans.map((plan) => {
        const baked = plan.bake ? bakedLayersByIndex.get(plan.layerIndex) : undefined;
        if (baked) {
          return (
            <BakedLayer
              key={`baked-${plan.layerIndex}-${plan.slug}`}
              name={baked.name}
              chunks={baked.chunks}
              z={plan.z}
              opacity={plan.opacity}
              animation={
                baked.animation?.animated
                  ? { frames: baked.animation.frames, clockMs: baked.animation.clockMs }
                  : undefined
              }
            />
          );
        }
        const liveLayer = tileLayersByName.get(plan.name);
        if (!liveLayer) return null;
        return (
          <TileLayer
            key={`live-${plan.layerIndex}-${plan.name}`}
            map={engineMap}
            layer={liveLayer}
            z={plan.z}
          />
        );
      })}
      <Layer z={SPRITE_LAYER_Z}>
        {interactables.map((obj) => {
          const spId = typeof obj.properties.spriteId === "string" ? obj.properties.spriteId : "";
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
  );
}
