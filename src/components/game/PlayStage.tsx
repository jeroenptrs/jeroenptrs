import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BakedLayer,
  Camera,
  Layer,
  Sprite,
  TileLayer,
  Viewport,
  getObjects,
  useGameLoop,
  type Direction,
  type Input,
} from "../../engine";
import {
  SPRITE_LAYER_Z,
  resolveMapLayerPlans,
  type BakedLayerEntry,
} from "../../lib/game/baked-manifest";
import {
  createDefaultDialogueStyleConfig,
  type LoadedDialogueConfig,
} from "../../lib/game/dialogue-schema";
import {
  isObjectInteractable,
  normalizeSpriteId,
  resolveObjectDefaultFacing,
  runInteractScript,
} from "../../lib/game/interact-script";
import {
  collectSceneImageUrls,
  evaluateStepWarps,
  getWarpFadeTimings,
  initialSuppressedWarpIds,
  prefersReducedMotionNow,
  preloadAndDecodeImages,
  type WarpTarget,
} from "../../lib/game/play-transition";
import {
  bundleToEngineTileMap,
  getMapDisplayName,
  getMapNote,
  getMapPlayerSpriteId,
  moveWithCollision,
  playerHitboxForTileSize,
  rectanglesOverlap,
  solidObjectHitbox,
  type LoadedMapBundle,
  type SpriteRecord,
} from "../../lib/game/tiled-schema";
import { DialogueOverlay, type DialogueOverlayHandle } from "./DialogueOverlay";

export const GAME_VIEWPORT_WIDTH = 160;
export const GAME_VIEWPORT_HEIGHT = 144;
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

export interface PlayStageSceneInfo {
  mapId: string;
  displayName: string;
  mapNote: string;
  tilesWidth: number;
  tilesHeight: number;
  tileWidth: number;
  tileHeight: number;
  spawn: { x: number; y: number };
  bounds: { width: number; height: number };
  warpsCount: number;
  interactablesCount: number;
  loading: boolean;
  error: string | null;
}

export interface PlayStageProps {
  /** Initial (or externally navigated) map id, e.g. `"overworld"`. */
  mapId: string;
  spawn?: string;
  facing?: Direction;
  /** Shared engine Input instance driven by keyboard and/or on-screen buttons. */
  input: Input;
  pixelSnap?: "device" | "native";
  /** Maximum CSS integer scale for the 160x144 `<Viewport>`. Defaults to 4. */
  maxScale?: number;
  /** Optional vertical height cap in CSS pixels passed to `<Viewport>`. */
  maxHeight?: number;
  /** Incrementing this counter resets the active map to its current spawn. */
  resetNonce?: number;
  /** Optional callback fired when a warp completes (e.g. to sync CMS play URL). */
  onWarpNavigate?: (target: { mapId: string; spawn: string; facing?: Direction }) => void;
  /** Optional listener receiving active map metadata for surrounding HUD/sidebars. */
  onSceneInfo?: (info: PlayStageSceneInfo) => void;
  className?: string;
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

/**
 * Shared playable Game Boy stage used by both `/cms/maps/$mapId/play` and
 * `/resume`. Manages map/sprite/dialogue loading, background warp preloading,
 * atomic blackout transitions, baked vs. live tile layers, collision, warps,
 * and the in-viewport 9-slice dialogue overlay.
 */
export function PlayStage({
  mapId,
  spawn: requestedSpawn,
  facing: requestedFacing,
  input,
  pixelSnap = "device",
  maxScale = 4,
  maxHeight,
  resetNonce = 0,
  onWarpNavigate,
  onSceneInfo,
  className,
}: PlayStageProps) {
  const [activeScene, setActiveScene] = useState<ActivePlayScene | null>(null);
  const [sprites, setSprites] = useState<Record<string, SpriteRecord>>({});
  const [dialogueUi, setDialogueUi] = useState<LoadedDialogueConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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
  const lastResetNonceRef = useRef(resetNonce);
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

  // Background preload destination warp targets + decoded images when entering a scene.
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

  // Initial load or external prop change (back/forward or deep link).
  // Skips reset when an in-component warp already swapped `activeScene` to match.
  useEffect(() => {
    if (warpInProgressRef.current) return;
    if (
      activeSceneRef.current?.bundle.id === mapId &&
      activeSceneRef.current.spawnName === requestedSpawn &&
      activeSceneRef.current.facing === requestedFacing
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
        if (loadedDialogueUi?.arrowSprite?.imageUrl) {
          urls.push(loadedDialogueUi.arrowSprite.imageUrl);
        }
        await preloadAndDecodeImages(urls);
        if (cancelled) return;

        nonceRef.current += 1;
        setDialogueState(null);
        setActiveScene({
          bundle: loadedBundle,
          spawnName: requestedSpawn,
          facing: requestedFacing,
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
  }, [
    ensureDialogueUiLoaded,
    ensureSpritesLoaded,
    fetchMapBundle,
    mapId,
    requestedFacing,
    requestedSpawn,
  ]);

  // External reset trigger (e.g. "Reset to spawn" button in CMS play header)
  useEffect(() => {
    if (resetNonce === lastResetNonceRef.current) return;
    lastResetNonceRef.current = resetNonce;
    if (warpInProgressRef.current || !activeSceneRef.current) return;
    input.reset();
    setDialogueState(null);
    nonceRef.current += 1;
    setActiveScene({
      ...activeSceneRef.current,
      nonce: nonceRef.current,
    });
  }, [input, resetNonce]);

  const handleWarp = useCallback(
    (warp: WarpTarget) => {
      if (warpInProgressRef.current) return;
      warpInProgressRef.current = true;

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

          const waitFadeOut =
            fadeOutMs > 0
              ? nextAnimationFrame().then(() => sleep(fadeOutMs + 20))
              : Promise.resolve();
          const [targetBundle] = await Promise.all([loadDestination, waitFadeOut]);

          nonceRef.current += 1;
          const nextScene: ActivePlayScene = {
            bundle: targetBundle,
            spawnName: warp.targetSpawn,
            facing: warp.facing,
            nonce: nonceRef.current,
          };
          activeSceneRef.current = nextScene;
          setActiveScene(nextScene);

          onWarpNavigate?.({
            mapId: warp.targetMap,
            spawn: warp.targetSpawn,
            facing: warp.facing,
          });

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
    [ensureSpritesLoaded, fetchMapBundle, input, onWarpNavigate],
  );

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

  useEffect(() => {
    if (!onSceneInfo) return;
    if (!activeScene || !sceneMeta) {
      onSceneInfo({
        mapId,
        displayName: mapId,
        mapNote: "",
        tilesWidth: 0,
        tilesHeight: 0,
        tileWidth: 8,
        tileHeight: 8,
        spawn: { x: 0, y: 0 },
        bounds: { width: 0, height: 0 },
        warpsCount: 0,
        interactablesCount: 0,
        loading,
        error: errorMessage,
      });
      return;
    }
    const { bundle } = activeScene;
    onSceneInfo({
      mapId: bundle.id,
      displayName: getMapDisplayName(bundle.map, bundle.id),
      mapNote: getMapNote(bundle.map),
      tilesWidth: bundle.map.width,
      tilesHeight: bundle.map.height,
      tileWidth: bundle.map.tilewidth,
      tileHeight: bundle.map.tileheight,
      spawn: { x: sceneMeta.activeSpawn.x, y: sceneMeta.activeSpawn.y },
      bounds: sceneMeta.bounds,
      warpsCount: sceneMeta.warps.length,
      interactablesCount: sceneMeta.interactables.length,
      loading,
      error: errorMessage,
    });
  }, [activeScene, errorMessage, loading, mapId, onSceneInfo, sceneMeta]);

  const frozen = transitionPhase !== "idle";
  const veilOpacity = transitionPhase === "fading-out" ? 1 : 0;

  if (loading && !activeScene) {
    return (
      <div
        data-play-stage="loading"
        className={`flex aspect-[10/9] w-full items-center justify-center bg-[#0f1912] font-mono text-xs text-[#e0f8cf] ${className ?? ""}`}
      >
        Loading...
      </div>
    );
  }

  if (!activeScene) {
    return (
      <div
        role="alert"
        data-play-stage="error"
        className={`flex aspect-[10/9] w-full items-center justify-center bg-[#0f1912] p-4 text-center font-mono text-xs text-[#e0f8cf] ${className ?? ""}`}
      >
        {errorMessage ?? "Map not found."}
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      data-play-stage="ready"
      data-map-id={activeScene.bundle.id}
      data-transition={transitionPhase}
      data-dialogue-open={dialogueState ? "true" : "false"}
      className={`relative w-full ${className ?? ""}`}
    >
      <Viewport
        width={GAME_VIEWPORT_WIDTH}
        height={GAME_VIEWPORT_HEIGHT}
        maxScale={maxScale}
        maxHeight={maxHeight}
      >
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
            transition: fadeDurationMs > 0 ? `opacity ${fadeDurationMs}ms ease-in-out` : "none",
          }}
        />
      </Viewport>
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
  const tileLayersByName = useMemo(
    () => new Map(engineMap.tileLayers.map((layer) => [layer.name, layer])),
    [engineMap],
  );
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
  const npcs = useMemo(() => getObjects(engineMap, "npc"), [engineMap]);
  const interactables = useMemo(
    () => [...npcs, ...getObjects(engineMap, "sign")],
    [engineMap, npcs],
  );
  const solidObjects = useMemo(
    () =>
      interactables
        .filter(
          (obj) =>
            normalizeSpriteId(obj.properties.spriteId) !== "" && obj.properties.solid !== false,
        )
        .map((obj) => solidObjectHitbox(obj)),
    [interactables],
  );
  const renderedInteractablesCount = useMemo(
    () =>
      interactables.filter((obj) => {
        const spId = normalizeSpriteId(obj.properties.spriteId);
        return spId !== "" && Boolean(sprites[spId]);
      }).length,
    [interactables, sprites],
  );

  const [npcFacings, setNpcFacings] = useState<Record<number, Direction>>(() => {
    const initial: Record<number, Direction> = {};
    for (const obj of interactables) {
      if (obj.type === "npc" || normalizeSpriteId(obj.properties.spriteId) !== "") {
        initial[obj.id] = resolveObjectDefaultFacing(obj);
      }
    }
    return initial;
  });
  const tempFacingRestoreRef = useRef<Record<number, Direction>>({});
  const prevDialogueOpenRef = useRef(dialogueOpen);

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

  const suppressedWarpsRef = useRef<Set<number>>(
    initialSuppressedWarpIds({ x: spawn.x, y: spawn.y }, hitbox, warps),
  );

  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  const dialogueOpenRef = useRef(dialogueOpen);
  dialogueOpenRef.current = dialogueOpen;

  // Restore any temporary `facePlayerOnTalk` direction overrides when dialogue closes.
  useEffect(() => {
    const wasOpen = prevDialogueOpenRef.current;
    prevDialogueOpenRef.current = dialogueOpen;
    if (wasOpen && !dialogueOpen) {
      const toRestore = tempFacingRestoreRef.current;
      const entries = Object.entries(toRestore);
      if (entries.length > 0) {
        tempFacingRestoreRef.current = {};
        setNpcFacings((prev) => {
          const next = { ...prev };
          for (const [idStr, dir] of entries) {
            next[Number(idStr)] = dir;
          }
          return next;
        });
      }
    }
  }, [dialogueOpen]);

  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.dataset.playerX = String(Math.round(playerRef.current.x));
      stageRef.current.dataset.playerY = String(Math.round(playerRef.current.y));
    }
  }, [stageRef]);

  useEffect(() => {
    if (!stageRef.current) return;
    const summary: Record<string, Direction> = {};
    for (const npc of npcs) {
      const key =
        typeof npc.properties.npcId === "string" && npc.properties.npcId.trim()
          ? npc.properties.npcId.trim()
          : npc.name || String(npc.id);
      summary[key] = npcFacings[npc.id] ?? resolveObjectDefaultFacing(npc);
    }
    stageRef.current.dataset.npcFacings = JSON.stringify(summary);
    stageRef.current.dataset.renderedObjectSprites = String(renderedInteractablesCount);
  }, [npcFacings, npcs, renderedInteractablesCount, stageRef]);

  useGameLoop((dt) => {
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
        if (!isObjectInteractable(obj)) continue;
        const box = {
          x: obj.x,
          y: obj.y,
          width: Math.max(8, obj.width || 16),
          height: Math.max(8, obj.height || 16),
        };
        if (rectanglesOverlap(probe, box)) {
          const result = runInteractScript({
            target: obj,
            npcs,
            allInteractables: interactables,
            playerCenter: {
              x: state.x + spriteSize.width / 2,
              y: state.y + spriteSize.height / 2,
            },
          });
          if (import.meta.env.DEV && result.errors.length > 0) {
            console.warn(
              `[play] Invalid onInteract script on "${obj.name || obj.id}": ${result.errors.join("; ")}`,
            );
          }
          if (result.facingChanges.length > 0) {
            setNpcFacings((prev) => {
              const next = { ...prev };
              for (const change of result.facingChanges) {
                if (change.temporary && result.dialogue) {
                  const targetNpc = npcs.find((n) => n.id === change.objectId);
                  if (targetNpc && !(change.objectId in tempFacingRestoreRef.current)) {
                    tempFacingRestoreRef.current[change.objectId] =
                      resolveObjectDefaultFacing(targetNpc);
                  }
                } else if (!change.temporary) {
                  delete tempFacingRestoreRef.current[change.objectId];
                }
                next[change.objectId] = change.facing;
              }
              return next;
            });
          }
          if (result.dialogue) {
            onDialogueChange(result.dialogue);
          }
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
        solidObjects,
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
          const spId = normalizeSpriteId(obj.properties.spriteId);
          if (!spId) return null;
          const sp = sprites[spId];
          if (!sp) return null;
          const facing: Direction = npcFacings[obj.id] ?? resolveObjectDefaultFacing(obj);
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
