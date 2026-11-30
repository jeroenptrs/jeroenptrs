export type ResumeCmsSectionId = "maps" | "tilesets" | "sprites" | "dialogue" | "history";

export interface ResumeCmsNavItem {
  readonly id: ResumeCmsSectionId;
  readonly label: string;
  readonly to: "/cms/maps" | "/cms/tilesets" | "/cms/sprites" | "/cms/dialogue" | "/cms/history";
}

export const RESUME_CMS_NAV_ITEMS: readonly ResumeCmsNavItem[] = [
  { id: "maps", label: "Maps", to: "/cms/maps" },
  { id: "tilesets", label: "Tilesets", to: "/cms/tilesets" },
  { id: "sprites", label: "Sprites", to: "/cms/sprites" },
  { id: "dialogue", label: "Dialogue", to: "/cms/dialogue" },
  { id: "history", label: "History", to: "/cms/history" },
] as const;

function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const clean = pathname.split(/[?#]/, 1)[0] ?? "/";
  return clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

/**
 * Returns the active Resume CMS sidebar section for `pathname`, or `null` when
 * outside the Resume section (e.g. on `/cms` Posts).
 */
export function getActiveResumeCmsSection(pathname: string): ResumeCmsSectionId | null {
  const path = normalizePath(pathname);
  if (path === "/cms/maps" || path.startsWith("/cms/maps/")) return "maps";
  if (path === "/cms/tilesets" || path.startsWith("/cms/tilesets/")) return "tilesets";
  if (path === "/cms/sprites" || path.startsWith("/cms/sprites/")) return "sprites";
  if (path === "/cms/dialogue" || path.startsWith("/cms/dialogue/")) return "dialogue";
  if (path === "/cms/history" || path.startsWith("/cms/history/")) return "history";
  return null;
}

/**
 * True whenever the current CMS pathname belongs to the Resume section (and
 * therefore activates the top-level "Resume" header tab and wide sidebar shell).
 */
export function isResumeCmsPath(pathname: string): boolean {
  return getActiveResumeCmsSection(pathname) !== null;
}

/**
 * Extracts the active map ID and mode when viewing `/cms/maps/$mapId` or
 * `/cms/maps/$mapId/play`, so the sidebar can highlight the active map.
 */
export function getActiveResumeMapContext(
  pathname: string,
): { mapId: string; mode: "edit" | "play" } | null {
  const path = normalizePath(pathname);
  if (!path.startsWith("/cms/maps/")) return null;
  const parts = path.slice("/cms/maps/".length).split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const mapId = decodeURIComponent(parts[0]);
  const mode = parts[1] === "play" ? "play" : "edit";
  return { mapId, mode };
}
