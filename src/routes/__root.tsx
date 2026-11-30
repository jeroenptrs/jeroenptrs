import type { ReactNode } from "react";
import { HeadContent, Link, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import alloVariableUrl from "../../design/fonts/AlloVariable.woff2?url";
import newsreaderNormalUrl from "../../design/fonts/newsreader-latin-opsz-normal.woff2?url";
import { SiteLayout } from "../components/SiteLayout";
import appCss from "../styles.css?url";

// In Vite dev, `/src/styles.css` is content-negotiated (JS module vs CSS by Accept header),
// which can collide behind Cloudflare/browser caches. `?direct` is always served as text/css.
const stylesheetHref = import.meta.env.DEV
  ? `${appCss}${appCss.includes("?") ? "&" : "?"}direct`
  : appCss;

// Because the dev stylesheet is loaded via a static `<link rel="stylesheet" href="...?direct">`
// rather than an HMR CSS module, swap the link cleanly whenever Vite notifies us of CSS updates
// so newly added Tailwind utilities apply immediately in already-open tabs with zero FOUC.
if (import.meta.env.DEV && typeof document !== "undefined" && import.meta.hot) {
  let pendingSwap: HTMLLinkElement | null = null;
  const refreshStylesheetLink = (ts?: number) => {
    const current = document.querySelector<HTMLLinkElement>(
      'link[rel="stylesheet"][href^="/src/styles.css"]',
    );
    if (!current) return;
    if (pendingSwap) {
      pendingSwap.remove();
      pendingSwap = null;
    }
    const next = document.createElement("link");
    next.rel = "stylesheet";
    next.href = `/src/styles.css?direct&t=${ts ?? Date.now()}`;
    pendingSwap = next;
    next.addEventListener(
      "load",
      () => {
        if (pendingSwap === next) pendingSwap = null;
        current.remove();
      },
      { once: true },
    );
    next.addEventListener(
      "error",
      () => {
        if (pendingSwap === next) pendingSwap = null;
        next.remove();
      },
      { once: true },
    );
    current.insertAdjacentElement("afterend", next);
  };

  import.meta.hot.on("app:css-refresh", (payload?: { ts?: number }) => {
    refreshStylesheetLink(payload?.ts);
  });
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "color-scheme", content: "light dark" },
      { title: "Jeroen Peeters" },
    ],
    links: [
      {
        rel: "preload",
        href: alloVariableUrl,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preload",
        href: newsreaderNormalUrl,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: stylesheetHref },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Jeroen Peeters",
        href: "/rss.xml",
      },
    ],
  }),
  component: RootComponent,
  shellComponent: RootDocument,
  notFoundComponent: NotFoundPage,
});

function RootComponent() {
  return <Outlet />;
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="bg-page text-ink">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function NotFoundPage() {
  return (
    <SiteLayout showHomeLink>
      <section className="mt-section mb-section flex flex-col gap-2">
        <h1 className="font-serif text-title font-medium tracking-tight text-headline">
          Not found
        </h1>
        <p className="text-body">That page does not exist.</p>
        <Link to="/" className="link mt-4 self-start text-small">
          Return home
        </Link>
      </section>
    </SiteLayout>
  );
}
