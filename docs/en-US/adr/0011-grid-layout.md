🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0011-layout-em-grid.md)

# ADR 0011: Grid layout on frames

- Status: Accepted (maintainer's choice, 2026-11-30: option A)
- Date: 2026-11-30
- Code: `packages/core` (`schema.ts`, `layout.ts`, `style.ts`, `exportTailwind.ts`, `svgExport.ts`, `ops.ts`), the Go port in `server/internal/core`, `server/contract/mcp.json`, `apps/web` (layout section of the inspector, spacing handles)
- Backlog: A "CSS Grid layout" (P2, raised on 2026-11-28 for the bento style of section Z)

## Context

Frames arrange their children with `layout {mode: none | row | column, gap, padding, align, justify, wrap}`. `nodeStyle` maps this to CSS flexbox for the DOM canvas and for HTML, React, Tailwind, and framework exports. `layout.ts` and `layout.go` compute the same bounding boxes for `get_bounds`, the SVG, PNG, and PDF exports, and the WASM/GPU display list.

With flexbox alone, a bento grid requires nested rows and columns. A cell spanning two rows or two columns has to be faked with fixed dimensions, which is why the section Z styles table lists bento as "no cells that span".

### Scope on `main` cafc4e6

- `layout.ts` has 618 lines and `layout.go` has 1,145. Both run a single flex engine (main axis, cross axis, wrap, `layoutGrow`, `fill`, `hug`).
- `layout.mode` is read by `nodeStyle`, both layout engines, the Tailwind export, the layout lint rules, the inspector's layout section, and the canvas spacing handles.
- Every non-browser renderer uses boxes from the layout engine, so both cores must compute grid geometry identically to CSS in the browser. The e2e export tests already compare Chromium's HTML boxes against `get_bounds`.

## Options

| | A. `mode: "grid"` with tracks and placement (recommended) | B. Uniform grid only | C. A separate grid node type |
|---|---|---|---|
| Model | `layout.mode: "grid"` with `columns` and `rows` as track lists, plus `columnGap` and `rowGap` (falling back to `gap`). Children can set `gridColumn` and `gridRow` = `{start?, span?}`; others fill free cells row by row | `layout.mode: "grid"` with `columns: <count>` and equal tracks. Children can set `span` on each axis | A new `grid` container type with its own cells |
| Bento (spans) | Yes | Yes, but every column has the same width | Yes |
| Track sizes | px, `fr`, `hug` (CSS `auto`), such as `[240, "1fr", "2fr"]` | Equal `1fr` only | Its own |
| CSS | `display: grid`, `grid-template-columns/rows`, `grid-column: <start> / span <n>` | `repeat(n, 1fr)` | A new mapping |
| What it touches | One new mode and two child fields. The flex engine stays as it is, and both cores gain a second engine for grid | Smaller than A, but it would grow into A later and change the field shape | New node type: every `isContainer` call site, the renderers, sync, and the MCP schemas (as with option B of ADR 0010) |

## Decision (option A)

### Frame fields

These fields apply only when `layout.mode` is `"grid"`:

- `columns` and `rows`: lists of 1 to 24 tracks. Each track is a px number, a `"$token"` length, `"<n>fr"`, or `"hug"`. When `rows` is omitted, it repeats `"hug"` for as many rows as the children need (the CSS implicit grid with `grid-auto-rows: auto`).
- `columnGap` and `rowGap`: accept a length or a token, just like `gap`. When either is omitted, `gap` is used.
- `padding` and `align` keep their current meaning; `align` places a child inside its cell when the child is not `fill`.
- `justify` places the whole grid when the tracks do not fill the frame.
- `wrap` does not apply.

### Child fields

A child can set `gridColumn` and `gridRow` to `{start?: 1-based line, span?: n ≥ 1}`. When `start` is omitted, the child is auto-placed in row-major order, skipping occupied cells (CSS `grid-auto-flow: row`, without `dense`).

- `width` and `height` default to `"fill"`, stretching the child across its cell. A numeric value keeps that size inside the cell.
- `layoutGrow` does not apply.
- `layoutPositioning: "absolute"` keeps the child out of the grid, just as in flex.

### Layout engine

The grid engine follows CSS Grid track sizing, scoped to what these fields allow:

1. Resolve fixed tracks first.
2. Size `hug` tracks from their content; a spanning item adds only the space it is missing, split evenly across its tracks.
3. Distribute the remaining space across `fr` tracks.

We write the algorithm once in `layout.ts`, port it to `layout.go`, and verify it against Chromium. Verification uses new golden layouts and an e2e test comparing `get_bounds` with browser boxes on a bento board.

### Exports

- HTML and React emit `display: grid` and the template properties.
- Tailwind emits `grid grid-cols-[…]` and `col-span-…` / `col-start-…`, using arbitrary values for uneven tracks.
- SVG, PNG, and PDF read the computed boxes directly.
- The WASM/GPU display list needs no changes because it consumes boxes.

### Agents and linting

`create_nodes` and `update_nodes` accept the new grid fields. The MCP guide gains a bento recipe, and the section Z styles guide moves bento from "approximation" to a real recipe. A new lint rule flags any child whose `start` + `span` extends past the declared tracks.

### Interface

The inspector's layout section adds a "Grid" mode showing tracks and gaps, and selecting a child inside a grid displays its column, row, and span. Canvas spacing handles show both column and row gaps. Following AGENTS rule 6, we draw this UI first using the brand guide components.

## Steps if accepted

1. Core TS and Go: schema, engine, CSS, Tailwind, golden layouts, and parity e2e against Chromium.
2. MCP guide and styles guide (bento recipe), and the lint rule.
3. Interface: draw the board, then implement the inspector and the spacing handles.

## Consequences

- No migration is needed: frames without `mode: "grid"` lay out the same way as before.
- Team sync and the document contract see new fields on existing frames, avoiding a new container type.
- Building a second layout engine is real work in both cores. Tests guard parity with Chromium from the first step, just as they do for the flex engine.
- Left out on purpose: named areas (`grid-template-areas`), `minmax()`, `dense` flow, and subgrid. Each can be added later without changing the fields above.
