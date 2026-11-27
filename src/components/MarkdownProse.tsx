import { useEffect, useRef } from "react";
import { loadTwitterWidgets, resolvePageTheme } from "../lib/embeds/twitterWidgets";

interface MarkdownProseProps {
  html: string;
  className?: string;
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
    <div
      ref={containerRef}
      className={className ? `article-prose ${className}` : "article-prose"}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted local markdown from repo
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
