import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  HISTORY_DIRECTORY,
  formatHistoryDateRange,
  type HistoryEntry,
  type HistoryLink,
} from "../../lib/content/history";
import { renderMarkdown } from "../../lib/content/markdown";
import { slugify } from "../../lib/content/registry";
import { MarkdownProse } from "../MarkdownProse";

interface HistoryDraft {
  originalSlug: string | null;
  slug: string;
  slugTouched: boolean;
  company: string;
  title: string;
  startDate: string;
  endDate: string;
  currentRole: boolean;
  location: string;
  order: string;
  links: HistoryLink[];
  dialogue: string;
  body: string;
}

function createEmptyDraft(nextOrder: number): HistoryDraft {
  return {
    originalSlug: null,
    slug: "",
    slugTouched: false,
    company: "",
    title: "",
    startDate: "",
    endDate: "",
    currentRole: false,
    location: "",
    order: String(nextOrder),
    links: [],
    dialogue: "",
    body: "",
  };
}

function entryToDraft(entry: HistoryEntry): HistoryDraft {
  return {
    originalSlug: entry.slug,
    slug: entry.slug,
    slugTouched: true,
    company: entry.company,
    title: entry.title,
    startDate: entry.startDate,
    endDate: entry.endDate,
    currentRole: entry.endDate === "",
    location: entry.location,
    order: String(entry.order),
    links: entry.links.map((item) => ({ ...item })),
    dialogue: entry.dialogue,
    body: entry.body,
  };
}

export function HistoryWorkspace({ selectedSlug }: { selectedSlug?: string }) {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<HistoryDraft>(() => createEmptyDraft(1));

  const nextOrderFor = (list: readonly HistoryEntry[]): number =>
    list.length === 0 ? 1 : Math.max(...list.map((item) => item.order)) + 1;

  const loadEntries = useCallback(
    async (preferSlug?: string | null) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const response = await fetch("/__cms/api/history");
        const data = (await response.json()) as {
          entries?: HistoryEntry[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error ?? "Failed to load professional history.");
        }
        const loaded = data.entries ?? [];
        setEntries(loaded);

        const targetSlug = preferSlug !== undefined ? preferSlug : selectedSlug;
        if (targetSlug === null) {
          setDraft(createEmptyDraft(nextOrderFor(loaded)));
        } else if (targetSlug) {
          const match = loaded.find((item) => item.slug === targetSlug);
          if (match) {
            setDraft(entryToDraft(match));
          } else {
            setErrorMessage(`History entry "${targetSlug}" not found.`);
            setDraft(createEmptyDraft(nextOrderFor(loaded)));
          }
        } else if (loaded.length > 0) {
          setDraft(entryToDraft(loaded[0]));
        } else {
          setDraft(createEmptyDraft(1));
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : "Could not reach local CMS API.");
      } finally {
        setLoading(false);
      }
    },
    [selectedSlug],
  );

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const updateDraftField = <K extends keyof HistoryDraft>(key: K, value: HistoryDraft[K]) => {
    setStatusMessage(null);
    setErrorMessage(null);
    setConfirmDelete(false);
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "slug") {
        next.slugTouched = true;
      } else if (
        (key === "company" || key === "title") &&
        typeof value === "string" &&
        !prev.slugTouched &&
        prev.originalSlug === null
      ) {
        const company = key === "company" ? value : prev.company;
        const title = key === "title" ? value : prev.title;
        next.slug = slugify(`${company} ${title}`);
      }
      return next;
    });
  };

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const isNew = draft.originalSlug === null;
      const endpoint =
        draft.originalSlug === null
          ? "/__cms/api/history"
          : `/__cms/api/history/${encodeURIComponent(draft.originalSlug)}`;

      const response = await fetch(endpoint, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: draft.slug,
          company: draft.company,
          title: draft.title,
          startDate: draft.startDate,
          endDate: draft.currentRole ? "" : draft.endDate,
          location: draft.location,
          order: Number.parseInt(draft.order, 10) || 0,
          links: draft.links.filter((item) => item.url.trim() !== ""),
          dialogue: draft.dialogue,
          body: draft.body,
        }),
      });

      const data = (await response.json()) as {
        entry?: HistoryEntry;
        error?: string;
      };
      if (!response.ok || !data.entry) {
        throw new Error(data.error ?? "Failed to save history entry.");
      }

      await loadEntries(data.entry.slug);
      setStatusMessage(`Saved ${data.entry.filePath}`);
      if (selectedSlug !== data.entry.slug) {
        await navigate({
          to: "/cms/history/$slug",
          params: { slug: data.entry.slug },
          replace: true,
        });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }, [draft, loadEntries, navigate, saving, selectedSlug]);

  const handleDelete = async () => {
    if (!draft.originalSlug || saving) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const deletingSlug = draft.originalSlug;
      const response = await fetch(`/__cms/api/history/${encodeURIComponent(deletingSlug)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to delete entry.");
      }

      setConfirmDelete(false);
      await loadEntries(undefined);
      setStatusMessage(`Deleted ${HISTORY_DIRECTORY}/${deletingSlug}.md`);
      if (selectedSlug) {
        await navigate({ to: "/cms/history", replace: true });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to delete.");
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const swapIndex = index + delta;
    if (saving || swapIndex < 0 || swapIndex >= entries.length) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const reordered = entries.slice();
      const [moved] = reordered.splice(index, 1);
      reordered.splice(swapIndex, 0, moved);

      // Assign clean 1-based sort orders to keep order explicit and deterministic.
      for (let i = 0; i < reordered.length; i++) {
        const item = reordered[i];
        const nextOrder = i + 1;
        if (item.order === nextOrder) continue;
        const response = await fetch(`/__cms/api/history/${encodeURIComponent(item.slug)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slug: item.slug,
            company: item.company,
            title: item.title,
            startDate: item.startDate,
            endDate: item.endDate,
            location: item.location,
            order: nextOrder,
            links: item.links,
            dialogue: item.dialogue,
            body: item.body,
          }),
        });
        if (!response.ok) {
          throw new Error(`Failed to update sort order for ${item.slug}.`);
        }
      }

      await loadEntries(draft.originalSlug ?? moved.slug);
      setStatusMessage("Updated sort order.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to reorder entries.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const previewHtml = useMemo(
    () => (editorTab === "preview" ? renderMarkdown(draft.body) : ""),
    [draft.body, editorTab],
  );

  const targetFilePath = draft.slug
    ? `${HISTORY_DIRECTORY}/${draft.slug}.md`
    : `${HISTORY_DIRECTORY}/<slug>.md`;

  return (
    <div
      data-cms-page="history"
      className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-10 px-gutter py-10 md:grid-cols-[17rem_minmax(0,1fr)]"
    >
      <aside className="flex flex-col gap-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-small font-semibold">Professional history</h2>
          <button
            type="button"
            onClick={() => {
              setDraft(createEmptyDraft(nextOrderFor(entries)));
              setEditorTab("write");
              setConfirmDelete(false);
              setStatusMessage(null);
              setErrorMessage(null);
              if (selectedSlug) {
                void navigate({ to: "/cms/history" });
              }
            }}
            className="link cursor-pointer text-small font-medium"
          >
            New entry
          </button>
        </div>

        {loading ? (
          <p className="text-small">Loading...</p>
        ) : entries.length === 0 ? (
          <p className="text-small">No history entries yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {entries.map((entry, index) => {
              const isSelected = draft.originalSlug === entry.slug;
              return (
                <li key={entry.slug} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(entryToDraft(entry));
                      setConfirmDelete(false);
                      setStatusMessage(null);
                      setErrorMessage(null);
                      void navigate({
                        to: "/cms/history/$slug",
                        params: { slug: entry.slug },
                      });
                    }}
                    className={`flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 border-l-2 py-3 pl-3 text-left transition-colors ${
                      isSelected ? "border-ink" : "border-transparent hover:border-link-hover"
                    }`}
                  >
                    <span
                      className={`truncate font-serif text-small ${
                        isSelected ? "font-semibold" : "font-normal"
                      }`}
                    >
                      {entry.company || entry.title}
                    </span>
                    {entry.company && entry.title ? (
                      <span className="truncate text-xs">{entry.title}</span>
                    ) : null}
                    <span className="flex items-baseline gap-2 text-xs tabular-nums">
                      <span>#{entry.order}</span>
                      <span>{formatHistoryDateRange(entry.startDate, entry.endDate)}</span>
                    </span>
                  </button>

                  <div className="flex shrink-0 flex-col gap-0.5 pr-1 text-xs">
                    <button
                      type="button"
                      aria-label={`Move ${entry.company || entry.title} up`}
                      disabled={saving || index === 0}
                      onClick={() => void handleMove(index, -1)}
                      className="cursor-pointer px-1 font-mono hover:text-link-hover disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${entry.company || entry.title} down`}
                      disabled={saving || index === entries.length - 1}
                      onClick={() => void handleMove(index, 1)}
                      className="cursor-pointer px-1 font-mono hover:text-link-hover disabled:opacity-30"
                    >
                      ↓
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
          <div className="flex flex-col gap-0.5">
            <h1 className="font-serif text-title font-medium tracking-tight text-headline">
              {draft.originalSlug ? "Edit role" : "New role"}
            </h1>
            <p className="font-mono text-xs">{targetFilePath}</p>
          </div>

          <div className="flex flex-wrap items-baseline gap-4 text-small">
            {draft.originalSlug ? (
              confirmDelete ? (
                <span className="flex items-baseline gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete()}
                    className="link cursor-pointer font-semibold"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="link cursor-pointer"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="link cursor-pointer"
                >
                  Delete
                </button>
              )
            ) : null}

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="cursor-pointer border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save entry"}
            </button>
          </div>
        </div>

        {errorMessage ? (
          <p role="alert" className="border border-rule px-4 py-2.5 text-small">
            {errorMessage}
          </p>
        ) : null}

        {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
          className="flex flex-col gap-5"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Company</span>
              <input
                type="text"
                required
                value={draft.company}
                placeholder="DeltaBlue"
                onChange={(event) => updateDraftField("company", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Title</span>
              <input
                type="text"
                required
                value={draft.title}
                placeholder="Product Development Lead"
                onChange={(event) => updateDraftField("title", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Start date</span>
              <input
                type="text"
                required
                value={draft.startDate}
                placeholder="YYYY, YYYY-MM, or YYYY-MM-DD"
                onChange={(event) => updateDraftField("startDate", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
              />
            </label>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor="history-end-date" className="text-small font-medium">
                  End date
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={draft.currentRole}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      updateDraftField("currentRole", checked);
                      if (checked) updateDraftField("endDate", "");
                    }}
                    className="accent-link-hover"
                  />
                  <span>Current role</span>
                </label>
              </div>
              <input
                id="history-end-date"
                type="text"
                disabled={draft.currentRole}
                value={draft.currentRole ? "" : draft.endDate}
                placeholder={
                  draft.currentRole ? "Present" : "YYYY, YYYY-MM, or YYYY-MM-DD (empty if current)"
                }
                onChange={(event) => updateDraftField("endDate", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none disabled:opacity-50"
              />
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Location</span>
              <input
                type="text"
                value={draft.location}
                placeholder="Ghent, Belgium"
                onChange={(event) => updateDraftField("location", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-small font-medium">Slug</span>
                <input
                  type="text"
                  required
                  value={draft.slug}
                  placeholder="deltablue-lead"
                  onChange={(event) => updateDraftField("slug", event.target.value)}
                  className="w-full border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-small font-medium">Order</span>
                <input
                  type="number"
                  value={draft.order}
                  onChange={(event) => updateDraftField("order", event.target.value)}
                  className="w-full border border-rule bg-page px-3 py-2 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-small font-medium">In-game dialogue line (stub)</span>
              <input
                type="text"
                value={draft.dialogue}
                placeholder="Optional short line for future NPC / sign interaction"
                onChange={(event) => updateDraftField("dialogue", event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-rule pt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-small font-medium">Links</span>
              <button
                type="button"
                onClick={() => updateDraftField("links", [...draft.links, { label: "", url: "" }])}
                className="link cursor-pointer text-xs font-medium"
              >
                + Add link
              </button>
            </div>

            {draft.links.length === 0 ? (
              <p className="text-xs">No links attached.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {draft.links.map((link, index) => (
                  <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[12rem_1fr_auto]">
                    <input
                      type="text"
                      value={link.label}
                      placeholder="Label (e.g. Website)"
                      onChange={(event) => {
                        const next = draft.links.slice();
                        next[index] = { ...link, label: event.target.value };
                        updateDraftField("links", next);
                      }}
                      className="border border-rule bg-page px-3 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
                    />
                    <input
                      type="url"
                      value={link.url}
                      placeholder="https://..."
                      onChange={(event) => {
                        const next = draft.links.slice();
                        next[index] = { ...link, url: event.target.value };
                        updateDraftField("links", next);
                      }}
                      className="border border-rule bg-page px-3 py-1.5 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = draft.links.filter((_, idx) => idx !== index);
                        updateDraftField("links", next);
                      }}
                      className="link cursor-pointer self-center px-1 text-xs"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between border-b border-rule pb-2">
              <span className="text-small font-medium">Description & highlights (Markdown)</span>
              <div className="flex items-baseline gap-4 text-small">
                <button
                  type="button"
                  onClick={() => setEditorTab("write")}
                  className={`cursor-pointer ${editorTab === "write" ? "font-semibold" : "link"}`}
                >
                  Write
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTab("preview")}
                  className={`cursor-pointer ${editorTab === "preview" ? "font-semibold" : "link"}`}
                >
                  Preview
                </button>
              </div>
            </div>

            {editorTab === "write" ? (
              <textarea
                rows={12}
                value={draft.body}
                placeholder="Role summary, key projects, and highlights..."
                onChange={(event) => updateDraftField("body", event.target.value)}
                className="w-full resize-y border border-rule bg-page p-4 font-mono text-small leading-relaxed text-ink focus:border-link-hover focus:outline-none"
              />
            ) : (
              <div className="min-h-48 border border-rule p-6">
                {draft.body.trim() ? (
                  <MarkdownProse html={previewHtml} className="max-w-content" />
                ) : (
                  <p className="text-small">Nothing to preview yet.</p>
                )}
              </div>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
