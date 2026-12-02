🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/pixel-art-2d.md)

# Spike: 2D pixel art and sprite animation in Paprika

Requested by the maintainer on 2026-11-28: the maintainer draws 2D game art in a dedicated pixel art editor
today and wants to do that work in Paprika. This is a spike: it maps the workflow, compares it with what Paprika has
on `main` (e4a1f5b), and proposes an architecture, an MVP, risks and effort. Nothing here is implemented.
The backlog rows are in [section AB](../backlog.md#ab-pixel-art-and-sprite-animation-2026-11-28), outside
the v0.1.0 gate.

**Originality.** Dedicated sprite editors, [Aseprite](aseprite-reference.md) first (the maintainer's chosen
reference since 2026-12-02), are a reference for *workflow*, not for anything to copy. Paprika
keeps its own names, look, keyboard map, document format and tool names. The only thing borrowed is
interoperability: reading the `.ase`/`.aseprite` file format from its publicly documented specification so
existing work can come in, the same way `import_svg` reads SVG.

## Summary

- **Paprika has no way to hold editable pixels today.** The `image` node keeps an encoded file (`src`), is
  scaled with smoothing on the canvas, and has no palette, frames or per-pixel edit. Every other node is
  vector.
- **Proposal:** a new `sprite` node (pixel grid, palette, frames, tags) whose children are `sprite_layer`
  nodes holding one cel per frame, plus one new op, `paint`, that carries pixel deltas and their inverse.
  A pixel edit mode opens when a sprite is entered; the rest of the document stays a normal Paprika page.
- **The agent API matters as much as the UI.** Agents draw with text rows and a legend
  (`"..##.."` + `{"#": 3}`), read back the same rows without needing vision, and export a sprite sheet with
  frame and tag JSON. That is where Paprika can be better than a desktop editor, not just equal to it.
- **MVP:** sprite node + `paint` op in both cores, DOM rendering, pencil/eraser/bucket/eyedropper/line/rect,
  palette, layers, frames with onion skin and playback, tags, sprite sheet + JSON export, `.ase` import, and
  the MCP tools for all of it. Roughly **12–16 PRs, 3–4 weeks** at the current cadence (estimate, not
  measured).
- **Quick win before the MVP:** crisp (`pixelated`) rendering for `image` nodes, so sprites imported today
  stop blurring when zoomed (PAP-A-109).

## 1. What a pixel art workflow needs

The capabilities below are common to dedicated sprite editors; they describe the job, not one product.

| Area | What the artist does | Why it matters for a game |
|---|---|---|
| Canvas | A small fixed grid (16×16 to 512×512), zoomed 400–3200 %, pixel grid overlay, optional tile grid | Every pixel is placed on purpose; nothing is antialiased |
| Tools | Pencil (1 px, square brush), eraser, flood fill (contiguous or global), eyedropper, line, rectangle, ellipse, rectangular/lasso selection with move, flip, rotate 90°, shift with wrap | Fast, exact edits; no smoothing, no subpixel positions |
| Color | An indexed palette (8–64 colors typical), index 0 or an alpha as transparent, palette swap/recolor, color ramps | Consistent look across all sprites; recolors produce variants (enemies, teams) |
| Layers | Stacked layers with visibility, lock, opacity; groups; occasional blend modes | Separate outline, base, shading, effects, reference |
| Animation | Frames with a duration each (ms), onion skin (previous/next frames tinted and faded), playback with loop, linked cels (same pixels reused in several frames) | Walk/idle/attack cycles of 4–12 frames |
| Tags | Named frame ranges (`idle 0–3`, `run 4–9`) with direction (forward, reverse, ping-pong) and repeat | The game engine plays animations by tag name |
| Export | Sprite sheet PNG (rows, columns or packed, padding, scale) + JSON with frame rects, durations and tags; also animated GIF/WebP for previews, and per-frame PNGs | The engine loads the sheet and the JSON |
| Import | The editor's own layered file, a PNG sheet sliced by a grid, single PNGs | Bring existing work in without redrawing |
| Later | Tilesets and tilemaps, slices with pivots and hitboxes, symmetry, dithering brushes, shading ink | Level art and gameplay metadata |

## 2. What Paprika has today

Checked on `main` e4a1f5b.

| Piece | Today | Fit for pixel art |
|---|---|---|
| Node model (`packages/core/src/schema.ts`) | `frame`, `rect`, `ellipse`, `text`, `image`, `path`, `group`, `page`, `shape`, `connector`; unknown fields rejected | No node holds a pixel buffer. A grid of 1×1 `rect` nodes would work for an 8×8 icon but not for 64×64×12 frames (49k nodes) |
| `image` node | `src` (http, `data:image/`, `$asset`, up to 5 MB), `fit`, `alt`; `import_image` keeps the original bytes, animated GIF/WebP stay animated | Read-only bitmap: no palette, frames, layers or edits; drawn with smoothing, so a 32×32 sprite blurs when zoomed |
| Ops (`packages/core/src/ops.ts`) | `create`, `update`, `delete`, `move`, … Every mutation goes through `applyOps`; history stores ops and their inverse; Go port in `server/internal/core` held to it by goldens | An `update` with a whole new bitmap per stroke would put the full blob twice (new + inverse) in history and on the wire for every stroke. Needs a delta op |
| Storage (`server/internal/server/store.go`) | SQLite, one row per node (`data` JSON), `assets` table with data URIs, `history` with ops/inverse | Fine for cels in a layer row if they are compact; history needs deltas |
| Renderers | DOM is the reference; WASM/vello paints only `frame`/`rect`/`ellipse`/`path` (`wasmPaintable`), everything else stays on the DOM; screenshot/export through Chromium | A sprite can stay on the DOM (like `image`) in the MVP; nearest-neighbour sampling in vello is to be confirmed in the ADR |
| Canvas UI (`apps/web`) | Select, frame, shapes, pen, text, connectors, eyedropper, layers tree, inspector, history panel, pins | No raster tools, no timeline, no palette panel |
| MCP (`server/contract/mcp.json`, 71 tools) | Rich vector API, `import_image`, `analyze_image`, `trace_image`, `export_image` (PNG/JPEG/WebP/AVIF/PDF/SVG), `render_screenshot` | Nothing addresses a pixel; an agent can only place or trace a bitmap |
| Export | Images through Chromium (4096 px cap) or pure Go; code export (React, HTML, …) | No sprite sheet, no frame JSON, no animated output |
| Team sync | Loro CRDT over Iroh, ops signed per member | A whole-bitmap prop would be last-writer-wins on concurrent strokes |
| Tokens | Typed color tokens and modes | Good base for palettes: a palette entry could point at a color token |

## 3. Proposed architecture

### 3.1 Options considered

| Option | Shape | Verdict |
|---|---|---|
| A. Grid of `rect` nodes | One node per pixel | Rejected: node count explodes, every tool and renderer pays for it |
| B. Extend `image` with editable pixels | `image` gains `pixels`, `palette`, `frames` | Rejected: mixes an imported file (`src`, `fit`, `alt`) with an editable document; frames and layers do not belong on a leaf |
| C. One `sprite` node with everything inside | Layers, frames and cels as a nested blob in one node | Rejected: the layers tree, visibility, lock and selection could not reuse the existing node machinery; every edit rewrites the whole sprite row |
| **D. `sprite` node + `sprite_layer` children + `paint` op** | Sprite holds grid, palette, frames, tags; each layer is a child node holding its cels | **Recommended:** layers reuse the tree, `hidden`, `locked`, `opacity`, rename, reorder; a stroke touches one layer row; the delta op keeps history and wire small |
| E. Cels as their own nodes (one per layer × frame) | `sprite_cel` nodes | Kept as fallback if layer rows grow too large; more nodes, and inserting a frame moves many of them |

### 3.2 Model (option D)

Field names are a proposal for the ADR, not final.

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

- **Cel encoding.** `data` is the cel's pixels, row-major, one byte per pixel (indexed) or four (rgba),
  run-length encoded and then base64. RLE, not PNG or zlib, so both cores (TS and Go) encode and decode it
  deterministically with a few dozen lines and no codec, which keeps golden fixtures byte-stable. Pixel art
  compresses well under RLE (long runs of transparent and flat color).
- **Sparse cels.** A cel stores only its bounding box (`x`, `y`, `w`, `h`), so an empty frame costs nothing
  and a small effect layer stays small.
- **Linked cels.** `{ link: 2 }` reuses frame 2's pixels; painting on a linked cel asks (UI) or takes a flag
  (MCP) to unlink first.
- **Palette and tokens.** An entry can reference a color token, so a game's palette lives in the design
  system and a mode can swap it (a night palette, a team color) without touching pixels.
- **`nodeStyle` invariant.** Pixel content is not styling. One core function, `spriteRaster(doc, spriteId,
  frame)`, composes layers into an RGBA buffer and is the single source for canvas, screenshot, image
  export and sprite sheet export, the same role `nodeStyle` plays for boxes. The sprite's box (position,
  rotation, opacity, clip by a parent frame) still goes through `nodeStyle`.

### 3.3 The `paint` op

```text
{ op: "paint", id: <sprite_layer id>, frame: n,
  runs: [{ x, y, values: [i0, i1, …] }]          // horizontal runs of palette indices (or 0xRRGGBBAA in rgba)
  | rect: { x, y, w, h, data }                    // a whole region, RLE+base64, for big fills and imports
}
```

- `applyOps` writes the pixels into the cel (growing its box when needed) and returns the inverse as another
  `paint` op with the previous values of exactly those pixels. History stays proportional to the stroke, not
  to the image.
- Other structural edits stay ordinary ops: add/remove/reorder frames and tags is an `update` of the
  sprite; layers are `create`/`delete`/`move` of `sprite_layer` nodes. Frame insertion re-keys cels and is
  done by a small dedicated op (`sprite_frames`: insert/delete/move/duplicate) so the inverse is exact.
- Port to `server/internal/core` with goldens, as for every op (AGENTS rule 4 and the core invariant).
- Team mode: in the MVP a cel is last-writer-wins at the layer row, like any other prop. Per-tile merge
  (e.g. 16×16 tiles as CRDT keys) is post-MVP and needs a note in the sync ADR.

### 3.4 Rendering

- **DOM (reference).** A sprite renders as one `<canvas>` at grid size, filled from `spriteRaster`, scaled by
  CSS with `image-rendering: pixelated`. Only the frame being shown is composed; composed frames are cached
  per (sprite, frame, version).
- **WASM/GPU.** `wasmPaintable` returns false for sprites in the MVP, so the DOM paints them and the overlap
  rule of AGENTS rule 3 keeps parity. Later: a `bitmap` display list item drawn by vello with
  nearest-neighbour sampling, checked pixel by pixel by `wasm.e2e`.
- **Screenshot and image export.** Chromium renders the same DOM. The pure-Go fallback calls the Go
  `spriteRaster` and scales by integer factors with nearest neighbour.
- **HTML/React export.** The current frame as an `<img>` with a PNG data URL and `image-rendering:
  pixelated`; the sheet + JSON is the real deliverable for games.

### 3.5 Pixel edit mode (UI)

Design-first (AGENTS rule 6): the board is drawn in Paprika over MCP with the brand guide's components
before any of this is built. The shape of it:

- Double-click (or Enter) on a sprite enters pixel mode; Esc leaves. The rest of the page dims, like editing
  inside a component.
- Toolbar swaps to pixel tools: pencil, eraser, bucket (contiguous / global), eyedropper, line, rectangle,
  ellipse, rectangular selection with move, flip and rotate 90°. Keys are Paprika's own map, decided on the
  board.
- Palette panel: swatches by index, add/remove/reorder, edit through the existing color picker, link to a
  token, swap (replace index a with b everywhere).
- Timeline panel at the bottom: layers × frames grid, frame durations, tags drawn as ranges, play/pause with
  loop and ping-pong, onion skin toggles (previous/next count, opacity, tint). Onion skin and playback are
  view state, never written to the document.
- Pixel grid overlay from a zoom threshold; integer zoom steps in pixel mode.
- Hot path: a stroke draws into the on-screen canvas locally and commits one `paint` op on pointer up (the
  same pattern as `commitPreview` today), so pointermove does no React state update (AGENTS rule 8).

### 3.6 Agent API (MCP)

Agents should be able to draw, inspect and ship a sprite without vision, then confirm with a screenshot.

| Tool | Does | Notes |
|---|---|---|
| `create_sprite` | Creates a sprite with grid size, color mode, palette (inline or from tokens), frames, layers and tags in one call | Returns ids of the sprite and layers |
| `paint_pixels` | Writes pixels to one layer/frame. Inputs: `rows` (strings) + `legend` (char → palette index, `.` = transparent), or `points` `[[x,y,c]]`, or primitives (`line`, `rect`, `ellipse`, `fill` at a point, `clear`) | `rows` is the main format: an LLM writes and reads ASCII grids well. Up to 62 legend symbols; above that, `points` or hex |
| `get_pixels` | Reads one layer (or the composite) of a frame, optional region, as `rows` + `legend`, or as a PNG data URL | Region capped (e.g. 128×128) to keep the reply inside the context budget |
| `set_palette` | Replaces, adds, reorders palette entries; `remap` to swap indices across all cels | Recolor variants in one call |
| `edit_frames` | Insert, duplicate, delete, move frames; set durations; set tags | Wraps the `sprite_frames` op |
| `transform_pixels` | Flip, rotate 90°, shift with wrap, outline, recolor by map, on a layer/frame/selection | Common steps for variants and animation in-betweens |
| `export_sprite` | Sprite sheet PNG (rows/columns/packed, padding, scale, per tag) + JSON (frames with rects and durations, tags, layers), or animated GIF/WebP, or one PNG per frame | JSON shape is Paprika's own, documented; an option writes the widely used frames/meta layout that common engine importers read |
| `import_sprite` | `.ase`/`.aseprite` (from the public spec), or a PNG sheet sliced by cell size, or single PNGs as frames | Unsupported parts listed in `warnings` |
| `render_screenshot` (existing) | Gains `frame` and `onion` for sprites, integer `scale` | Visual check after drawing |

Also: the server instructions and `get_design_guide` get a short pixel recipe (palette first, outline
layer, read back with `get_pixels` after each step, screenshot at integer scale), in the same spirit as
PAP-A-099.

## 4. MVP cut

**In:**

1. ADR for the sprite model, the `paint` and `sprite_frames` ops and the cel encoding.
2. `sprite` + `sprite_layer` nodes, `paint` + `sprite_frames` ops, `spriteRaster`, in both cores with goldens.
3. DOM rendering with `pixelated` scaling; `wasmPaintable` false; screenshot and image export.
4. MCP: `create_sprite`, `paint_pixels`, `get_pixels`, `set_palette`, `edit_frames`, `export_sprite`,
   `import_sprite` (`.ase` and sliced PNG sheet), `render_screenshot` with `frame`.
5. Pixel edit mode: pencil, eraser, bucket, eyedropper, line, rectangle; palette panel; timeline with
   layers × frames, durations, tags, playback, onion skin.
6. Export: sheet PNG + JSON, animated GIF and WebP, per-frame PNGs.
7. Perf scenario + budget (rule 7): a 256×256 sprite, 8 layers × 24 frames: open, scrub frames, one
   200-pixel stroke committed.

**Out (post-MVP):** selection with free move and lasso, `transform_pixels` beyond flip/rotate, symmetry,
dithering and shading brushes, blend modes per layer (joins backlog C), layer groups, tilesets and
tilemaps, slices with pivots and hitboxes, WASM/GPU painting of sprites, per-tile CRDT merge, `.ase` export
for round trips, palette ramps generated from tokens.

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| TS/Go parity of `paint`, RLE and `spriteRaster` | Golden drift, broken exports | Keep encoding trivial (RLE), integer math only, normal blend only in MVP; goldens for every op case |
| Document size and first load | A big sprite set slows the first WebSocket message | Page snapshots (ADR 0008, PAP-A-071) already load one page at a time; cap grid at 1024², warn on large cel totals |
| History growth | Many strokes in a long session | Delta ops keep each entry proportional to the stroke; measure in the perf scenario |
| Team sync conflicts | Two members painting the same layer at once lose a stroke | Documented LWW in MVP; per-tile keys later |
| Timeline UI scope | A new bottom panel is a big new region in `apps/web` | Design-first board, one region container with its own store slice, ship tools before timeline polish |
| Hot path performance | Laggy strokes kill pixel work | Local canvas preview, one op per stroke, perf budget enforced from the first PR |
| Agent payload size | `get_pixels` on a large region floods context | Region cap, `rows` only for indexed mode, PNG for big reads |
| `.ase` coverage | Real files use tilemaps, groups, blend modes | Import what the MVP models, list the rest in `warnings`, keep layers flattened into groups' order |
| Originality | Drifting into a clone of an existing editor | Own keymap, own look from the brand guide, own JSON shape; format interop only through the public spec |

## 6. Effort (estimate)

Cadence of recent batches (one agent-implemented PR per item, reviewed and merged in order). Not measured
on this feature; refine in the ADR.

| Phase | PRs | Rough time |
|---|---|---|
| PAP-A-109 `pixelated` image rendering (quick win) | 1 | 0.5 day |
| ADR (sprite model, ops, encoding) | 1 | 1 day |
| Core model + ops + `spriteRaster` in TS and Go, goldens | 2–3 | 3–4 days |
| DOM rendering, screenshot, image export, perf scenario | 1–2 | 2 days |
| MCP tools + API scenarios + docs tables | 2–3 | 3 days |
| Pixel edit mode: board, tools, palette, timeline, onion skin | 3–4 | 6–8 days |
| Export sheet/JSON/GIF/WebP, `.ase` and sheet import | 2 | 3 days |
| **Total** | **12–16** | **~3–4 weeks** |

## 7. Next steps

1. PAP-A-109 can go anytime (small, no model change).
2. The maintainer picks the scope of the MVP above, then the ADR is written and reviewed.
3. Board for pixel mode drawn in Paprika before any UI work.
