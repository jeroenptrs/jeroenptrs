import type { ReactNode } from "react";
import { HeadContent, Link, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import alloVariableUrl from "../../design/fonts/AlloVariable.woff2?url";
import newsreaderNormalUrl from "../../design/fonts/newsreader-latin-opsz-normal.woff2?url";
import { SiteLayout } from "../components/SiteLayout";
import appCss from "../styles.css?url";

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
      { rel: "stylesheet", href: appCss },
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
