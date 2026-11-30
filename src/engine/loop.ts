import { useEffect, useRef } from "react";

export interface TickContext {
  /**
   * Render interpolation factor in `[0, 1)`.
   * Always `1` in variable-step mode; in fixed-step mode, equals `accumulator / fixedDt`
   * after running simulation steps so render subscribers can interpolate between poses.
   */
  readonly alpha: number;
  /** Step mode of the loop invoking this tick. */
  readonly mode: "variable" | "fixed";
}

/** `dt` is the time since the previous frame (or fixed simulation step), in seconds. */
export type Tick = (dt: number, time: number, context: TickContext) => void;

/**
 * The order values that the engine uses. Game logic runs first, so that the
 * sprites and the camera read the positions of the current frame.
 *
 * In a fixed-step loop, ticks with `order < LOOP_ORDER.sprites` run at the fixed
 * simulation rate (`0..maxSteps` times per frame with `dt = 1 / hz`), and ticks
 * with `order >= LOOP_ORDER.sprites` run once per rendered animation frame with
 * `context.alpha` set to the remaining accumulator fraction.
 */
export const LOOP_ORDER = {
  update: 0,
  sprites: 50,
  camera: 100,
} as const;

/** A tab that was in the background reports one huge frame. Cap that frame. */
export const MAX_DT = 1 / 15;

/** Default cap on fixed simulation steps per frame to avoid a spiral of death. */
export const DEFAULT_MAX_FIXED_STEPS = 8;

export type LoopStepMode =
  | "variable"
  | {
      readonly type: "fixed";
      /** Fixed simulation frequency in Hz (e.g. 60). */
      readonly hz: number;
      /** Max simulation steps per rendered frame. Defaults to `DEFAULT_MAX_FIXED_STEPS` (8). */
      readonly maxSteps?: number;
    };

export interface CreateLoopOptions {
  /** Stepping mode for this loop instance. Defaults to `"variable"`. */
  step?: LoopStepMode;
  /** Optional custom rAF scheduler (useful for deterministic tests). */
  requestFrame?: (callback: (time: number) => void) => number;
  /** Optional custom rAF cancellation function (useful for deterministic tests). */
  cancelFrame?: (id: number) => void;
}

export interface GameLoop {
  readonly step: LoopStepMode;
  /** Registers a tick in this loop. Returns an unsubscribe function. */
  addTick: (tick: Tick, order?: number) => () => void;
  /** Synchronously advances one animation frame at `time` ms. */
  frame: (time: number) => void;
  /** Returns the current subscriber count. */
  size: () => number;
  /** Stops the animation frame scheduler and clears all subscribers. */
  stop: () => void;
}

interface Subscriber {
  tick: Tick;
  order: number;
}

function defaultRequestFrame(callback: (time: number) => void): number {
  return requestAnimationFrame(callback);
}

function defaultCancelFrame(id: number): void {
  cancelAnimationFrame(id);
}

/**
 * Creates an isolated game loop instance.
 *
 * - `"variable"` (default): runs all subscribers once per frame with `dt` capped at `MAX_DT`.
 * - `{ type: "fixed", hz, maxSteps }`: accumulates elapsed time, steps simulation ticks
 *   (`order < LOOP_ORDER.sprites`) in exact `1 / hz` increments (capped at `maxSteps` per
 *   frame, clamping excess accumulator to prevent unbounded drift), then runs render ticks
 *   (`order >= LOOP_ORDER.sprites`) once per frame with interpolation `context.alpha`.
 */
export function createLoop(options: CreateLoopOptions = {}): GameLoop {
  const step: LoopStepMode = options.step ?? "variable";
  if (step !== "variable") {
    if (!Number.isFinite(step.hz) || step.hz <= 0) {
      throw new Error(`Fixed loop hz must be a positive number, got ${String(step.hz)}.`);
    }
    if (step.maxSteps !== undefined && (!Number.isInteger(step.maxSteps) || step.maxSteps < 1)) {
      throw new Error(`Fixed loop maxSteps must be an integer >= 1, got ${String(step.maxSteps)}.`);
    }
  }

  const reqFrame = options.requestFrame ?? defaultRequestFrame;
  const canFrame = options.cancelFrame ?? defaultCancelFrame;

  let subscribers: Subscriber[] = [];
  let frameId = 0;
  let last = 0;
  let accumulator = 0;

  const stepFrame = (time: number) => {
    const elapsed = last === 0 ? 0 : Math.min(Math.max(0, (time - last) / 1000), MAX_DT);
    last = time;

    const current = subscribers;
    if (step === "variable") {
      const ctx: TickContext = { alpha: 1, mode: "variable" };
      for (const subscriber of current) {
        subscriber.tick(elapsed, time, ctx);
      }
      return;
    }

    const fixedDt = 1 / step.hz;
    const maxSteps = step.maxSteps ?? DEFAULT_MAX_FIXED_STEPS;
    accumulator += elapsed;

    let steps = 0;
    while (accumulator >= fixedDt && steps < maxSteps) {
      accumulator -= fixedDt;
      steps += 1;
      const alpha = Math.min(1, Math.max(0, accumulator / fixedDt));
      const simCtx: TickContext = { alpha, mode: "fixed" };
      // Re-read subscribers each step so removals during a tick take effect cleanly.
      for (const subscriber of subscribers) {
        if (subscriber.order < LOOP_ORDER.sprites) {
          subscriber.tick(fixedDt, time, simCtx);
        }
      }
    }

    // If the frame hit `maxSteps` (spiral-of-death guard), drop excess backlog so
    // the accumulator never drifts unbounded across subsequent frames.
    if (steps === maxSteps && accumulator >= fixedDt) {
      accumulator %= fixedDt;
    }

    const renderAlpha = Math.min(1, Math.max(0, accumulator / fixedDt));
    const renderCtx: TickContext = { alpha: renderAlpha, mode: "fixed" };
    for (const subscriber of subscribers) {
      if (subscriber.order >= LOOP_ORDER.sprites) {
        subscriber.tick(elapsed, time, renderCtx);
      }
    }
  };

  const run = (time: number) => {
    stepFrame(time);
    frameId = subscribers.length > 0 ? reqFrame(run) : 0;
  };

  const addTick = (tick: Tick, order: number = LOOP_ORDER.update): (() => void) => {
    const subscriber: Subscriber = { tick, order };
    subscribers = [...subscribers, subscriber].sort((a, b) => a.order - b.order);
    if (frameId === 0) {
      last = 0;
      accumulator = 0;
      frameId = reqFrame(run);
    }
    return () => {
      subscribers = subscribers.filter((candidate) => candidate !== subscriber);
      if (subscribers.length === 0) {
        if (frameId !== 0) {
          canFrame(frameId);
          frameId = 0;
        }
        last = 0;
        accumulator = 0;
      }
    };
  };

  const stop = () => {
    subscribers = [];
    if (frameId !== 0) {
      canFrame(frameId);
      frameId = 0;
    }
    last = 0;
    accumulator = 0;
  };

  return {
    step,
    addTick,
    frame: stepFrame,
    size: () => subscribers.length,
    stop,
  };
}

/** The engine's shared variable-timestep loop. */
const defaultLoop = createLoop({ step: "variable" });

/**
 * Adds a function to the one shared variable-timestep `requestAnimationFrame`
 * loop. Returns a function that removes the tick.
 */
export function addTick(tick: Tick, order: number = LOOP_ORDER.update): () => void {
  return defaultLoop.addTick(tick, order);
}

export interface GameLoopOptions {
  /** Lower values run earlier in the frame. Defaults to `LOOP_ORDER.update`. */
  order?: number;
  /** Set to false to pause this tick. */
  enabled?: boolean;
  /**
   * Explicit loop instance to subscribe to (e.g. from `createLoop({ step: { type: "fixed", hz: 60 } })`).
   * Defaults to the shared variable-timestep loop.
   */
  loop?: GameLoop;
  /**
   * Optional per-hook step mode. Passing `{ type: "fixed", hz }` runs this hook on its
   * own isolated fixed-step loop without modifying the shared global variable loop.
   * Ignored when an explicit `loop` instance is provided.
   */
  step?: LoopStepMode;
}

/**
 * Calls `tick` according to the selected loop's step mode. The hook always calls
 * the latest `tick`, so an inline function is fine.
 */
export function useGameLoop(tick: Tick, options: GameLoopOptions = {}): void {
  const { order = LOOP_ORDER.update, enabled = true, loop, step = "variable" } = options;
  const fixedHz = step === "variable" ? 0 : step.hz;
  const fixedMaxSteps = step === "variable" ? undefined : step.maxSteps;
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!enabled) return;
    if (loop) {
      return loop.addTick((dt, time, ctx) => latest.current(dt, time, ctx), order);
    }
    if (fixedHz > 0) {
      const localLoop = createLoop({
        step: {
          type: "fixed",
          hz: fixedHz,
          ...(fixedMaxSteps !== undefined ? { maxSteps: fixedMaxSteps } : {}),
        },
      });
      const unsub = localLoop.addTick((dt, time, ctx) => latest.current(dt, time, ctx), order);
      return () => {
        unsub();
        localLoop.stop();
      };
    }
    return defaultLoop.addTick((dt, time, ctx) => latest.current(dt, time, ctx), order);
  }, [order, enabled, loop, fixedHz, fixedMaxSteps]);
}
