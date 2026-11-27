import { useEffect, useMemo, useRef } from "react";
import { getDiagram } from "../diagrams/registry";
import { loadTwitterWidgets, resolvePageTheme } from "../lib/embeds/twitterWidgets";

interface MarkdownProseProps {
  html: string;
  className?: string;
}

type ProseSegment =
  | { kind: "html"; html: string }
  | { kind: "diagram"; name: string; caption?: string };

const DIAGRAM_FIGURE_RE = /<figure\b([^>]*\bdata-diagram="([^"]+)"[^>]*)>[\s\S]*?<\/figure>\n?/g;
const CAPTION_ATTR_RE = /\bdata-diagram-caption="([^"]*)"/;

function unescapeHtmlAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function splitHtmlIntoSegments(html: string): ProseSegment[] {
  const segments: ProseSegment[] = [];
  DIAGRAM_FIGURE_RE.lastIndex = 0;

  let lastIndex = 0;
  let match = DIAGRAM_FIGURE_RE.exec(html);

  while (match !== null) {
    const [fullMatch, attrs, name] = match;
    if (getDiagram(name)) {
      if (match.index > lastIndex) {
        segments.push({ kind: "html", html: html.slice(lastIndex, match.index) });
      }
      const captionMatch = CAPTION_ATTR_RE.exec(attrs);
      const caption = captionMatch ? unescapeHtmlAttribute(captionMatch[1]) : undefined;
      segments.push({ kind: "diagram", name, caption });
      lastIndex = match.index + fullMatch.length;
    }
    match = DIAGRAM_FIGURE_RE.exec(html);
  }

  if (lastIndex < html.length) {
    segments.push({ kind: "html", html: html.slice(lastIndex) });
  }

  return segments;
}

function hydrateXEmbeds(container: HTMLElement, theme: "light" | "dark"): boolean {
  const wrappers = container.querySelectorAll<HTMLElement>(".x-embed[data-x-embed-url]");
  if (wrappers.length === 0) {
    return false;
  }

  for (const wrapper of wrappers) {
    const url = wrapper.dataset.xEmbedUrl;
    if (!url) continue;
    const label = wrapper.dataset.xEmbedLabel || url;

    const blockquote = document.createElement("blockquote");
    blockquote.className = "twitter-tweet";
    blockquote.setAttribute("data-dnt", "true");
    blockquote.setAttribute("data-theme", theme);

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.rel = "noopener noreferrer";
    anchor.textContent = label;

    blockquote.appendChild(anchor);
    wrapper.replaceChildren(blockquote);
  }

  return true;
}

export function MarkdownProse({ html, className }: MarkdownProseProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => splitHtmlIntoSegments(html), [html]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const hasEmbeds =
      container.querySelector(".x-embed[data-x-embed-url], blockquote.twitter-tweet") !== null;
    if (!hasEmbeds) {
      return;
    }

    let cancelled = false;
    let lastTheme: "light" | "dark" | null = null;

    const renderEmbeds = (force = false) => {
      const theme = resolvePageTheme();
      if (!force && theme === lastTheme) return;
      lastTheme = theme;

      if (!hydrateXEmbeds(container, theme)) return;

      void loadTwitterWidgets().then((widgets) => {
        if (!cancelled && widgets) {
          void widgets.load(container);
        }
      });
    };

    renderEmbeds(true);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const onThemeChange = () => renderEmbeds(false);
    mediaQuery.addEventListener("change", onThemeChange);

    const classObserver = new MutationObserver(onThemeChange);
    classObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      cancelled = true;
      mediaQuery.removeEventListener("change", onThemeChange);
      classObserver.disconnect();
    };
  }, [html]);

  return (
    <div ref={containerRef} className={className ? `article-prose ${className}` : "article-prose"}>
      {segments.map((segment, index) => {
        if (segment.kind === "diagram") {
          const entry = getDiagram(segment.name);
          if (!entry) return null;
          const DiagramComponent = entry.Component;
          return <DiagramComponent key={`${segment.name}-${index}`} caption={segment.caption} />;
        }

        return (
          <div
            key={`html-${index}`}
            className="article-prose-chunk"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
            dangerouslySetInnerHTML={{ __html: segment.html }}
          />
        );
      })}
    </div>
  );
}
