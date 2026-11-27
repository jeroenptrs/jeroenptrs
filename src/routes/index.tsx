import { createFileRoute } from "@tanstack/react-router";
import { ArticleList } from "../components/ArticleList";
import { SiteLayout } from "../components/SiteLayout";
import { getAllBlogPosts } from "../lib/content/blog";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const posts = getAllBlogPosts({ includeDrafts: false });

  return (
    <SiteLayout>
      <section className="mt-section flex flex-col gap-1">
        <h1 className="font-serif text-title font-medium tracking-tight text-headline">
          About Jeroen Peeters
        </h1>
        <p className="text-body">Product Development Lead at DeltaBlue</p>
      </section>

      <ArticleList posts={posts} />
    </SiteLayout>
  );
}
