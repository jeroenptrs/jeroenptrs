import { parseMarkdownDocument } from "./frontmatter";
import type { BlogPost } from "./types";

const rawBlogModules = import.meta.glob<string>("/content/blog/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

function fileSlugFromPath(modulePath: string): string {
  const filename = modulePath.split("/").pop() ?? "";
  return filename.replace(/\.md$/, "");
}

function toBlogPost(modulePath: string, raw: string): BlogPost {
  const { frontmatter, body } = parseMarkdownDocument(raw);
  const fallbackSlug = fileSlugFromPath(modulePath);

  const title =
    typeof frontmatter.title === "string" && frontmatter.title.trim()
      ? frontmatter.title.trim()
      : fallbackSlug;
  const subtitle = typeof frontmatter.subtitle === "string" ? frontmatter.subtitle.trim() : "";
  const date = typeof frontmatter.date === "string" ? frontmatter.date.trim() : "";
  const slug =
    typeof frontmatter.slug === "string" && frontmatter.slug.trim()
      ? frontmatter.slug.trim()
      : fallbackSlug;
  const draft = frontmatter.draft === true;

  return {
    title,
    subtitle,
    date,
    slug,
    draft,
    body,
    filePath: modulePath.replace(/^\//, ""),
  };
}

function comparePostsDesc(a: BlogPost, b: BlogPost): number {
  const dateOrder = b.date.localeCompare(a.date);
  if (dateOrder !== 0) return dateOrder;
  return a.slug.localeCompare(b.slug);
}

export function getAllBlogPosts(options?: { includeDrafts?: boolean }): BlogPost[] {
  const includeDrafts = options?.includeDrafts ?? false;
  const posts = Object.entries(rawBlogModules).map(([path, raw]) => toBlogPost(path, raw));

  return posts.filter((post) => includeDrafts || !post.draft).sort(comparePostsDesc);
}

export function getBlogPostBySlug(
  slug: string,
  options?: { includeDrafts?: boolean },
): BlogPost | undefined {
  return getAllBlogPosts(options).find((post) => post.slug === slug);
}
