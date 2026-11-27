import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { SiteLayout } from "../../components/SiteLayout";
import { getBlogPostBySlug } from "../../lib/content/blog";
import { formatDate } from "../../lib/content/dates";
import { renderMarkdown } from "../../lib/content/markdown";

export const Route = createFileRoute("/blog/$slug")({
  loader: ({ params }) => {
    const post = getBlogPostBySlug(params.slug, {
      includeDrafts: import.meta.env.DEV,
    });
    if (!post) {
      throw notFound();
    }
    return {
      post,
      html: renderMarkdown(post.body),
    };
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData ? `${loaderData.post.title} — Jeroen Peeters` : "Jeroen Peeters",
      },
    ],
  }),
  component: BlogPostPage,
});

function BlogPostPage() {
  const { post, html } = Route.useLoaderData();

  return (
    <SiteLayout showHomeLink>
      <article className="mt-section mb-section flex flex-col">
        <header className="flex flex-col gap-1">
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            {post.title}
          </h1>
          {post.subtitle ? <p className="text-body">{post.subtitle}</p> : null}
          <div className="mt-2 flex items-baseline gap-3 text-small">
            <time dateTime={post.date} className="tabular-nums">
              {formatDate(post.date)}
            </time>
            {post.draft ? <span className="italic">Draft preview</span> : null}
          </div>
        </header>

        <div
          className="article-prose mt-10"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
          dangerouslySetInnerHTML={{ __html: html }}
        />

        <div className="mt-section">
          <Link to="/blog" className="link text-small">
            All articles
          </Link>
        </div>
      </article>
    </SiteLayout>
  );
}
