import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { pickPixelRatio } from "./math";

export interface ViewportInfo {
  /** The size of the game screen in native pixels. */
  readonly width: number;
  readonly height: number;
  /** The whole number of device pixels that one native pixel covers. */
  readonly devicePixels: number;
  /** The CSS scale factor of the stage. */
  readonly scale: number;
}

const ViewportContext = createContext<ViewportInfo | null>(null);

/** Returns the size and the scale of the nearest `Viewport`. */
export function useViewport(): ViewportInfo {
  const info = useContext(ViewportContext);
  if (info === null) throw new Error("useViewport must be used inside a <Viewport>.");
  return info;
}

export interface ViewportProps {
  /** The width of the game screen in native pixels. The Game Boy uses 160. */
  width: number;
  /** The height of the game screen in native pixels. The Game Boy uses 144. */
  height: number;
  /** The upper limit for the CSS scale. */
  maxScale?: number;
  /** The upper limit for the height in CSS pixels. */
  maxHeight?: number;
  /** Where the screen sits inside the available width. Defaults to "center". */
  align?: "start" | "center";
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

interface Layout {
  devicePixels: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  ready: boolean;
}

const INITIAL_LAYOUT: Layout = { devicePixels: 1, scale: 1, offsetX: 0, offsetY: 0, ready: false };

/**
 * The game screen. The viewport takes the width of its parent, picks the
 * largest scale at which one native pixel covers a whole number of device
 * pixels, and clips its children to the native size.
 */
export function Viewport(props: ViewportProps) {
  const {
    width,
    height,
    maxScale,
    maxHeight,
    align = "center",
    className,
    style,
    children,
  } = props;
  const wrapper = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>(INITIAL_LAYOUT);

  useEffect(() => {
    const element = wrapper.current;
    if (element === null) return;

    const measure = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = element.getBoundingClientRect();
      const { devicePixels, scale } = pickPixelRatio({
        availableWidth: rect.width,
        availableHeight: maxHeight,
        nativeWidth: width,
        nativeHeight: height,
        devicePixelRatio: dpr,
        maxScale,
      });

      // Move the screen so that its top-left corner sits on a device pixel.
      // A centered parent often starts at a fractional position.
      const toDevicePixel = (value: number) => Math.round(value * dpr) / dpr;
      const left = rect.left + window.scrollX;
      const top = rect.top + window.scrollY;
      const inset = align === "center" ? Math.max(0, (rect.width - width * scale) / 2) : 0;
      const next: Layout = {
        devicePixels,
        scale,
        offsetX: toDevicePixel(left + inset) - left,
        offsetY: toDevicePixel(top) - top,
        ready: true,
      };
      setLayout((previous) =>
        previous.ready &&
        previous.devicePixels === next.devicePixels &&
        previous.scale === next.scale &&
        previous.offsetX === next.offsetX &&
        previous.offsetY === next.offsetY
          ? previous
          : next,
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Browser zoom changes the device pixel ratio and fires a resize event.
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [width, height, maxScale, maxHeight, align]);

  const info = useMemo<ViewportInfo>(
    () => ({ width, height, devicePixels: layout.devicePixels, scale: layout.scale }),
    [width, height, layout.devicePixels, layout.scale],
  );

  return (
    <div ref={wrapper} className={className} style={{ width: "100%", ...style }}>
      <div
        data-engine="viewport"
        style={{
          position: "relative",
          overflow: "hidden",
          width: width * layout.scale,
          height: height * layout.scale,
          transform: `translate(${layout.offsetX}px, ${layout.offsetY}px)`,
          // The server cannot know the scale, so hide the first paint.
          visibility: layout.ready ? "visible" : "hidden",
        }}
      >
        <div
          data-engine="stage"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width,
            height,
            transform: `scale(${layout.scale})`,
            transformOrigin: "0 0",
          }}
        >
          <ViewportContext.Provider value={info}>{children}</ViewportContext.Provider>
        </div>
      </div>
    </div>
  );
}
