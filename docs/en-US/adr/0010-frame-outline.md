🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0010-contorno-do-frame.md)

# ADR 0010: Any shape holds children through a frame outline

- Status: Accepted (maintainer's choice, 2026-11-29); steps 1, 2, and 3 implemented
- Date: 2026-11-29
- Code: `packages/core` (`schema.ts`, `style.ts`, `displayList.ts`, `shapeFrame.ts`, exports), Go port in `server/internal/core`, `server/contract/mcp.json`, `apps/web` (frame inspector)
- Backlog: PAP-A-069 (this ADR), PAP-A-067 (shape-to-frame conversion, #254), PAP-A-107 item 1 (frame outline)

## Context

Only `frame`, `group`, and `page` hold `children`. `isContainer` in `packages/core/src/schema.ts` defines that rule, and `server/internal/core` follows it. When you draw a `rect` or an `ellipse` and place text over it, the shape has to become a frame.

PAP-A-067 (#254) added shape-to-frame conversion, but only for `rect` and circular `ellipse`. Three cases were left out:

1. A non-circular ellipse. Because a frame's `radius` is in pixels, converting an oval would turn it into a stadium.
2. A rotated shape, a shape inside an auto-layout parent, or a shape inside an instance.
3. A `path`.

### Codebase scope

Measured on `main` at `3502274`:

- `isContainer` has 47 call sites in `packages/core/src` and 45 in `server/internal/core`.
- Other subsystems also assume only frames, groups, and pages hold children: the DOM canvas (`apps/web`), `displayList` and `wasmPaintable` (WASM/GPU), HTML/React/SVG exports, MCP node schemas, document fixtures and golden files, and team sync (Loro).
- Nesting depth has no shared limit. Token lookup in `style.ts` stops at 8 levels, and markup import stops at 200.

## Options

| | A. Frame with an outline (chosen) | B. Children on every shape | C. Only extend the conversion |
|---|---|---|---|
| Model | Only frames, groups, and pages keep `children`. A frame gets `contour`: `rect` (default), `ellipse`, or `path` with `d`. Fill, stroke, and clip follow that outline. | `rect`, `ellipse`, and `path` also get `children`. | Unchanged. |
| Non-circular ellipse | `contour: "ellipse"` | Works natively | Still refused |
| Path with children | `contour: "path"` | Works natively | Still refused |
| Rotated, in auto layout, in an instance | Converted, keeping rotation and place in the flow; in an instance, edit the component | Works natively | Converted |
| What it touches | One new frame field across `nodeStyle`, `displayList`, `wasmPaintable`, exports, schema, MCP docs, and golden files. The ~92 `isContainer` call sites stay unchanged. | All ~92 `isContainer` call sites, both renderers, exports, MCP schemas, sync, and fixtures | The conversion only |
| PAP-A-107 (1), frame outline | Solved by the same field | Still requires separate work | Unsolved |

## Decision

Option A.

### The `contour` field

Frames take an optional `frame.contour?: "rect" | "ellipse" | "path"`, with `rect` as the default. It is named `contour` because `shape` is already the diagram node type and `outline` is already the CSS-style outline available on every node. (Amended on 2026-11-29 after the first implementation hit that clash; the draft called it `outline`.)

With `"path"`, the frame also carries `contourPath {d, viewBox, fillRule}` (plus `strokeCap` and `strokeJoin`, added in step 2). The `viewBox` stretches across the frame box so the outline scales with the frame like a `path` node does (maintainer's choice on 2026-11-29, step 1c), while the stroke keeps its width in px.

### Painting, clipping, and layout

Each contour paints and clips differently:

- `rect` keeps using `radius`.
- `ellipse` uses `border-radius: 50%` in `nodeStyle` and an ellipse in `displayList`.
- `path` paints its fill and stroke as an SVG `background-image` stretched to 100% of the box and clips with a `mask-image` built from the same path. (Amended in step 1c: CSS `clip-path: path()` takes px values and does not scale.)

For SVG export, a `path` contour draws in a nested `<svg>` and clips with a `<clipPath>` scaled to the box. On a path contour, children paint over the stroke, shadows and conic gradients are refused, and token values are baked into the image. `wasmPaintable` returns `false` for path contours until the WASM renderer matches the DOM pixel for pixel, so the DOM paints them until then (AGENTS rule 3).

Auto layout and padding work as they do on a rectangular frame. The outline clips the content without changing how it flows.

### Shape-to-frame conversion (PAP-A-067)

- `rect`, `ellipse` of any proportions, and `path` convert to a frame with the matching `contour`.
- Conversion keeps rotation and the place in an auto-layout flow.
- A copy inside an instance is still refused, with a message that says to edit the component.
- `adopt` (moving siblings into the new frame) is still refused on a rotated shape or inside an auto-layout parent, because those siblings would move. Converting those shapes without `adopt` works.
- Undo is exact: the inverse `convert_to_shape` carries `props` with the path's original `viewBox` and stroke.

Path conversion keeps its original look (amended in step 2):

- `contourPath` takes the path's `d`, `fillRule`, `strokeCap`, and `strokeJoin` (`contourPath` gained `strokeCap` and `strokeJoin`, round by default as on a path), along with its `viewBox` (or the box when none is set).
- When the box proportions differ from the `viewBox`, the `viewBox` widens so the stretched contour draws the centered path in its original position.
- The stroke becomes `center` (`outside` on a filled path) and its width scales to px. A token stroke width that the `viewBox` would scale is refused.

### Nesting limit

Every container shares one maximum nesting depth of 64 levels. `applyOps` enforces this limit in both cores with an error that says what to do, and the MCP guide documents it.

### Agents

`create_nodes` accepts a `rect`, `ellipse`, or `path` with `children` and creates a frame with the matching outline directly. The result reports the change, so the agent needs no separate conversion step.

## Consequences

- The container invariant holds: only frames, groups, and pages hold children. The document contract and team sync only add one field on frames, and container types stay the same.
- HTML and React exports put `border-radius` or `clip-path` on the frame's element. SVG export uses a `<clipPath>`.
- Existing documents need no migration because a frame without `contour` is a rectangle, as before.
- Option B was rejected because it would change about 92 call sites across both cores and every renderer to reach the same result.
- Option C was rejected because it leaves non-circular ovals, paths, and PAP-A-107 unsolved.

## Plan

Each step lands in its own PR, with step 1 split into three PRs.

### Step 1: core

- 1a: `contour: "ellipse"` in TS, the Go port, and golden files, with `nodeStyle`, SVG export, `displayList`, and `wasmPaintable` (an oval frame and the content it clips stay on the DOM), tests, and DOM×WASM parity in the E2E suite.
- 1b: the 64-level depth limit.
- 1c: `contour: "path"` with `contourPath {d, viewBox}` stretched over the box (chosen on 2026-11-29).

### Step 2: conversion and agents

- Shape-to-frame conversion and the `create_nodes` shortcut.
- MCP contract updates, scenarios in `packages/e2e/test/api.test.ts`, MCP tool tables, and docs in EN and pt-BR.

### Step 3: interface

Designed first in Paprika: an outline picker in the frame inspector, with performance measured before and after.

Amended in step 3 (design approved on 2026-11-29, workspace "App · nova interface", page "PAP-A-069 · Contorno do frame"):

- Rectangle, Ellipse, and Path are in "Fill and border".
- Ellipse hides the radius control.
- Path shows the outline, includes a "replace with selected path" pick on the canvas, and refuses the conic kind.
- The layers menu has "Convert to frame".
- To keep switching contours lossless, `contourPath` can stay stored while `contour` is `rect` or `ellipse` (only `contour: "path"` reads it). The earlier "contourPath but its contour is not path" error was removed from both cores.
