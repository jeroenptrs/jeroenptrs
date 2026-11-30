import { Link, Outlet, createFileRoute } from "@tanstack/react-router";
import { SiteLayout } from "../components/SiteLayout";

export const Route = createFileRoute("/cms")({
  head: () => ({
    meta: [
      { title: "Local CMS — Jeroen Peeters" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CmsLayout,
});

function CmsLayout() {
  if (!import.meta.env.DEV) {
    return (
      <SiteLayout showHomeLink>
        <section className="mt-section mb-section flex flex-col gap-2">
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            Local CMS
          </h1>
          <p className="text-body">
            The local Markdown CMS only runs in development via{" "}
            <code className="font-mono text-small">vp dev</code>.
          </p>
          <Link to="/" className="link mt-4 self-start text-small">
            Return home
          </Link>
        </section>
      </SiteLayout>
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-page font-sans text-body text-ink antialiased">
      <header className="w-full border-b border-rule">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-baseline justify-between gap-6 px-gutter py-5">
          <div className="flex flex-wrap items-baseline gap-6">
            <Link
              to="/cms"
              className="font-serif text-heading font-medium tracking-tight text-headline"
            >
              Local CMS
            </Link>
            <nav aria-label="CMS sections" className="flex flex-wrap items-baseline gap-5">
              <Link
                to="/cms"
                activeOptions={{ exact: true }}
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                Posts
              </Link>
              <Link
                to="/cms/maps"
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                Maps
              </Link>
              <Link
                to="/cms/tilesets"
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                Tilesets
              </Link>
              <Link
                to="/cms/sprites"
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                Sprites
              </Link>
              <Link
                to="/cms/dialogue"
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                Dialogue
              </Link>
              <Link
                to="/cms/history"
                activeProps={{ className: "text-small font-semibold text-headline" }}
                inactiveProps={{ className: "link text-small" }}
              >
                History
              </Link>
            </nav>
          </div>
          <div className="flex items-baseline gap-5 text-small">
            <Link to="/" className="link">
              Home
            </Link>
            <Link to="/blog" className="link">
              Blog
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
    </div>
  );
}
