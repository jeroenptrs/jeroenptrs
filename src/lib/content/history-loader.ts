import { compareHistoryEntries, parseHistoryMarkdown, type HistoryEntry } from "./history";

const rawHistoryModules = import.meta.glob<string>("/content/history/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

function fileSlugFromPath(modulePath: string): string {
  const filename = modulePath.split("/").pop() ?? "";
  return filename.replace(/\.md$/, "");
}

/**
 * Loads all professional history entries from `content/history/*.md`, sorted
 * by explicit `order` ascending and `startDate` descending.
 */
export function getAllHistoryEntries(): HistoryEntry[] {
  return Object.entries(rawHistoryModules)
    .map(([modulePath, raw]) =>
      parseHistoryMarkdown(raw, fileSlugFromPath(modulePath), modulePath.replace(/^\//, "")),
    )
    .sort(compareHistoryEntries);
}
