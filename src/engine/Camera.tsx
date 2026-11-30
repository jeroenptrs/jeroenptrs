import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { LOOP_ORDER, useGameLoop } from "./loop";
import { clampCamera, snap, type Size } from "./math";
import { createStore, type Store } from "./store";
import type { Point } from "./types";
import { useViewport } from "./Viewport";

/** The top-left corner of the camera in native pixels. */
export type CameraStore = Store<Point>;

const CameraContext = createContext<CameraStore | null>(null);

/**
 * Returns the store that holds the camera position. Read it with `get()`
 * inside the game loop. The store changes on most frames, so do not copy it
 * into React state.
 */
export function useCamera(): CameraStore {
  const store = useContext(CameraContext);
  if (store === null) throw new Error("useCamera must be used inside a <Camera>.");
  return store;
}

export interface CameraProps {
  /**
   * Returns the point that the camera centers on, in native pixels. The
   * camera calls this function every frame.
   */
  follow: () => Point;
  /** The size of the world in native pixels. The camera stays inside it. */
  bounds: Size;
  /**
   * "device" moves the camera in steps of one device pixel, which looks
   * smooth. "native" moves it in steps of one native pixel, as the original
   * hardware does. Defaults to "device".
   */
  pixelSnap?: "device" | "native";
  children?: ReactNode;
}

const WORLD_STYLE: CSSProperties = { position: "absolute", left: 0, top: 0 };

function translate(position: Point): string {
  return `translate3d(${-position.x}px, ${-position.y}px, 0)`;
}

/**
 * Moves the world under the viewport. The camera writes the transform to the
 * DOM directly every frame, so a moving camera does not render React.
 */
export function Camera(props: CameraProps) {
  const { follow, bounds, pixelSnap = "device", children } = props;
  const viewport = useViewport();
  const world = useRef<HTMLDivElement>(null);

  const compute = (): Point => {
    const step = pixelSnap === "native" ? 1 : viewport.devicePixels;
    const position = clampCamera(follow(), viewport, bounds);
    return { x: snap(position.x, step), y: snap(position.y, step) };
  };

  // The first position is known at render time, so the first paint and the
  // first set of visible tiles are correct.
  const initial = useMemo(compute, []); // oxlint-disable-line react-hooks/exhaustive-deps
  const store = useMemo(() => createStore(initial), [initial]);

  const update = () => {
    const next = compute();
    const current = store.get();
    if (next.x === current.x && next.y === current.y) return;
    store.set(next);
    if (world.current !== null) world.current.style.transform = translate(next);
  };

  useGameLoop(update, { order: LOOP_ORDER.camera });
  // A change of scale or bounds must not wait for the next frame.
  useEffect(update);

  return (
    <div
      ref={world}
      data-engine="world"
      style={{
        ...WORLD_STYLE,
        width: bounds.width,
        height: bounds.height,
        transform: translate(store.get()),
      }}
    >
      <CameraContext.Provider value={store}>{children}</CameraContext.Provider>
    </div>
  );
}
