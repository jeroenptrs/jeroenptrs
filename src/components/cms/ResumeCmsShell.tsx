import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  RESUME_CMS_NAV_ITEMS,
  getActiveResumeCmsSection,
  getActiveResumeMapContext,
} from "../../lib/cms/navigation";

export interface ResumeCmsShellProps {
  pathname: string;
  children: ReactNode;
}

/**
 * Shared wide workspace shell for all Resume CMS routes (Maps, Tilesets, Sprites,
 * Dialogue, History). Keeps navigation in a persistent left sidebar and lets
 * editors use the full wide canvas width instead of the narrow post column.
 */
export function ResumeCmsShell({ pathname, children }: ResumeCmsShellProps) {
  const activeSection = getActiveResumeCmsSection(pathname);
  const activeMap = getActiveResumeMapContext(pathname);

  return (
    <div
      data-cms-shell="resume-wide"
      className="mx-auto grid w-full max-w-[96rem] flex-1 grid-cols-1 gap-8 px-gutter py-8 md:grid-cols-[12rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,1fr)]"
    >
      <aside
        aria-label="Resume CMS sections"
        className="flex flex-col gap-5 border-b border-rule pb-5 md:sticky md:top-[5.25rem] md:self-start md:border-r md:border-b-0 md:pr-6 md:pb-0"
      >
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] tracking-wider uppercase opacity-75">Resume</span>
          <nav
            aria-label="Resume sections"
            className="flex flex-wrap gap-x-4 gap-y-1 md:flex-col md:gap-1"
          >
            {RESUME_CMS_NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <div key={item.id} className="flex flex-col">
                  <Link
                    to={item.to}
                    data-resume-nav={item.id}
                    aria-current={isActive ? "page" : undefined}
                    className={`border-l-2 py-1.5 pl-3 text-small transition-colors ${
                      isActive
                        ? "border-ink font-semibold text-headline"
                        : "link border-transparent"
                    }`}
                  >
                    {item.label}
                  </Link>

                  {item.id === "maps" && activeMap ? (
                    <div
                      data-active-map={activeMap.mapId}
                      className="mt-1 ml-3 flex flex-col gap-1 border-l border-rule pl-3 text-xs"
                    >
                      <span className="truncate font-mono font-medium text-headline">
                        {activeMap.mapId}
                      </span>
                      <div className="flex items-baseline gap-3">
                        <Link
                          to="/cms/maps/$mapId"
                          params={{ mapId: activeMap.mapId }}
                          className={
                            activeMap.mode === "edit" ? "font-semibold text-headline" : "link"
                          }
                        >
                          Editor
                        </Link>
                        <Link
                          to="/cms/maps/$mapId/play"
                          params={{ mapId: activeMap.mapId }}
                          className={
                            activeMap.mode === "play" ? "font-semibold text-headline" : "link"
                          }
                        >
                          Play
                        </Link>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="hidden border-t border-rule pt-4 md:flex md:flex-col md:gap-1.5">
          <Link to="/resume" className="link text-xs">
            Open /resume Game Boy
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
