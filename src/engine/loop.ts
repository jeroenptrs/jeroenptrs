import { useEffect, useRef } from "react";

/** `dt` is the time since the previous frame, in seconds. */
export type Tick = (dt: number, time: number) => void;

/**
 * The order values that the engine uses. Game logic runs first, so that the
 * sprites and the camera read the positions of the current frame.
 */
export const LOOP_ORDER = {
  update: 0,
  sprites: 50,
  camera: 100,
} as const;

/** A tab that was in the background reports one huge frame. Cap that frame. */
const MAX_DT = 1 / 15;

interface Subscriber {
  tick: Tick;
  order: number;
}

let subscribers: Subscriber[] = [];
let frame = 0;
let last = 0;

function run(time: number) {
  const dt = last === 0 ? 0 : Math.min((time - last) / 1000, MAX_DT);
  last = time;
  // A tick can add or remove a subscriber. That is safe here, because
  // `addTick` replaces the array and never changes it in place.
  for (const subscriber of subscribers) subscriber.tick(dt, time);
  frame = subscribers.length > 0 ? requestAnimationFrame(run) : 0;
}

/**
 * Adds a function to the one `requestAnimationFrame` loop that the engine
 * shares. Returns a function that removes the tick.
 */
export function addTick(tick: Tick, order: number = LOOP_ORDER.update): () => void {
  const subscriber: Subscriber = { tick, order };
  subscribers = [...subscribers, subscriber].sort((a, b) => a.order - b.order);
  if (frame === 0) {
    last = 0;
    frame = requestAnimationFrame(run);
  }
  return () => {
    subscribers = subscribers.filter((candidate) => candidate !== subscriber);
    if (subscribers.length === 0 && frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

export interface GameLoopOptions {
  /** Lower values run earlier in the frame. Defaults to `LOOP_ORDER.update`. */
  order?: number;
  /** Set to false to pause this tick. */
  enabled?: boolean;
}

/**
 * Calls `tick` once per frame. The hook always calls the latest `tick`, so an
 * inline function is fine.
 */
export function useGameLoop(tick: Tick, options: GameLoopOptions = {}): void {
  const { order = LOOP_ORDER.update, enabled = true } = options;
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!enabled) return;
    return addTick((dt, time) => latest.current(dt, time), order);
  }, [order, enabled]);
}
