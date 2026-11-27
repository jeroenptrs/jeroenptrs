# Blog Diagrams

Blog diagrams are small, semantic React + HTML figures built strictly from the site's design tokens in [design/tokens.css](../design/tokens.css). They work without client JavaScript (SSR, screen readers, RSS) and support either inline reveal or sticky heading-bound scrollytelling (`scroll=h2`).

## Workflow: Sketch to Published Diagram

1. **Save the sketch** as `design/sketches/<post>-<name>.png` (for example, `design/sketches/design-must-become-code-spectrum.png`).
2. **Design in Trickroom**: add boards for each progression state plus static no-JS and post-context boards to `Blog · Diagrams` (`.trickroom/designs/4140325d-a5c7-4e5f-ad45-1359ae139ef9/`), reviewing both light and dark modes. Reuse existing colour, type, spacing, and cell tokens from `design/tokens.css`.
3. **Build and register the component** under `src/diagrams/`:
   - Keep semantic text in the DOM across every stage (visually hiding upcoming labels with `opacity: 0` rather than removing them) and mark purely decorative tracks `aria-hidden="true"`.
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

Add `scroll=h2` to bind a multi-stage diagram to the next `N` `##` subheadings (where `N` is the diagram's stage count, `3` for `dom-spectrum`):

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
- **Fewer headings than stages**: each heading maps to its own stage in order, except the last heading, which advances to the final stage (for example, 2 headings bind to stages `1` and `3`; 1 heading binds to stage `3`). With zero `##` headings after the directive, it falls back to the standard inline diagram.
- **More headings than stages**: only the first `N` headings are bound; later `##` headings sit outside the sticky region and are unaffected.
- **Without `scroll=h2`**: renders inline (non-sticky), with its visible caption and off-screen reveal.
- **Optional `caption="..."`**: works in both modes. While the band is sticky (`data-scrolly="on"`), the `<figcaption>` stays in the HTML (`sr-only`) for screen readers; in the static/no-JS figure it is visible below the diagram.
- Directives inside fenced code blocks are always left untouched as literal code.

## `dom-spectrum` Scale & Sticky Behaviour

- **Measured positions** (from [design/tokens.css](../design/tokens.css)): Sketch (`0%`, lower), Figma (`13.6%`, upper), Paper (`51.5%`, lower), Trickroom (`69.2%`, upper), Auto-UI (`100%`, lower). Properties align at `0%` (left), `51.5%` (centred), and `100%` (right).
- **ActivityGrid cell track**: `41` `spectrum-cell` squares (`--spectrum-cells: 41`), with station markers at `round(position * 40)` (`0`, `5`, `21`, `28`, `40`). Lit non-marker cells strengthen left to right (`cell-3` for `0–13`, `cell-4` for `14–27`, `cell-5` for `28–40`); unlit cells use `cell-1`. Current section markers use `link-hover` teal, passed markers use `headline` (`teal-12`), and upcoming markers are hollow with a `rule` border.
- **Section progress**:
  - Section 1: cells `0–5` (Sketch, Figma) — `Fake DOM`, `Fake app`.
  - Section 2: cells `0–28` (Paper, Trickroom) — adds `Real DOM`, `Fake app`.
  - Section 3: all `41` cells (Auto-UI) — adds `Real DOM`, `Real app`.
  - Moving forward lights cells left to right (`--diagram-cell-stagger: 18ms` apart, `--life-fade: 240ms` colour fade); scrolling back reverses the wave and retargets cleanly if the section changes mid-animation. Labels fade over `--diagram-fade` (`600ms`).
- **Desktop vs phone vs short viewports**:
  - Desktop (`>= 640px`): column-width sticky band (`~150px` tall) with a bottom separator line (`border-rule`).
  - Phones (`< 640px`): edge-to-edge sticky band (`~118px` tall), fluid cells (`~6px`), and a single-line current-section property readout (`Fake DOM  Fake app`, `Real DOM  Fake app`, `Real DOM  Real app`) while keeping the full property list accessible to screen readers.
  - Short viewports (`< 560px` tall, such as landscape phones): sticky mode is disabled and the complete figure remains inline.
- **Reading line & anchors**: the active section is the last bound `##` whose top has crossed the band's bottom edge plus `30%` of the remaining viewport (stage `1` before the first heading). Bound `<h2>` elements receive `scroll-margin-top` equal to the measured band height plus `1rem`.

## Fallbacks & Reduced Motion

- **SSR & no-JS**: Nothing is sticky (`data-scrolly="on"` is only added by the client script). The server renders the complete figure (`data-stage="3"`) inline with its visible caption and the full three-position property row at every width.
- **`prefers-reduced-motion: reduce`**: In `scroll=h2` mode, the stage still follows scroll but snaps immediately with no colour fades or cell stagger. Inline diagrams stay complete with transitions disabled.
- **Off-screen & initial load**: Scroll and resize handlers are `requestAnimationFrame`-throttled and only recompute while the scrolly region is near the viewport (above the region: stage `1`; below: stage `3`). Initial load and back/forward navigation compute the initial state with transitions off for the first frame so nothing flickers or replays.
- **RSS**: Each registered diagram defines a compact `rssSummary` alongside its caption. `/rss.xml` ([src/lib/content/rss.ts](../src/lib/content/rss.ts)) appends both to `<description>` and ignores `scroll=h2`.
