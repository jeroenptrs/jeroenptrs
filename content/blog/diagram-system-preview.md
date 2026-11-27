---
title: Design must become code
subtitle: Local preview fixture for the blog diagram system.
date: 2026-11-27
slug: diagram-system-preview
draft: true
---

Most design tools draw pictures of interfaces. Some of them now draw with the browser itself, and a few go further and build the app.

::diagram{name=dom-spectrum scroll=h2}

Read left to right, the spectrum is also a timeline: each step removes one layer of translation between the design and what ships.

## Pictures of interfaces

Sketch and Figma draw a picture of the interface. The picture is exact, but nothing in it is a button, a list or a layout rule; someone has to rebuild every part of it in code.

The same three properties decide how much work is left after the design is approved: the DOM, the app around it, and who keeps them in sync.

Every handoff adds a translation step. Fonts render differently in a canvas engine than they do in a browser, line breaks move when copy changes, and responsive states only exist for the breakpoints someone remembered to draw.

Even when a team maintains a meticulous component library on both sides, the design file and the codebase remain two separate descriptions of the same product. One of them is always slightly behind the other.

Over time, small visual fixes happen directly in code and never make it back to the canvas, while new explorations start from stale frames. The picture stays neat, but the real software drifts away from it.

## Drawing with the browser

Paper and Trickroom draw with the browser itself. The elements are real DOM and real CSS, so spacing and wrapping behave as they will in production, even if the app around them is still a mock.

The same three properties decide how much work is left after the design is approved: the DOM, the app around it, and who keeps them in sync.

Working directly with real tokens, real stylesheets and real web fonts eliminates the gap between what a designer reviews and what the browser paints. Optical sizing, fluid grids and dark mode can be checked on the actual medium from the first draft.

Because the layout is genuine HTML and CSS, the structure ports into components cleanly rather than being redrawn by eye from redlines and inspect panels.

What remains simulated at this stage is application state, routing and live data. The visual layer is real, while the app around it is still a staging ground where ideas can be compared side by side before wiring them into production.

## Building the app

Auto-UI closes the gap: the design is the running app. There is nothing left to translate, only decisions left to make about what the product should do.

The same three properties decide how much work is left after the design is approved: the DOM, the app around it, and who keeps them in sync.

When the interface is edited directly inside the real application, every change immediately inherits real state, real keyboard focus, real data loading and real edge cases. There is no separate prototype to throw away once the direction is chosen.

Design review becomes product review. Instead of checking static screens and hoping the motion, scrolling and fallbacks feel right later, you test the actual behaviour in the browser while it is still cheap to change.

And because the source of truth is the codebase itself, every refinement lands in version control, passes automated checks and ships without a second round of manual translation.

Once design and implementation share the same medium, the bottleneck stops being handoff fidelity and returns to judgement: deciding what belongs on the screen and what can be left out.
