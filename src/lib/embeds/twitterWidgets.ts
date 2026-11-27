const WIDGETS_SCRIPT_SRC = "https://platform.twitter.com/widgets.js";

interface TwttrWidgets {
  load: (element?: HTMLElement) => Promise<void> | void;
}

interface TwttrGlobal {
  widgets?: TwttrWidgets;
  ready?: (callback: (twttr: TwttrGlobal) => void) => void;
}

declare global {
  interface Window {
    twttr?: TwttrGlobal;
  }
}

let widgetsPromise: Promise<TwttrWidgets | null> | null = null;

/**
 * Lazily loads https://platform.twitter.com/widgets.js once on demand.
 * Never called on routes without embeds; resolves to null if blocked or offline.
 */
export function loadTwitterWidgets(): Promise<TwttrWidgets | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(null);
  }

  if (window.twttr?.widgets) {
    return Promise.resolve(window.twttr.widgets);
  }

  if (widgetsPromise) {
    return widgetsPromise;
  }

  widgetsPromise = new Promise<TwttrWidgets | null>((resolve) => {
    const finish = () => {
      if (window.twttr?.widgets) {
        resolve(window.twttr.widgets);
        return;
      }
      if (typeof window.twttr?.ready === "function") {
        window.twttr.ready((twttr) => resolve(twttr.widgets ?? null));
        return;
      }
      resolve(null);
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${WIDGETS_SCRIPT_SRC}"]`,
    );
    if (existing) {
      if (existing.dataset.loaded === "true") {
        finish();
      } else {
        existing.addEventListener("load", finish, { once: true });
        existing.addEventListener("error", () => resolve(null), { once: true });
      }
      return;
    }

    const script = document.createElement("script");
    script.src = WIDGETS_SCRIPT_SRC;
    script.async = true;
    script.charset = "utf-8";
    script.addEventListener(
      "load",
      () => {
        script.dataset.loaded = "true";
        finish();
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      () => {
        widgetsPromise = null;
        resolve(null);
      },
      { once: true },
    );
    document.head.appendChild(script);
  });

  return widgetsPromise;
}

export function resolvePageTheme(): "light" | "dark" {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "light";
  }

  const root = document.documentElement;
  if (root.classList.contains("dark")) return "dark";
  if (root.classList.contains("light")) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
