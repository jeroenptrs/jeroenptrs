import { createFileRoute } from "@tanstack/react-router";
import { ArticleList } from "../../components/ArticleList";
import { SiteLayout } from "../../components/SiteLayout";
import { getAllBlogPosts } from "../../lib/content/blog";

export const Route = createFileRoute("/blog/")({
  head: () => ({
    meta: [{ title: "Blog — Jeroen Peeters" }],
  }),
  component: BlogIndexPage,
});

function BlogIndexPage() {
  const posts = getAllBlogPosts({ includeDrafts: false });

  return (
    <SiteLayout showHomeLink>
      <section className="mt-section flex flex-col gap-1">
        <h1 className="font-serif text-title font-medium tracking-tight text-headline">Blog</h1>
        <p className="text-body">Notes on product, software, and writing.</p>
      </section>

      <ArticleList posts={posts} />
    </SiteLayout>
  );
}
