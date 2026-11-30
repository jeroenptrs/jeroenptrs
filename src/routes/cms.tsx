import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { ResumeCmsShell } from "../components/cms/ResumeCmsShell";
import { SiteLayout } from "../components/SiteLayout";
import { getActiveCmsTopTab } from "../lib/cms/navigation";

export const Route = createFileRoute("/cms")({
  head: () => ({
    meta: [
      { title: "Local CMS — Jeroen Peeters" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CmsLayout,
});

export function CmsLayoutView({
  isDev,
  pathname,
  children,
}: {
  isDev: boolean;
  pathname: string;
  children: React.ReactNode;
}) {
  if (!isDev) {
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

  const activeTab = getActiveCmsTopTab(pathname);
  const inResumeSection = activeTab === "resume";

  return (
    <div className="flex min-h-screen w-full flex-col bg-page font-sans text-body text-ink antialiased">
      <header className="sticky top-0 z-30 w-full border-b border-rule bg-page">
        <div
          data-cms-header-width={inResumeSection ? "wide" : "narrow"}
          className={`mx-auto flex w-full flex-wrap items-baseline justify-between gap-6 px-gutter py-4 ${
            inResumeSection ? "max-w-7xl" : "max-w-5xl"
          }`}
        >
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
                data-cms-tab="posts"
                aria-current={activeTab === "posts" ? "page" : undefined}
                className={
                  activeTab === "posts"
                    ? "text-small font-semibold text-headline"
                    : "link text-small"
                }
              >
                Posts
              </Link>
              <Link
                to="/cms/maps"
                data-cms-tab="resume"
                aria-current={activeTab === "resume" ? "page" : undefined}
                className={
                  activeTab === "resume"
                    ? "text-small font-semibold text-headline"
                    : "link text-small"
                }
              >
                Resume
              </Link>
              <Link
                to="/cms/history"
                data-cms-tab="history"
                aria-current={activeTab === "history" ? "page" : undefined}
                className={
                  activeTab === "history"
                    ? "text-small font-semibold text-headline"
                    : "link text-small"
                }
              >
                History
              </Link>
            </nav>
          </div>
          <div className="flex items-baseline gap-5 text-small">
            <Link to="/resume" className="link">
              Game Boy
            </Link>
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
        {inResumeSection ? (
          <ResumeCmsShell pathname={pathname}>{children}</ResumeCmsShell>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function CmsLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <CmsLayoutView isDev={import.meta.env.DEV} pathname={pathname}>
      <Outlet />
    </CmsLayoutView>
  );
}
