import { useEffect, useMemo } from "react";
import type { Point } from "./types";

export type Direction = "up" | "down" | "left" | "right";
export type Action = Direction | "a" | "b" | "start" | "select";

/** Maps `KeyboardEvent.code` to an action. */
export type KeyMap = Readonly<Record<string, Action>>;

export const DEFAULT_KEY_MAP: KeyMap = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
  KeyZ: "a",
  Space: "a",
  KeyX: "b",
  Escape: "b",
  Enter: "start",
  ShiftLeft: "select",
  ShiftRight: "select",
};

const VECTORS: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function isDirection(action: Action): action is Direction {
  return action in VECTORS;
}

export interface Input {
  /** Marks an action as held. Call it from a touch control. */
  press: (action: Action) => void;
  /** Marks an action as released. */
  release: (action: Action) => void;
  /** Releases every action. */
  reset: () => void;
  isDown: (action: Action) => boolean;
  /**
   * Returns true one time for each press of the action. Use it for a button
   * that must not repeat while the player holds the button.
   */
  consume: (action: Action) => boolean;
  /** The direction that the player pressed last and still holds. */
  direction: () => Direction | null;
  /** The held direction as a unit vector, or zero when no direction is held. */
  vector: () => Point;
}

/** Creates the input state. The state has no dependency on the DOM. */
export function createInput(): Input {
  const held = new Set<Action>();
  const fresh = new Set<Action>();
  // The most recent direction is last, so that the newest key wins.
  let directions: Direction[] = [];

  const release = (action: Action) => {
    held.delete(action);
    fresh.delete(action);
    if (isDirection(action)) {
      directions = directions.filter((candidate) => candidate !== action);
    }
  };

  const direction = () => directions[directions.length - 1] ?? null;

  return {
    press: (action) => {
      if (held.has(action)) return;
      held.add(action);
      fresh.add(action);
      if (isDirection(action)) directions.push(action);
    },
    release,
    reset: () => {
      held.clear();
      fresh.clear();
      directions = [];
    },
    isDown: (action) => held.has(action),
    consume: (action) => fresh.delete(action),
    direction,
    vector: () => {
      const current = direction();
      return current === null ? { x: 0, y: 0 } : VECTORS[current];
    },
  };
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

export interface UseInputOptions {
  /**
   * When false, the hook ignores the keyboard and releases every action.
   * While true, the mapped keys no longer scroll the page.
   */
  enabled?: boolean;
  keyMap?: KeyMap;
}

/**
 * Tracks the keyboard and returns the input state. The returned object is
 * stable, and reading it does not cause a render. Read it inside the game
 * loop.
 */
export function useInput(options: UseInputOptions = {}): Input {
  const { enabled = true, keyMap = DEFAULT_KEY_MAP } = options;
  const input = useMemo(createInput, []);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const action = keyMap[event.code];
      if (action === undefined || isTyping(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      input.press(action);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const action = keyMap[event.code];
      if (action !== undefined) input.release(action);
    };
    // A key that the player releases outside the window never reports keyup.
    const onBlur = () => input.reset();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      input.reset();
    };
  }, [enabled, keyMap, input]);

  return input;
}
