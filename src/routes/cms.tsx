import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { SiteLayout } from "../components/SiteLayout";
import { formatDate, todayIsoDate } from "../lib/content/dates";
import { renderMarkdown } from "../lib/content/markdown";
import { CONTENT_TYPES, slugify } from "../lib/content/registry";
import type { ContentEntry, ContentTypeDefinition, FrontmatterRecord } from "../lib/content/types";

export const Route = createFileRoute("/cms")({
  head: () => ({
    meta: [{ title: "Local CMS — Jeroen Peeters" }],
  }),
  component: LocalCmsPage,
});

interface EditorDraft {
  originalSlug: string | null;
  frontmatter: FrontmatterRecord;
  body: string;
  slugTouched: boolean;
}

function createEmptyDraft(contentType: ContentTypeDefinition): EditorDraft {
  const frontmatter: FrontmatterRecord = {};
  for (const field of contentType.fields) {
    if (field.kind === "boolean") {
      frontmatter[field.name] = true;
    } else if (field.kind === "date") {
      frontmatter[field.name] = todayIsoDate();
    } else {
      frontmatter[field.name] = "";
    }
  }

  return {
    originalSlug: null,
    frontmatter,
    body: "",
    slugTouched: false,
  };
}

function entryToDraft(entry: ContentEntry): EditorDraft {
  return {
    originalSlug: entry.slug,
    frontmatter: { ...entry.frontmatter },
    body: entry.body,
    slugTouched: true,
  };
}

function LocalCmsPage() {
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

  return <LocalCmsWorkspace />;
}

function LocalCmsWorkspace() {
  const [contentTypes, setContentTypes] = useState<readonly ContentTypeDefinition[]>(CONTENT_TYPES);
  const [activeTypeId, setActiveTypeId] = useState<string>(CONTENT_TYPES[0]?.id ?? "blog");
  const [entries, setEntries] = useState<ContentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeType = useMemo(
    () => contentTypes.find((item) => item.id === activeTypeId) ?? contentTypes[0],
    [contentTypes, activeTypeId],
  );

  const [draft, setDraft] = useState<EditorDraft>(() => createEmptyDraft(activeType));

  const loadEntries = useCallback(
    async (typeDef: ContentTypeDefinition, selectSlug?: string | null) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const response = await fetch(`/__cms/api/entries/${typeDef.id}`);
        const data = (await response.json()) as {
          entries?: ContentEntry[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error ?? "Failed to load entries.");
        }
        const loaded = data.entries ?? [];
        setEntries(loaded);

        if (selectSlug === null) {
          setDraft(createEmptyDraft(typeDef));
        } else if (selectSlug) {
          const match = loaded.find((item) => item.slug === selectSlug);
          setDraft(match ? entryToDraft(match) : createEmptyDraft(typeDef));
        } else if (loaded.length > 0) {
          setDraft(entryToDraft(loaded[0]));
        } else {
          setDraft(createEmptyDraft(typeDef));
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : "Could not reach local CMS API.");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/__cms/api/types");
        if (res.ok) {
          const data = (await res.json()) as {
            types?: ContentTypeDefinition[];
          };
          if (data.types && data.types.length > 0) {
            setContentTypes(data.types);
          }
        }
      } catch {
        // Fallback to static registry
      }
    })();
  }, []);

  useEffect(() => {
    void loadEntries(activeType);
    setConfirmDelete(false);
    setStatusMessage(null);
  }, [activeType, loadEntries]);

  const handleFieldChange = (name: string, value: string | boolean) => {
    setStatusMessage(null);
    setErrorMessage(null);
    setConfirmDelete(false);

    setDraft((prev) => {
      const nextFrontmatter: FrontmatterRecord = {
        ...prev.frontmatter,
        [name]: value,
      };
      let slugTouched = prev.slugTouched;

      if (name === "slug") {
        slugTouched = true;
      } else if (
        name === "title" &&
        typeof value === "string" &&
        !prev.slugTouched &&
        prev.originalSlug === null
      ) {
        nextFrontmatter.slug = slugify(value);
      }

      return {
        ...prev,
        frontmatter: nextFrontmatter,
        slugTouched,
      };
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
          ? `/__cms/api/entries/${activeType.id}`
          : `/__cms/api/entries/${activeType.id}/${encodeURIComponent(draft.originalSlug)}`;

      const response = await fetch(endpoint, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          frontmatter: draft.frontmatter,
          body: draft.body,
        }),
      });

      const data = (await response.json()) as {
        entry?: ContentEntry;
        error?: string;
      };
      if (!response.ok || !data.entry) {
        throw new Error(data.error ?? "Failed to save entry.");
      }

      await loadEntries(activeType, data.entry.slug);
      setStatusMessage(`Saved ${data.entry.filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }, [activeType, draft, loadEntries, saving]);

  const handleDelete = async () => {
    if (!draft.originalSlug || saving) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/__cms/api/entries/${activeType.id}/${encodeURIComponent(draft.originalSlug)}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to delete entry.");
      }

      setConfirmDelete(false);
      await loadEntries(activeType);
      setStatusMessage(`Deleted ${activeType.directory}/${draft.originalSlug}.md`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to delete.");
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

  const currentSlug = typeof draft.frontmatter.slug === "string" ? draft.frontmatter.slug : "";
  const targetFilePath = currentSlug
    ? `${activeType.directory}/${currentSlug}.md`
    : `${activeType.directory}/<slug>.md`;

  return (
    <div className="flex min-h-screen w-full flex-col bg-page font-sans text-body text-ink antialiased">
      <header className="w-full border-b border-rule">
        <div className="mx-auto flex w-full max-w-5xl items-baseline justify-between gap-6 px-gutter py-5">
          <div className="flex items-baseline gap-6">
            <span className="font-serif text-heading font-medium tracking-tight text-headline">
              Local CMS
            </span>
            <nav aria-label="Content types" className="flex items-baseline gap-4">
              {contentTypes.map((typeDef) => (
                <button
                  key={typeDef.id}
                  type="button"
                  onClick={() => setActiveTypeId(typeDef.id)}
                  className={`cursor-pointer text-small ${
                    typeDef.id === activeType.id ? "font-semibold" : "link"
                  }`}
                >
                  {typeDef.label}
                </button>
              ))}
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

      <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-10 px-gutter py-10 md:grid-cols-[17rem_1fr]">
        <aside className="flex flex-col gap-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-small font-semibold">{activeType.label}</h2>
            <button
              type="button"
              onClick={() => {
                setDraft(createEmptyDraft(activeType));
                setEditorTab("write");
                setConfirmDelete(false);
                setStatusMessage(null);
                setErrorMessage(null);
              }}
              className="link cursor-pointer text-small font-medium"
            >
              New {activeType.singularLabel}
            </button>
          </div>

          {loading ? (
            <p className="text-small">Loading...</p>
          ) : entries.length === 0 ? (
            <p className="text-small">No {activeType.label.toLowerCase()} yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-rule border-t border-b border-rule">
              {entries.map((entry) => {
                const isSelected = draft.originalSlug === entry.slug;
                const title =
                  typeof entry.frontmatter.title === "string" && entry.frontmatter.title
                    ? entry.frontmatter.title
                    : entry.slug;
                const date =
                  typeof entry.frontmatter.date === "string" ? entry.frontmatter.date : "";
                const isDraft = entry.frontmatter.draft === true;

                return (
                  <li key={entry.slug}>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(entryToDraft(entry));
                        setConfirmDelete(false);
                        setStatusMessage(null);
                        setErrorMessage(null);
                      }}
                      className={`flex w-full cursor-pointer flex-col gap-0.5 border-l-2 py-3 pl-3 text-left transition-colors ${
                        isSelected ? "border-ink" : "border-transparent hover:border-link-hover"
                      }`}
                    >
                      <span
                        className={`font-serif text-small ${
                          isSelected ? "font-semibold" : "font-normal"
                        }`}
                      >
                        {title}
                      </span>
                      <span className="flex items-baseline gap-2 text-xs tabular-nums">
                        {date ? <span>{formatDate(date)}</span> : null}
                        {isDraft ? <span className="italic">Draft</span> : null}
                      </span>
                    </button>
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
                {draft.originalSlug ? "Edit" : "New"} {activeType.singularLabel}
              </h1>
              <p className="font-mono text-xs">{targetFilePath}</p>
            </div>

            <div className="flex flex-wrap items-baseline gap-4 text-small">
              {draft.originalSlug && activeType.id === "blog" ? (
                <Link to="/blog/$slug" params={{ slug: draft.originalSlug }} className="link">
                  Open post
                </Link>
              ) : null}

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
                {saving ? "Saving..." : "Save file"}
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
              {activeType.fields.map((field) => {
                if (field.kind === "boolean") {
                  const checked = draft.frontmatter[field.name] === true;
                  return (
                    <label
                      key={field.name}
                      className="flex cursor-pointer items-center gap-2.5 self-end py-2 text-small text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => handleFieldChange(field.name, event.target.checked)}
                        className="h-4 w-4 accent-link-hover"
                      />
                      <span>{field.label} (hidden from homepage and /blog when checked)</span>
                    </label>
                  );
                }

                const value =
                  typeof draft.frontmatter[field.name] === "string"
                    ? (draft.frontmatter[field.name] as string)
                    : "";
                const fullWidth = field.name === "title" || field.name === "subtitle";

                return (
                  <label
                    key={field.name}
                    className={`flex flex-col gap-1.5 ${fullWidth ? "sm:col-span-2" : ""}`}
                  >
                    <span className="text-small font-medium">{field.label}</span>
                    <input
                      type={field.kind === "date" ? "date" : "text"}
                      required={field.required}
                      value={value}
                      placeholder={field.placeholder}
                      onChange={(event) => handleFieldChange(field.name, event.target.value)}
                      className={`w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none ${
                        field.kind === "slug" ? "font-mono" : ""
                      }`}
                    />
                  </label>
                );
              })}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between border-b border-rule pb-2">
                <span className="text-small font-medium">Body (Markdown)</span>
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
                    className={`cursor-pointer ${
                      editorTab === "preview" ? "font-semibold" : "link"
                    }`}
                  >
                    Preview
                  </button>
                </div>
              </div>

              {editorTab === "write" ? (
                <textarea
                  rows={16}
                  value={draft.body}
                  placeholder="Write your post in Markdown..."
                  onChange={(event) => {
                    setStatusMessage(null);
                    setDraft((prev) => ({ ...prev, body: event.target.value }));
                  }}
                  className="w-full resize-y border border-rule bg-page p-4 font-mono text-small leading-relaxed text-ink focus:border-link-hover focus:outline-none"
                />
              ) : (
                <div className="min-h-64 border border-rule p-6">
                  {draft.body.trim() ? (
                    <div
                      className="article-prose max-w-content"
                      // biome-ignore lint/security/noDangerouslySetInnerHtml: Local developer preview
                      dangerouslySetInnerHTML={{ __html: previewHtml }}
                    />
                  ) : (
                    <p className="text-small">Nothing to preview yet.</p>
                  )}
                </div>
              )}
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
