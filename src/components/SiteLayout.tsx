import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ActivityGrid } from "./ActivityGrid";

interface SiteLayoutProps {
  children: ReactNode;
  showHomeLink?: boolean;
  /**
   * When true, `<main>` spans full viewport width (e.g. for `/resume` so the
   * Game Boy shell can size to 95vw on small screens and center freely on wide
   * displays) while the site header and footer keep their standard alignment.
   */
  fullBleedMain?: boolean;
}

export function SiteLayout({
  children,
  showHomeLink = false,
  fullBleedMain = false,
}: SiteLayoutProps) {
  return (
    <div className="flex min-h-screen w-full flex-col bg-page font-sans text-body text-ink antialiased">
      {fullBleedMain ? (
        <>
          <div className="mx-gutter max-w-content md:mx-auto md:w-full">
            <header className="flex items-center justify-between gap-6 pt-3 pb-2 sm:pt-4 sm:pb-2">
              <ActivityGrid />
              <nav aria-label="Primary" className="flex items-baseline gap-6">
                {showHomeLink ? (
                  <Link to="/" className="link text-small">
                    About
                  </Link>
                ) : null}
                <Link to="/blog" className="link text-small">
                  Blog
                </Link>
              </nav>
            </header>
          </div>
          <main className="flex w-full flex-1 flex-col">{children}</main>
        </>
      ) : (
        <div className="mx-gutter flex max-w-content flex-1 flex-col md:mx-auto md:w-full">
          <header className="flex items-center justify-between gap-6 pt-8">
            <ActivityGrid />
            <nav aria-label="Primary" className="flex items-baseline gap-6">
              {showHomeLink ? (
                <Link to="/" className="link text-small">
                  About
                </Link>
              ) : null}
              <Link to="/blog" className="link text-small">
                Blog
              </Link>
            </nav>
          </header>

          <main className="flex flex-1 flex-col">{children}</main>
        </div>
      )}

      <footer className="w-full border-t border-rule">
        <div
          className={`mx-gutter flex max-w-content items-baseline justify-between gap-6 md:mx-auto md:w-full ${
            fullBleedMain ? "py-4" : "py-8"
          }`}
        >
          <a href="mailto:contact@jeroenpeeters.be" className="link text-small">
            contact@jeroenpeeters.be
          </a>
          <a href="/rss.xml" className="link text-small">
            RSS
          </a>
        </div>
      </footer>
    </div>
  );
}
