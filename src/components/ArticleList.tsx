import { Link } from "@tanstack/react-router";
import { formatDate } from "../lib/content/dates";
import type { BlogPost } from "../lib/content/types";

interface ArticleListProps {
  posts: readonly BlogPost[];
}

export function ArticleList({ posts }: ArticleListProps) {
  if (posts.length === 0) {
    return (
      <section aria-label="Articles" className="mt-section mb-section">
        <p className="text-small">No articles published yet.</p>
      </section>
    );
  }

  return (
    <section aria-label="Articles" className="mt-section mb-section">
      <ul className="flex flex-col gap-item">
        {posts.map((post) => (
          <li
            key={post.slug}
            className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <Link
                to="/blog/$slug"
                params={{ slug: post.slug }}
                className="link link-headline self-start font-serif text-heading font-medium"
              >
                {post.title}
              </Link>
              {post.subtitle ? <p className="text-small">{post.subtitle}</p> : null}
            </div>
            <time dateTime={post.date} className="shrink-0 text-small tabular-nums">
              {formatDate(post.date)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
}
