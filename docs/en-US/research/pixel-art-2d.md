🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/pixel-art-2d.md)

# Spike: 2D pixel art and sprite animation in Paprika

On 2026-11-28, the maintainer asked to move their 2D game art workflow into Paprika instead of using a separate pixel art editor. Nothing in this document is implemented yet. The baseline is `main` (`e4a1f5b`), and the tracked backlog items live in [section AB](../backlog.md#ab-pixel-art-and-sprite-animation-2026-11-28), outside the v0.1.0 gate.

Dedicated sprite editors, starting with [Aseprite](aseprite-reference.md) (the maintainer's workflow reference since 2026-12-02), guide the capabilities described here. Paprika keeps its own naming, look, keyboard map, document format, and tool names. The only external format it adopts is `.ase`/`.aseprite` import, read from the public specification so artists can bring in existing work, just as `import_svg` reads SVG.

## Summary

- Paprika has no editable pixel format today. Every node is vector except `image`, which stores an encoded file (`src`), scales with smoothing on the canvas, and has no palette, frames, or per-pixel editing.
- The proposed design adds a `sprite` node (pixel grid, palette, frames, and tags), child `sprite_layer` nodes holding one cel per frame, and a `paint` op carrying pixel deltas and their inverse. Opening a sprite enters a pixel edit mode while the rest of the document stays a regular Paprika page.
- The MCP API lets agents draw using text rows and a character legend (`"..##.."` + `{"#": 3}`), inspect those same rows without vision, and export sprite sheets with frame and tag JSON. That agent workflow gives Paprika a capability desktop sprite editors do not have.
- The MVP covers the sprite model and `paint` op in both cores, DOM rendering, pencil, eraser, bucket, eyedropper, line, rectangle, palette, layers, frames with onion skin and playback, tags, sprite sheet and JSON export, `.ase` import, and the matching MCP tools. At the current cadence, the rough estimate is 12 to 16 PRs over 3 to 4 weeks (estimated, not measured).
- Before the MVP, adding crisp (`pixelated`) rendering for `image` nodes (PAP-A-109) stops sprites imported today from blurring when zoomed.

## 1. What a pixel art workflow needs

Dedicated sprite editors share a standard set of capabilities for 2D game art.

| Area | What the artist does | Why it matters for a game |
|---|---|---|
| Canvas | A small fixed grid (16×16 to 512×512), zoomed 400% to 3200%, pixel grid overlay, optional tile grid | Every pixel is placed on purpose, with no antialiasing |
| Tools | Pencil (1 px, square brush), eraser, flood fill (contiguous or global), eyedropper, line, rectangle, ellipse, rectangular/lasso selection with move, flip, rotate 90°, shift with wrap | Fast, exact edits without smoothing or subpixel positions |
| Color | Indexed palette (typically 8 to 64 colors), index 0 or alpha as transparent, palette swap/recolor, color ramps | Consistent look across sprites; recolors produce variants for enemies or teams |
| Layers | Stacked layers with visibility, lock, opacity; groups; occasional blend modes | Separate outline, base, shading, effects, and reference |
| Animation | Frames with individual durations (ms), onion skin (previous/next frames tinted and faded), playback with loop, linked cels (same pixels reused across frames) | Walk, idle, and attack cycles of 4 to 12 frames |
| Tags | Named frame ranges (`idle 0–3`, `run 4–9`) with direction (forward, reverse, ping-pong) and repeat | The game engine plays animations by tag name |
| Export | Sprite sheet PNG (rows, columns, or packed, with padding and scale) + JSON with frame rects, durations, and tags; animated GIF/WebP for previews; per-frame PNGs | The engine loads the sheet and the JSON |
| Import | The editor's own layered file, a PNG sheet sliced by a grid, single PNGs | Bring existing work in without redrawing |
| Later | Tilesets and tilemaps, slices with pivots and hitboxes, symmetry, dithering brushes, shading ink | Level art and gameplay metadata |

## 2. What Paprika has today

Checked on `main` (`e4a1f5b`).

| Piece | Today | Fit for pixel art |
|---|---|---|
| Node model (`packages/core/src/schema.ts`) | `frame`, `rect`, `ellipse`, `text`, `image`, `path`, `group`, `page`, `shape`, `connector`; unknown fields rejected | No node holds a pixel buffer. A grid of 1×1 `rect` nodes works for an 8×8 icon, but 64×64×12 frames would require 49k nodes |
| `image` node | `src` (http, `data:image/`, `$asset`, up to 5 MB), `fit`, `alt`; `import_image` keeps original bytes, and animated GIF/WebP stay animated | Read-only bitmap with no palette, frames, layers, or pixel edits; drawn with smoothing, so a 32×32 sprite blurs when zoomed |
| Ops (`packages/core/src/ops.ts`) | `create`, `update`, `delete`, `move`, … Every mutation goes through `applyOps`; history stores ops and their inverse; the Go port in `server/internal/core` is held to it by goldens | Putting a full bitmap in an `update` op stores the whole blob twice (new and inverse) in history and on the wire for every stroke, so painting needs a delta op |
| Storage (`server/internal/server/store.go`) | SQLite, one row per node (`data` JSON), `assets` table with data URIs, `history` with ops/inverse | Works for cels inside a layer row if they stay compact; history needs deltas |
| Renderers | DOM is the reference; WASM/vello paints only `frame`/`rect`/`ellipse`/`path` (`wasmPaintable`), everything else stays on the DOM; screenshot/export runs through Chromium | A sprite can stay on the DOM (like `image`) in the MVP; nearest-neighbor sampling in vello still needs confirmation in the ADR |
| Canvas UI (`apps/web`) | Select, frame, shapes, pen, text, connectors, eyedropper, layers tree, inspector, history panel, pins | No raster tools, no timeline, no palette panel |
| MCP (`server/contract/mcp.json`, 71 tools) | Vector API, `import_image`, `analyze_image`, `trace_image`, `export_image` (PNG/JPEG/WebP/AVIF/PDF/SVG), `render_screenshot` | Nothing addresses a pixel; an agent can only place or trace a bitmap |
| Export | Images through Chromium (4096 px cap) or pure Go; code export (React, HTML, …) | No sprite sheet, no frame JSON, no animated output |
| Team sync | Loro CRDT over Iroh, ops signed per member | A whole-bitmap property would fall back to last-writer-wins on concurrent strokes |
| Tokens | Typed color tokens and modes | Good base for palettes: a palette entry can point at a color token |

## 3. Proposed architecture

### 3.1 Options considered

| Option | Shape | Verdict |
|---|---|---|
| A. Grid of `rect` nodes | One node per pixel | Rejected: node count explodes and every tool and renderer pays for it |
| B. Extend `image` with editable pixels | `image` gains `pixels`, `palette`, `frames` | Rejected: mixes an imported file (`src`, `fit`, `alt`) with an editable document; frames and layers do not belong on a leaf node |
| C. One `sprite` node with everything inside | Layers, frames, and cels as a nested blob in one node | Rejected: the layers tree, visibility, lock, and selection could not reuse existing node machinery, and every edit rewrites the whole sprite row |
| D. `sprite` node + `sprite_layer` children + `paint` op | Sprite holds grid, palette, frames, and tags; each layer is a child node holding its cels | Recommended: layers reuse the tree, `hidden`, `locked`, `opacity`, rename, and reorder; a stroke touches one layer row; the delta op keeps history and wire payloads small |
| E. Cels as their own nodes (one per layer × frame) | `sprite_cel` nodes | Kept as fallback if layer rows grow too large; adds more nodes, and inserting a frame moves many of them |

### 3.2 Model (option D)

Field names below are tentative and will be finalized in the ADR.

```text
sprite                         (scene node, lives on a page or inside a frame like an image)
  x, y, width, height          on-page box; width/height = gridWidth*scale, gridHeight*scale
  gridWidth, gridHeight        pixels, 1..1024
  colorMode                    "indexed" | "rgba"
  palette                      [{ color: "#rrggbbaa" | "$token.name", name? }], up to 256; index 0 may be transparent
  transparentIndex             number | null (indexed mode)
  frames                       [{ duration: ms }], 1..512
  tags                         [{ name, from, to, direction: "forward"|"reverse"|"pingpong", repeat?: n }]
  background                   optional checker/solid shown only while editing
  children                     sprite_layer ids, bottom to top

sprite_layer                   (child of a sprite only)
  name, hidden, locked, opacity
  cels                         { "<frameIndex>": { x, y, w, h, data } | { link: <frameIndex> } }
```

#### Cel encoding, sparsity, and links

Each cel's `data` holds its pixels in row-major order, one byte per pixel in `indexed` mode or four bytes in `rgba` mode, run-length encoded and then base64-encoded. Using RLE instead of PNG or zlib lets both cores (TS and Go) encode and decode deterministically in a few dozen lines with no external codec, keeping golden fixtures byte-stable. Pixel art compresses well under RLE because images contain long runs of transparent pixels and flat color.

Cels are sparse: each cel stores only its occupied bounding box (`x`, `y`, `w`, `h`), so empty frames cost nothing and small effect layers stay compact. A cel can also link to another frame (`{ link: 2 }`) to reuse its pixels. Painting onto a linked cel prompts to unlink in the UI or accepts an unlink flag in MCP.

#### Palettes and color tokens

A palette entry can reference a color token (`$token.name`). A game's palette can then live in the design system, and switching modes swaps palettes (such as a night palette or team color) without modifying pixel data.

#### Boundary with `nodeStyle`

Pixel content is separate from box styling. One core function, `spriteRaster(doc, spriteId, frame)`, composes visible layers into an RGBA buffer and is the single source for the canvas, screenshots, image export, and sprite sheet export, playing the same role `nodeStyle` plays for boxes. The sprite's outer box (position, rotation, opacity, and clipping by a parent frame) still goes through `nodeStyle`.

### 3.3 The `paint` op

```text
{ op: "paint", id: <sprite_layer id>, frame: n,
  runs: [{ x, y, values: [i0, i1, …] }]          // horizontal runs of palette indices (or 0xRRGGBBAA in rgba)
  | rect: { x, y, w, h, data }                    // a whole region, RLE+base64, for big fills and imports
}
```

- `applyOps` writes the pixels into the cel (expanding its bounding box when needed) and returns another `paint` op as the inverse containing the previous values of those exact pixels. History size grows with each stroke instead of with the full image.
- Structural edits stay on standard ops where possible: updating frame durations or tags uses `update` on the sprite, and layers use `create`, `delete`, and `move` on `sprite_layer` nodes. Inserting, deleting, moving, or duplicating frames re-keys cels, so a small dedicated `sprite_frames` op handles those edits to produce an exact inverse.
- Both ops are ported to `server/internal/core` with golden fixtures, following AGENTS rule 4 and the core parity invariant.
- In team mode, a cel is last-writer-wins at the layer row in the MVP, matching other node properties. Per-tile merging (such as 16×16 tiles as CRDT keys) is post-MVP and requires an update to the sync ADR.

### 3.4 Rendering

| Target | Behavior |
|---|---|
| DOM (reference) | Renders a sprite as one `<canvas>` at grid size, filled by `spriteRaster` and scaled via CSS with `image-rendering: pixelated`. Only the visible frame is composed, with composed frames cached per `(sprite, frame, version)`. |
| WASM / GPU | `wasmPaintable` returns `false` for sprites in the MVP, so the DOM paints them and the overlap rule in AGENTS rule 3 preserves parity. Later, a `bitmap` display list item can be drawn by vello with nearest-neighbor sampling and verified pixel by pixel in `wasm.e2e`. |
| Screenshot and image export | Chromium renders the same DOM. The pure-Go fallback calls the Go `spriteRaster` and scales by integer factors with nearest-neighbor sampling. |
| HTML / React export | Emits the current frame as an `<img>` with a PNG data URL and `image-rendering: pixelated`. For games, the sprite sheet and JSON remain the primary export. |

### 3.5 Pixel edit mode (UI)

Per AGENTS rule 6 (design-first), the pixel edit mode board is drawn in Paprika over MCP with the brand guide's components before any UI code is written.

- Double-clicking a sprite (or pressing Enter) enters pixel edit mode and dims the rest of the page, similar to editing inside a component. Pressing Esc leaves.
- The toolbar switches to pixel tools: pencil, eraser, bucket (contiguous or global), eyedropper, line, rectangle, ellipse, and rectangular selection with move, flip, and 90° rotation. Keyboard shortcuts follow Paprika's own map, decided on the design board.
- The palette panel lists swatches by index, with controls to add, remove, reorder, edit through the existing color picker, link to a token, or swap index `a` with `b` across the sprite.
- The bottom timeline panel shows the layers × frames grid, frame durations, tags drawn as ranges, play/pause with loop and ping-pong, and onion skin controls (previous/next frame count, opacity, and tint). Onion skin and playback are view state and are never written to the document.
- A pixel grid overlay turns on past a zoom threshold, and pixel mode uses integer zoom steps.
- On the hot path, strokes draw locally into the on-screen canvas and commit one `paint` op on pointer up (matching `commitPreview`), so `pointermove` triggers no React state updates (AGENTS rule 8).

### 3.6 Agent API (MCP)

Agents should be able to draw, inspect, and export a sprite without vision, then verify the result with a screenshot.

| Tool | Does | Notes |
|---|---|---|
| `create_sprite` | Creates a sprite with grid size, color mode, palette (inline or from tokens), frames, layers, and tags in one call | Returns IDs of the sprite and layers |
| `paint_pixels` | Writes pixels to one layer/frame. Inputs: `rows` (strings) + `legend` (character to palette index, `.` = transparent), or `points` `[[x,y,c]]`, or primitives (`line`, `rect`, `ellipse`, `fill` at a point, `clear`) | `rows` is the main format because LLMs read and write ASCII grids reliably. Supports up to 62 legend symbols; above that, use `points` or hex |
| `get_pixels` | Reads one layer (or the composite) of a frame, with an optional region, as `rows` + `legend` or a PNG data URL | Region is capped (for example, 128×128) to keep replies within the context budget |
| `set_palette` | Replaces, adds, or reorders palette entries; `remap` swaps indices across all cels | Produces recolor variants in one call |
| `edit_frames` | Inserts, duplicates, deletes, or moves frames; sets durations and tags | Wraps the `sprite_frames` op |
| `transform_pixels` | Flips, rotates 90°, shifts with wrap, outlines, or recolors by map on a layer, frame, or selection | Covers common steps for variants and animation in-betweens |
| `export_sprite` | Exports a sprite sheet PNG (rows, columns, or packed, with padding, scale, and per-tag filtering) + JSON (frames with rects and durations, tags, layers), or animated GIF/WebP, or one PNG per frame | JSON uses Paprika's own documented format; an option outputs the common frames/meta layout that game engine importers read |
| `import_sprite` | Imports `.ase`/`.aseprite` (from the public spec), a PNG sheet sliced by cell size, or single PNGs as frames | Lists unsupported features in `warnings` |
| `render_screenshot` (existing) | Gains `frame` and `onion` options for sprites, plus integer `scale` | Visual check after drawing |

The server instructions and `get_design_guide` will also gain a short pixel art recipe (set the palette first, draw an outline layer, read back with `get_pixels` after each step, and verify with an integer-scale screenshot), following the pattern of PAP-A-099.

## 4. MVP cut

### In scope

1. ADR covering the sprite model, the `paint` and `sprite_frames` ops, and cel encoding.
2. `sprite` and `sprite_layer` nodes, `paint` and `sprite_frames` ops, and `spriteRaster` in both cores with goldens.
3. DOM rendering with `pixelated` scaling, `wasmPaintable` returning `false`, and screenshot plus image export support.
4. MCP tools: `create_sprite`, `paint_pixels`, `get_pixels`, `set_palette`, `edit_frames`, `export_sprite`, `import_sprite` (`.ase` and sliced PNG sheet), and `render_screenshot` with `frame`.
5. Pixel edit mode: pencil, eraser, bucket, eyedropper, line, and rectangle; palette panel; timeline with layers × frames, durations, tags, playback, and onion skin.
6. Exports: sprite sheet PNG + JSON, animated GIF and WebP, and per-frame PNGs.
7. Performance scenario and budget (AGENTS rule 7) for a 256×256 sprite with 8 layers × 24 frames: opening the document, scrubbing frames, and committing a 200-pixel stroke.

### Post-MVP

- Selection with free move and lasso
- `transform_pixels` operations beyond flip and rotate
- Symmetry, dithering brushes, and shading brushes
- Per-layer blend modes (joins backlog section C)
- Layer groups
- Tilesets and tilemaps
- Slices with pivots and hitboxes
- WASM/GPU painting of sprites
- Per-tile CRDT merge
- `.ase` export for round trips
- Palette ramps generated from tokens

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| TS/Go parity of `paint`, RLE, and `spriteRaster` | Golden drift, broken exports | Keep encoding simple (RLE), integer math only, normal blend only in MVP; goldens for every op case |
| Document size and first load | A large sprite set slows the first WebSocket message | Page snapshots (ADR 0008, PAP-A-071) already load one page at a time; cap grid at 1024², warn on large cel totals |
| History growth | Many strokes in a long session | Delta ops keep each entry proportional to the stroke; measure in the perf scenario |
| Team sync conflicts | Two members painting the same layer at once lose a stroke | Documented LWW in MVP; per-tile keys later |
| Timeline UI scope | A new bottom panel adds a large region to `apps/web` | Design-first board, one region container with its own store slice, ship tools before timeline polish |
| Hot path performance | Laggy strokes ruin pixel work | Local canvas preview, one op per stroke, perf budget enforced from the first PR |
| Agent payload size | `get_pixels` on a large region floods context | Region cap, `rows` only for indexed mode, PNG for large reads |
| `.ase` coverage | Real files use tilemaps, groups, and blend modes | Import what the MVP models, list the rest in `warnings`, flatten layers in group order |
| Originality | Drifting into a clone of an existing editor | Own keymap, own look from the brand guide, own JSON shape; format interop only through the public spec |

## 6. Effort (estimate)

These numbers follow the cadence of recent batches (one agent-implemented PR per item, reviewed and merged in order). They have not been measured on this feature and should be refined in the ADR.

| Phase | PRs | Rough time |
|---|---|---|
| PAP-A-109 `pixelated` image rendering (quick win) | 1 | 0.5 day |
| ADR (sprite model, ops, encoding) | 1 | 1 day |
| Core model + ops + `spriteRaster` in TS and Go, goldens | 2 to 3 | 3 to 4 days |
| DOM rendering, screenshot, image export, perf scenario | 1 to 2 | 2 days |
| MCP tools + API scenarios + docs tables | 2 to 3 | 3 days |
| Pixel edit mode: board, tools, palette, timeline, onion skin | 3 to 4 | 6 to 8 days |
| Export sheet/JSON/GIF/WebP, `.ase` and sheet import | 2 | 3 days |
| **Total** | **12 to 16** | **~3 to 4 weeks** |

## 7. Next steps

1. Ship PAP-A-109 anytime; it is small and requires no model change.
2. Once the maintainer picks the MVP scope, write and review the ADR.
3. Draw the pixel edit mode board in Paprika before starting any UI work.
