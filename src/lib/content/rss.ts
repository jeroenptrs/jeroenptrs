import { extractDiagramDirectives } from "../../diagrams/directive";
import { formatDiagramRssText } from "../../diagrams/registry";
import type { BlogPost } from "./types";

export const SITE_TITLE = "Jeroen Peeters";
export const SITE_DESCRIPTION = "Notes on product, software, and writing by Jeroen Peeters.";
export const CANONICAL_ORIGIN = "https://jeroenpeeters.be";

export interface RssFeedOptions {
  origin?: string;
  title?: string;
  description?: string;
  feedPath?: string;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function toRfc822Date(isoDate: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));

  if (Number.isNaN(date.getTime())) return null;
  return date.toUTCString();
}

export function buildRssItemDescription(
  post: Pick<BlogPost, "title" | "subtitle" | "body">,
): string {
  const parts: string[] = [post.subtitle || post.title];

  if (post.body) {
    const directives = extractDiagramDirectives(post.body);
    for (const directive of directives) {
      const text = formatDiagramRssText(directive.name, directive.caption);
      if (text) {
        parts.push(text);
      }
    }
  }

  return parts.join("\n\n");
}

export function buildRssFeed(posts: readonly BlogPost[], options?: RssFeedOptions): string {
  const origin = (options?.origin ?? CANONICAL_ORIGIN).replace(/\/+$/, "");
  const title = options?.title ?? SITE_TITLE;
  const description = options?.description ?? SITE_DESCRIPTION;
  const feedPath = options?.feedPath ?? "/rss.xml";
  const feedUrl = `${origin}${feedPath.startsWith("/") ? feedPath : `/${feedPath}`}`;

  const published = posts.filter((post) => !post.draft);
  const latestPubDate = published.length > 0 ? toRfc822Date(published[0].date) : null;

  const itemsXml = published
    .map((post) => {
      const postUrl = `${origin}/blog/${encodeURIComponent(post.slug)}`;
      const summary = buildRssItemDescription(post);
      const pubDate = toRfc822Date(post.date);

      const fields = [
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(postUrl)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>`,
        `      <description>${escapeXml(summary)}</description>`,
      ];

      if (pubDate) {
        fields.push(`      <pubDate>${escapeXml(pubDate)}</pubDate>`);
      }

      return `    <item>\n${fields.join("\n")}\n    </item>`;
    })
    .join("\n");

  const channelLines = [
    `    <title>${escapeXml(title)}</title>`,
    `    <link>${escapeXml(`${origin}/`)}</link>`,
    `    <description>${escapeXml(description)}</description>`,
    `    <language>en</language>`,
    `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
  ];

  if (latestPubDate) {
    channelLines.push(`    <lastBuildDate>${escapeXml(latestPubDate)}</lastBuildDate>`);
  }

  const body = itemsXml ? `${channelLines.join("\n")}\n${itemsXml}` : channelLines.join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    `  <channel>`,
    body,
    `  </channel>`,
    `</rss>`,
    "",
  ].join("\n");
}
