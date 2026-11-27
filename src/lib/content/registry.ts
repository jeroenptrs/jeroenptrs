import type { ContentTypeDefinition } from "./types";

/**
 * Registry of local Markdown content types.
 * Add new entries here (e.g. "notes", "projects") to extend both the
 * site content loaders and the local CMS without changing CMS internals.
 */
export const CONTENT_TYPES: readonly ContentTypeDefinition[] = [
  {
    id: "blog",
    label: "Blog posts",
    singularLabel: "post",
    directory: "content/blog",
    routeBase: "/blog",
    fields: [
      {
        name: "title",
        label: "Title",
        kind: "text",
        required: true,
        placeholder: "Post title",
      },
      {
        name: "subtitle",
        label: "Subtitle",
        kind: "text",
        required: false,
        placeholder: "One-line summary",
      },
      {
        name: "date",
        label: "Date",
        kind: "date",
        required: true,
        placeholder: "YYYY-MM-DD",
      },
      {
        name: "slug",
        label: "Slug",
        kind: "slug",
        required: true,
        placeholder: "url-friendly-slug",
      },
      {
        name: "draft",
        label: "Draft",
        kind: "boolean",
        required: false,
      },
    ],
  },
] as const;

export function getContentType(typeId: string): ContentTypeDefinition | undefined {
  return CONTENT_TYPES.find((item) => item.id === typeId);
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
