# Blog Diagrams

Blog diagrams are small, semantic React + HTML figures built strictly from the site's design tokens in [design/tokens.css](../design/tokens.css). They work without client JavaScript (SSR, screen readers, RSS) and reveal progressively once scrolled into view when motion is allowed.

## Workflow: Sketch to Published Diagram

1. **Save the sketch** as `design/sketches/<post>-<name>.png` (for example, `design/sketches/design-must-become-code-spectrum.png`).
2. **Design in Trickroom**: add one board per progression stage plus a post-context board to `Blog · Diagrams` (`.trickroom/designs/4140325d-a5c7-4e5f-ad45-1359ae139ef9/`), reviewing both light and dark modes. Reuse only existing colour, type, and spacing tokens from `design/tokens.css`.
3. **Build and register the component** under `src/diagrams/`:
   - Wrap the figure in `DiagramFigure` (`src/diagrams/DiagramFigure.tsx`), using semantic markup (`<figure>`, `<ol>`, `<figcaption>`) and marking decorative tracks/dots `aria-hidden="true"`.
   - Drive stage visibility and colour through CSS `[data-stage="..."]` selectors so there is no layout shift between stages.
   - Export a `DiagramDefinition` with `name`, `stages`, `defaultCaption`, `rssSummary`, `Component`, and `renderHtml`, then register it in `src/diagrams/registry.ts`.
4. **Embed in Markdown**: paste `::diagram{name=<name>}` on its own line in the blog post.

## Embed Syntax

Place a directive on its own line in any blog Markdown file:

```markdown
::diagram{name=dom-spectrum}
```

Override the default caption when needed:

```markdown
::diagram{name=dom-spectrum caption="Custom caption for this post."}
```

Directives inside fenced code blocks are left untouched as literal code.

## Progression & Reduced Motion

- **SSR & no-JS**: The server always renders the complete diagram (`data-stage` equals the final stage) with full semantic HTML (`<figure>`, `<ol>`, `<li>`, `<figcaption>`), so the post reads cleanly without JavaScript or CSS.
- **Browser with motion allowed**:
  - If the figure is already visible in the viewport on initial load, it stays complete so nothing jumps.
  - If the figure starts below the fold, it resets to `data-stage="1"` while off-screen and advances one stage every `--diagram-step` (`1200ms`) with `--diagram-fade` (`600ms`) transitions once it scrolls into view. It plays once, with no playback controls.
- **`prefers-reduced-motion: reduce`**: Always stays on the completed stage with transitions disabled.

## RSS Fallback

Each registered diagram defines a compact `rssSummary` alongside its caption. When `/rss.xml` builds feed items (`src/lib/content/rss.ts`), any `::diagram{...}` directives in the post body have their summary and caption appended to the item's `<description>` so feed readers get the full takeaway without CSS or JavaScript.
