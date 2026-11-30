import { createFileRoute } from "@tanstack/react-router";
import { ArticleList } from "../components/ArticleList";
import { HistorySection } from "../components/HistorySection";
import { SiteLayout } from "../components/SiteLayout";
import { getAllBlogPosts } from "../lib/content/blog";
import { getAllHistoryEntries } from "../lib/content/history-loader";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const historyEntries = getAllHistoryEntries();
  const posts = getAllBlogPosts({ includeDrafts: false });

  return (
    <SiteLayout>
      <section className="mt-section flex flex-col gap-1">
        <h1 className="font-serif text-title font-medium tracking-tight text-headline">
          About Jeroen Peeters
        </h1>
        <p className="text-body">Product Development Lead at DeltaBlue</p>
      </section>

      <HistorySection entries={historyEntries} />
      <ArticleList posts={posts} heading="Writing" />
    </SiteLayout>
  );
}
