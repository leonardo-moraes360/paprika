🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0011-layout-em-grid.md)

# ADR 0011: Grid layout on frames

- **Status:** Proposed (2026-11-30), waiting for the maintainer's choice
- **Date:** 2026-11-30
- **Code:** `packages/core` (`schema.ts`, `layout.ts`, `style.ts`, `exportTailwind.ts`, `svgExport.ts`, `ops.ts`), the Go port in `server/internal/core`, `server/contract/mcp.json`, `apps/web` (layout section of the inspector, spacing handles)
- **Backlog:** A "CSS Grid layout" (P2, raised on 2026-11-28 for the bento style of section Z)

## Context

A frame lays out its children with `layout {mode: none | row | column, gap, padding, align, justify, wrap}`. `nodeStyle` turns that into CSS flexbox for the DOM canvas and the HTML, React, Tailwind and framework exports. `layout.ts` (and `layout.go`) compute the same boxes for `get_bounds`, the SVG, PNG and PDF exports, and the WASM/GPU display list. Today a bento grid has to be built from nested rows and columns, and a cell that spans two rows or two columns can only be faked with fixed sizes. The section Z styles table lists bento as "no cells that span".

Scope measured on `main` cafc4e6:

- `layout.ts` is 618 lines and `layout.go` is 1,145. Both have one flex engine (main axis, cross axis, wrap, `layoutGrow`, `fill`, `hug`).
- `layout.mode` is read in `nodeStyle`, both layout engines, the Tailwind export, the layout lint rules, the inspector's layout section and the spacing handles on the canvas.
- Every renderer that is not the browser uses the boxes from the layout engine. So whatever grid we add must be computed in both cores exactly as the browser lays out the CSS. The e2e export tests already compare the HTML in Chromium with `get_bounds`.

## Options

| | A. `mode: "grid"` with tracks and placement (recommended) | B. Uniform grid only | C. A separate grid node type |
|---|---|---|---|
| Model | `layout.mode: "grid"` with `columns` and `rows` as track lists, `columnGap` / `rowGap` (falling back to `gap`). A child may take `gridColumn` / `gridRow` = `{start?, span?}`; children without it fill the free cells row by row | `layout.mode: "grid"` with `columns: <count>` and equal tracks. A child may take `span` on each axis | A new `grid` container type with its own cells |
| Bento (spans) | Yes | Yes, but every column has the same width | Yes |
| Track sizes | px, `fr`, `hug` (CSS `auto`); for example `[240, "1fr", "2fr"]` | Equal `1fr` only | Its own |
| CSS | `display: grid`, `grid-template-columns/rows`, `grid-column: <start> / span <n>` | `repeat(n, 1fr)` | A new mapping |
| What it touches | One new mode and two child fields. The flex engine stays as it is, and the grid gets a second engine in both cores | Smaller than A, but it would grow into A later and change the field shape | New node type: every `isContainer` call site, the renderers, sync and the MCP schemas (as with option B of ADR 0010) |

## Proposal (option A)

- **Frame fields** (only with `mode: "grid"`):
  - `columns` and `rows`: lists of 1 to 24 tracks. Each track is a px number or a `"$token"` length, `"<n>fr"`, or `"hug"`. When `rows` is left out, it repeats `"hug"` for as many rows as the children need (the CSS implicit grid with `grid-auto-rows: auto`).
  - `columnGap` and `rowGap` take a length or a token, as `gap` does. When one is left out, `gap` is used.
  - `padding` and `align` keep their meaning. `align` places a child inside its cell when the child is not `fill`. `justify` places the whole grid when the tracks do not fill the frame. `wrap` does not apply.
- **Child fields:** `gridColumn` and `gridRow` = `{start?: 1-based line, span?: n ≥ 1}`. A child without `start` is auto-placed in row-major order, skipping taken cells (CSS `grid-auto-flow: row`, not dense). `width`/`height` set to `"fill"` stretch the child over its cell, which is the default. A number keeps that size inside the cell. `layoutGrow` does not apply. `layoutPositioning: "absolute"` keeps the child out of the grid, as it does in flex.
- **Engine:** CSS Grid track sizing, limited to what the fields allow. First fixed tracks, then `hug` tracks sized by their content (a spanning item adds only what it is missing, spread evenly), then `fr` tracks share what is left. The algorithm is written once in `layout.ts`, ported to `layout.go`, and checked against Chromium. The checks are new golden layouts and an e2e test that compares `get_bounds` with the browser's boxes for a bento board.
- **Exports:**
  - HTML and React: `display: grid` and the template properties.
  - Tailwind: `grid grid-cols-[…]` and `col-span-…` / `col-start-…`, with arbitrary values for uneven tracks.
  - SVG, PNG and PDF use the computed boxes.
  - The WASM/GPU display list needs no change, because it receives boxes.
- **Agents:** `create_nodes` and `update_nodes` take the new fields. The MCP guide gets a bento recipe, and the section Z styles guide moves bento from "approximation" to a real recipe. A lint rule flags a child whose `start` + `span` reaches past the declared tracks.
- **Interface:** the inspector's layout section gains a "Grid" mode with the tracks and gaps, and a child selected in a grid shows its column/row and span. The spacing handles on the canvas show the column and row gaps. This is drawn first (AGENTS rule 6), with the brand guide components.

## Steps if accepted

1. Core TS and Go: schema, engine, CSS, Tailwind, golden layouts, parity e2e against Chromium.
2. MCP guide and styles guide (bento recipe), lint rule.
3. Interface: draw the board, then implement the inspector and the handles.

## Consequences

- No migration: a frame without `mode: "grid"` lays out as it does today.
- Team sync and the document contract see new fields, not a new kind of container.
- The second engine is real work in both cores. Parity with Chromium is guarded by tests from the first step, the same way the flex engine is guarded.
- Left out on purpose: named areas (`grid-template-areas`), `minmax()`, `dense` flow, and subgrid. Each can be added later without changing the fields above.
