import type { Direction, MapObject, Point } from "../../engine";
import { collectBakedManifestImageUrls } from "./baked-manifest";
import {
  getMapPlayerSpriteId,
  rectanglesOverlap,
  type Hitbox,
  type LoadedMapBundle,
  type SpriteRecord,
} from "./tiled-schema";

export const WARP_FADE_OUT_MS = 180;
export const WARP_FADE_IN_MS = 180;

export interface WarpFadeTimings {
  fadeOutMs: number;
  fadeInMs: number;
}

/**
 * Returns Game Boy-style fade durations, or `0ms` instant cuts when the user
 * prefers reduced motion.
 */
export function getWarpFadeTimings(prefersReducedMotion: boolean): WarpFadeTimings {
  if (prefersReducedMotion) {
    return { fadeOutMs: 0, fadeInMs: 0 };
  }
  return { fadeOutMs: WARP_FADE_OUT_MS, fadeInMs: WARP_FADE_IN_MS };
}

export function prefersReducedMotionNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface WarpTarget {
  warpId: number;
  targetMap: string;
  targetSpawn: string;
  facing?: Direction;
}

function warpRect(warp: MapObject): { x: number; y: number; width: number; height: number } {
  return {
    x: warp.x,
    y: warp.y,
    width: Math.max(8, warp.width),
    height: Math.max(8, warp.height),
  };
}

function isStepWarp(warp: MapObject): boolean {
  const trigger = typeof warp.properties.trigger === "string" ? warp.properties.trigger : "step";
  return trigger === "step";
}

function feetRect(pos: Point, hitbox: Hitbox) {
  return {
    x: pos.x + hitbox.offsetX,
    y: pos.y + hitbox.offsetY,
    width: hitbox.width,
    height: hitbox.height,
  };
}

/**
 * Returns the IDs of all step-warps overlapped by the player's feet at a spawn point.
 * Any warp in this set is suppressed until the player steps completely off it.
 */
export function initialSuppressedWarpIds(
  spawnPos: Point,
  hitbox: Hitbox,
  warps: readonly MapObject[],
): Set<number> {
  const feet = feetRect(spawnPos, hitbox);
  const suppressed = new Set<number>();
  for (const warp of warps) {
    if (!isStepWarp(warp)) continue;
    if (rectanglesOverlap(feet, warpRect(warp))) {
      suppressed.add(warp.id);
    }
  }
  return suppressed;
}

/**
 * Evaluates step-warp overlap with step-off suppression:
 * - Warps in `suppressedWarpIds` stay ignored while overlapped.
 * - Once the player steps completely off a suppressed warp, its ID is cleared so
 *   stepping back onto it later triggers normally.
 */
export function evaluateStepWarps(
  pos: Point,
  hitbox: Hitbox,
  warps: readonly MapObject[],
  suppressedWarpIds: ReadonlySet<number>,
): { triggered: WarpTarget | null; nextSuppressed: Set<number> } {
  const feet = feetRect(pos, hitbox);
  const currentlyOverlapping = new Set<number>();
  let triggered: WarpTarget | null = null;

  for (const warp of warps) {
    if (!isStepWarp(warp)) continue;
    if (!rectanglesOverlap(feet, warpRect(warp))) continue;

    currentlyOverlapping.add(warp.id);
    if (triggered === null && !suppressedWarpIds.has(warp.id)) {
      const targetMap =
        typeof warp.properties.targetMap === "string" ? warp.properties.targetMap : "";
      if (!targetMap) continue;
      const targetSpawn =
        typeof warp.properties.targetSpawn === "string" && warp.properties.targetSpawn.trim()
          ? warp.properties.targetSpawn.trim()
          : "default";
      const facing =
        warp.properties.facing === "up" ||
        warp.properties.facing === "down" ||
        warp.properties.facing === "left" ||
        warp.properties.facing === "right"
          ? warp.properties.facing
          : undefined;
      triggered = { warpId: warp.id, targetMap, targetSpawn, facing };
    }
  }

  // Only keep suppressed IDs that the player is still standing on.
  const nextSuppressed = new Set<number>();
  for (const id of suppressedWarpIds) {
    if (currentlyOverlapping.has(id)) {
      nextSuppressed.add(id);
    }
  }

  return { triggered, nextSuppressed };
}

/**
 * Collects every tileset and sprite image URL needed to render a map cleanly
 * without pop-in.
 */
export function collectSceneImageUrls(
  bundle: LoadedMapBundle,
  sprites: Readonly<Record<string, SpriteRecord>>,
): string[] {
  const urls = new Set<string>();

  for (const ts of Object.values(bundle.tilesets)) {
    if (ts.imageUrl) urls.add(ts.imageUrl);
  }

  for (const bakedUrl of collectBakedManifestImageUrls(bundle.baked)) {
    urls.add(bakedUrl);
  }

  const playerSpriteId = getMapPlayerSpriteId(bundle.map);
  const playerSprite =
    sprites[playerSpriteId] ??
    sprites.player ??
    sprites["starter-player"] ??
    Object.values(sprites)[0];
  if (playerSprite?.imageUrl) {
    urls.add(playerSprite.imageUrl);
  }

  for (const layer of bundle.map.layers) {
    if (layer.type !== "objectgroup") continue;
    for (const obj of layer.objects) {
      const spProp = obj.properties?.find((p) => p.name === "spriteId");
      if (spProp && typeof spProp.value === "string") {
        const sp = sprites[spProp.value];
        if (sp?.imageUrl) urls.add(sp.imageUrl);
      }
    }
  }

  return Array.from(urls);
}

/**
 * Preloads and decodes all image URLs so tiles and sprites are ready in GPU/memory
 * before revealing the destination scene.
 */
export async function preloadAndDecodeImages(urls: readonly string[]): Promise<void> {
  if (typeof Image === "undefined" || urls.length === 0) return;

  await Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.decoding = "sync";
          const done = () => resolve();
          img.onload = () => {
            if (typeof img.decode === "function") {
              img.decode().then(done, done);
            } else {
              done();
            }
          };
          img.onerror = done;
          img.src = url;
          if (img.complete && img.naturalWidth > 0) {
            if (typeof img.decode === "function") {
              img.decode().then(done, done);
            } else {
              done();
            }
          }
        }),
    ),
  );
}
