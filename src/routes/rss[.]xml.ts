import { createFileRoute } from "@tanstack/react-router";
import { getAllBlogPosts } from "../lib/content/blog";
import { CANONICAL_ORIGIN, buildRssFeed } from "../lib/content/rss";

export const Route = createFileRoute("/rss.xml")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const origin = import.meta.env.DEV ? new URL(request.url).origin : CANONICAL_ORIGIN;
        const posts = getAllBlogPosts({ includeDrafts: false });
        const xml = buildRssFeed(posts, { origin });

        return new Response(xml, {
          status: 200,
          headers: {
            "Content-Type": "application/rss+xml; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        });
      },
    },
  },
});
