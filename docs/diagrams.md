# Blog Diagrams

Blog diagrams are small, semantic React + HTML figures built strictly from the site's design tokens in [design/tokens.css](../design/tokens.css). They work without client JavaScript (SSR, screen readers, RSS) and support either inline figures or sticky heading-bound scrollytelling (`scroll=h2`).

## Workflow: Sketch to Published Diagram

1. **Save the sketch** as `design/sketches/<post>-<name>.png` (for example, `design/sketches/design-must-become-code-spectrum.png`).
2. **Design in Trickroom**: add checkpoint and fallback boards to `Blog · Diagrams` (`.trickroom/designs/4140325d-a5c7-4e5f-ad45-1359ae139ef9/`), reviewing both light and dark modes. Reuse existing colour, type, spacing, and cell tokens from `design/tokens.css`.
3. **Build and register the component** under `src/diagrams/`:
   - Keep semantic descriptions and captions accessible in the DOM, and mark decorative tracks and handles `aria-hidden="true"`.
   - Export a `DiagramDefinition` with `name`, `stages`, `defaultCaption`, `rssSummary`, `Component`, and `renderHtml`, then register it in `src/diagrams/registry.ts`.
4. **Embed in Markdown**: paste `::diagram{name=<name>}` (inline) or `::diagram{name=<name> scroll=h2}` (sticky, heading-bound) on its own line in the blog post.

## Authoring API

### Inline diagram (non-sticky)

Place a directive on its own line in any blog Markdown file:

```markdown
::diagram{name=dom-spectrum}
```

Override the default caption when needed:

```markdown
::diagram{name=dom-spectrum caption="Custom caption for this post."}
```

### Sticky heading-bound diagram (`scroll=h2`)

Add `scroll=h2` to bind a diagram to the next `N` `##` subheadings (`N = 3` for `dom-spectrum`):

```markdown
::diagram{name=dom-spectrum scroll=h2}

## First section heading

...

## Second section heading

...

## Third section heading

...
```

### Binding rules

- `scroll=h2` binds the diagram to the next `N` `##` headings after the directive (`N = 3` for `dom-spectrum`).
- The Markdown renderer wraps the directive and those bound sections in `<div data-diagram-scrolly="<name>" data-diagram-stages="<N>">` and marks each bound heading with `data-diagram-step="1..N"`. Authors never write these attributes by hand.
- The sticky region ends at the end of the `N`th bound section — just before a fourth `##` heading (or at the end of the post).
- **Fewer headings than stages**: each heading maps to its own section in order, with the last heading spanning to the final checkpoint. With zero `##` headings after the directive, it renders as a standard inline diagram.
- **More headings than stages**: only the first `N` headings are bound; later `##` headings sit outside the sticky region and are unaffected.
- **Without `scroll=h2`**: renders inline (non-sticky), complete (`--p` defaults to `1`), with its visible caption.
- **Optional `caption="..."`**: works in both modes. While the band is sticky (`data-scrolly="on"`), the `<figcaption>` stays in the HTML (`sr-only`) for screen readers; in the static/no-JS figure it is visible below the diagram.
- Directives inside fenced code blocks are always left untouched as literal code.

## `dom-spectrum` Scroll-Coupled Scale (`--p`)

The entire `dom-spectrum` figure is driven by a single CSS custom property, `--p` (`0` to `1`). JavaScript computes `--p` once per animation frame and writes `figure.style.setProperty("--p", p)`; CSS derives the cell fill, handle position, travelling property labels, and odometer crossfades directly from `--p` with no timed animations, no stagger, and no tweening. Motion is strictly linear with scroll and reverses identically when scrolling back up.

### Checkpoints & measured label positions

Tool names remain at the sketch's measured percentages in [design/tokens.css](../design/tokens.css), while checkpoint markers sit on cell indices (`p = cell / 40`):

| Tool      | Label position (row)  | Marker cell | Checkpoint `--p` | Section time `t`                          |
| --------- | --------------------- | ----------: | ---------------: | ----------------------------------------- |
| Sketch    | `0%` (lower, left)    |         `0` |              `0` | `0` (start of section 1)                  |
| Figma     | `13.6%` (upper)       |         `5` |          `0.125` | `0.5` (middle of section 1)               |
| Paper     | `51.5%` (lower)       |        `21` |          `0.525` | `1.25` (25% into section 2)               |
| Trickroom | `69.2%` (upper)       |        `28` |            `0.7` | `1.75` (75% into section 2)               |
| Auto-UI   | `100%` (lower, right) |        `40` |              `1` | `2.5` to `3` (middle to end of section 3) |

### Scroll-to-checkpoint mapping

- **Reading line**: `bandBottom + 0.3 * (viewportHeight - bandBottom)`.
- **Section time `t` (`0` to `3`)**: `f_k` is the fraction of section `k` that has passed the reading line (from `h2 k` crossing the reading line until `h2 k+1` crosses it, or until the bottom of the sticky region reaches the reading line for section 3), with `t = (k - 1) + f_k`. Before the first heading, `t = 0`; after the region, `t = 3`.
- **Piecewise linear**: `--p` interpolates linearly between consecutive `(t, p)` anchors in the table above and holds at both ends (`p = 0` at `t = 0`, `p = 1` from `t = 2.5` through `3`).
- **Listener lifecycle**: an `IntersectionObserver` on the scrolly region attaches and detaches a passive `scroll` listener, scheduling at most one `requestAnimationFrame` at a time. Each frame reads the three `h2` rects and the region rect once, computes `t` and `p`, and writes `--p`. Resize, `load`, and `pageshow` (bfcache) recompute immediately.

### Track, handle, and travelling property labels

- **Track (`spectrum-track`, `spectrum-cell-p`)**: 41 ActivityGrid rounded-square cells (`--spectrum-cells: 41`). Each cell `i` computes `--lit: clamp(0, p * 40 - i + 1, 1)` and mixes its band colour (`cell-3` for `0–13`, `cell-4` for `14–27`, `cell-5` for `28–40`) with `cell-1` so the leading cell fills continuously.
- **Checkpoints (`spectrum-checkpoint`)**: hollow (`page` fill with `rule` inset border) until the handle passes them, then `headline` (`teal-12`).
- **Handle (`spectrum-handle`)**: squared `14px` handle (`10px` on phones) in `link-hover` teal with a `2px` `page`-coloured ring, centred on cell `p * 40` on top of the track (`aria-hidden="true"`).
- **Travelling labels (`spectrum-follow`)**: two lines (`DOM` and `app`) travel underneath the track at `left: calc(var(--p, 1) * 100%)` and `translate: calc(var(--p, 1) * -100%) 0` — left-aligned under Sketch at `p = 0`, right-aligned under Auto-UI at `p = 1`, centred on the handle in between, never clipping off the edges at desktop or phone widths.
- **Odometer crossfade**: each line clips to its own grid cell; the outgoing label rolls up and fades out while the incoming label rises in over `--spectrum-crossfade` (`0.04` of the track):
  - `Fake DOM` → `Real DOM`: `p = 0.485` to `0.525` (fully `Real DOM` at Paper).
  - `Fake app` → `Real app`: `p = 0.96` to `1.0` (fully `Real app` at Auto-UI).
- **Sticky band & anchors**: column-width sticky band on desktop (`md` and up), edge-to-edge on phones (`< md`), with bound `<h2>` elements receiving `scroll-margin-top` equal to the measured band height plus `1rem`. Below `560px` viewport height, sticky mode is disabled and the complete figure stays inline.

## Fallbacks & Reduced Motion

- **SSR & no-JS**: `--p` is never written, so CSS defaults to `--p: 1` (handle at Auto-UI, full track fill, `Real DOM` and `Real app`, all tool names, visible caption). Nothing is sticky (`data-scrolly="on"` is only added by the client script).
- **`prefers-reduced-motion: reduce`**: JS snaps `--p` to the last checkpoint reached (`0`, `0.125`, `0.525`, `0.7`, or `1`), and CSS sets `--spectrum-crossfade: 0.0001` so the odometer roll becomes an instant switch with no tweening.
- **RSS**: Each registered diagram defines a compact `rssSummary` alongside its caption. `/rss.xml` ([src/lib/content/rss.ts](../src/lib/content/rss.ts)) appends both to `<description>` and ignores `scroll=h2`.
