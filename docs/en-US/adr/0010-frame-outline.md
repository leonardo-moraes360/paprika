🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0010-contorno-do-frame.md)

# ADR 0010: Any shape holds children through a frame outline

- **Status:** Accepted (maintainer's choice, 2026-11-29); steps 1, 2 and 3 implemented
- **Date:** 2026-11-29
- **Code:** `packages/core` (`schema.ts`, `style.ts`, `displayList.ts`, `shapeFrame.ts`, exports), its Go port in `server/internal/core`, `server/contract/mcp.json`, `apps/web` (frame inspector)
- **Backlog:** PAP-A-069 (this ADR), PAP-A-067 (shape-to-frame conversion, #254), PAP-A-107 item 1 (frame outline)

## Context

Only `frame`, `group` and `page` hold `children`: `isContainer` in `packages/core/src/schema.ts` says so, and `server/internal/core` follows the same rule. If you draw a `rect` or an `ellipse` and put text over it, the shape has to become a frame. PAP-A-067 (#254) added that conversion, but only for a `rect` and a circular `ellipse`. These cases are left out:

1. A non-circular ellipse. A frame's `radius` is in pixels, so an oval would turn into a stadium.
2. A rotated shape, a shape inside an auto-layout parent, and a shape inside an instance.
3. A `path`.

Scope measured on `main` 3502274:

- `isContainer` is called in 47 places in `packages/core/src` and in 45 places in `server/internal/core`.
- Other code also assumes that only frames, groups and pages have children: the DOM canvas (`apps/web`), `displayList` and `wasmPaintable` (WASM/GPU), the HTML/React/SVG exports, the MCP node schemas, the document fixtures and golden files, and team sync (Loro).
- There is no common limit on nesting depth. Token lookup in `style.ts` stops at 8 levels, and markup import stops at 200.

## Options

| | A. Frame with an outline (chosen) | B. Children on every shape | C. Only extend the conversion |
|---|---|---|---|
| Model | Only frames, groups and pages keep `children`. A frame gets `contour`: `rect` (the default), `ellipse` or `path` with `d`. Fill, stroke and clip follow that outline. | `rect`, `ellipse` and `path` also get `children`. | Unchanged. |
| Non-circular ellipse | `contour: "ellipse"` | Works natively | Still refused |
| Path with children | `contour: "path"` | Works natively | Still refused |
| Rotated, in auto layout, in an instance | Converted, keeping rotation and the place in the flow; in an instance, edit the component | Works natively | Converted |
| What it touches | One new frame field: `nodeStyle`, `displayList` and `wasmPaintable`, exports, schema, MCP docs, golden. The ~92 `isContainer` call sites stay as they are | All ~92 `isContainer` call sites, both renderers, exports, MCP schemas, sync and fixtures | The conversion only |
| PAP-A-107 (1), the frame outline | Solved by the same field | Still needs its own work | Not solved |

## Decision

Option A.

- **The field:** `frame.contour?: "rect" | "ellipse" | "path"`, with `rect` as the default. It is called `contour` because `shape` is already the diagram node type and `outline` is already the CSS-style outline every node can carry (amended on 2026-11-29, when the first implementation found that clash; the draft said `outline`). With `"path"`, the frame also carries `contourPath {d, viewBox, fillRule}`. The `viewBox` is stretched over the frame box, so the outline scales with the frame like a `path` node does (maintainer's choice on 2026-11-29, step 1c), while the stroke keeps its width in px.
- **How each outline is painted and clipped:**
  - `rect` keeps using `radius`.
  - `ellipse` uses `border-radius: 50%` in `nodeStyle`, and an ellipse in `displayList`.
  - `path` paints its fill and stroke as an SVG `background-image` stretched to 100% of the box, and clips with a `mask-image` made from the same path (amended in step 1c: CSS `clip-path: path()` takes px and does not scale). SVG export draws the path in a nested `<svg>` and clips with a `<clipPath>` that scales the path to the box. Children paint over the stroke, a shadow and a conic gradient are refused on a path contour, and token values are baked into the image. `wasmPaintable` returns false for it until the WASM renderer matches the DOM pixel for pixel, so until then the DOM paints it (AGENTS rule 3).
- **Layout:** auto layout and padding work as they do on a rectangular frame. The outline clips the content but does not change how it flows.
- **Conversion (PAP-A-067):**
  - `rect`, `ellipse` of any proportions, and `path` become a frame with the matching `contour`.
  - Rotation and the place in an auto-layout flow are kept.
  - A copy inside an instance is still refused, with a message that says to edit the component.
  - A path keeps its look (amended in step 2): the frame's `contourPath` takes the path's `d`, `fillRule`, `strokeCap` and `strokeJoin` (so `contourPath` gained the last two, round by default as on a path), and its `viewBox`, or the box when there is none. When the box proportions differ from the `viewBox`, the `viewBox` is widened so the stretched contour draws the centered path where it was. The stroke becomes `center` (`outside` on a filled path) and its width is scaled to px; a token width that the `viewBox` would scale is refused.
  - Undo is exact: the inverse `convert_to_shape` carries `props` with the path's original `viewBox` and stroke.
  - `adopt` (moving siblings in) is still refused on a rotated shape and in an auto-layout parent, because those siblings would move. Converting such a shape without `adopt` works.
- **Nesting limit:** one maximum depth for every container, 64 levels. `applyOps` enforces it in both cores with an error that says what to do, and the MCP guide documents it.
- **Agents:** `create_nodes` accepts a `rect`, `ellipse` or `path` with `children` and creates a frame with the matching outline. The result reports the change, so the agent needs no separate conversion step.

## Consequences

- **The model:** the invariant holds: only frames, groups and pages hold children. The document contract and team sync see one new field, not a new kind of container.
- **Exports:** HTML and React put `border-radius` or `clip-path` on the frame's element. SVG uses a `<clipPath>`.
- **Old documents:** they need no migration, because a frame without `contour` is a rectangle, as today.
- **Why not B:** it would change about 92 call sites in both cores and every renderer to reach the same result.
- **Why not C:** it leaves the oval, the path and PAP-A-107 unsolved.

## Plan

One PR per step:

1. **Core**, split in three PRs: (a) `contour: "ellipse"` in TS, the Go port and golden, with `nodeStyle`, SVG export, `displayList` and `wasmPaintable` (an oval frame and the content it clips stay on the DOM), tests and DOM×WASM parity in the E2E suite; (b) the depth limit; (c) `contour: "path"` with `contourPath {d, viewBox}` stretched over the box (answer chosen on 2026-11-29).
2. **Conversion and agents:** the conversion and the `create_nodes` shortcut, the MCP contract, the scenarios in `packages/e2e/test/api.test.ts`, the MCP tables, and docs in EN and pt-BR.
3. **Interface:** designed first in Paprika. An outline picker in the frame inspector, with performance measured before and after. Amended in step 3 (design approved on 2026-11-29, workspace "App · nova interface", page "PAP-A-069 · Contorno do frame"): Rectangle, Ellipse and Path in "Fill and border"; Ellipse hides the radius; Path shows the outline, a "replace with selected path" pick on the canvas and refuses the conic kind; "Convert to frame" in the layers menu. So that switching contours is lossless, `contourPath` may stay stored while `contour` is `rect` or `ellipse` (only `contour: "path"` reads it); the earlier "contourPath but its contour is not path" error is gone in both cores.
