🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0013-nos-de-sprite.md)

# ADR 0013: Sprite nodes for pixel art

- **Status:** Accepted (maintainer's choice, 2026-12-02: option D)
- **Date:** 2026-12-02
- **Code:** `packages/core` (`schema.ts`, `ops.ts`, a new `sprite.ts`, `displayList.ts`, `style.ts`, `render.ts`), the Go port in `server/internal/core`, `server/internal/server` (screenshot and export through `paprika-render`), `server/contract/mcp.json`, `apps/web` (canvas, layers, later the pixel edit mode)
- **Backlog:** AB, PAP-A-110 (this ADR), then PAP-A-111..116. Research: [pixel art spike](../research/pixel-art-2d.md) and the [Aseprite reference](../research/aseprite-reference.md) (PR #361)

## Context

The maintainer draws 2D game art in a dedicated pixel art editor and wants to do it in Paprika, with agents drawing over MCP. Nothing in the document holds editable pixels today: an `image` is an imported file, and a grid of `rect` nodes would cost one node per pixel. PAP-A-109 (#360) made an `image` scale with hard pixel edges (`rendering: "pixelated"`) in every renderer, which is the drawing half of this ADR.

What changed since the spike (2026-11-28):

- **Chrome left the server** (ADR 0012, step 4). Screenshots and raster exports are drawn by `paprika-render` from the core display list, not by Chromium rendering the DOM. The spike's plan (DOM `<canvas>` only, `wasmPaintable` false, Chromium for screenshots) no longer works on the server: the sprite has to reach the display list.
- **The display list already draws images** (kind 8, ADR 0012 step 3e) and now samples nearest-neighbour for `pixelated` (#360). A composed sprite frame is an RGBA buffer, so it can ride the same item.
- **Aseprite is the reference** (maintainer's choice, 2026-12-02, PR #361): its vocabulary and its public file format guide interop, not its code, look or keymap.

## Options

| | D. `sprite` node + `sprite_layer` children + `paint` op (recommended) | E. Cels as nodes | B. Editable `image` |
|---|---|---|---|
| Shape | The sprite holds grid, palette, frames and tags; each layer is a child node that holds its cels | One `sprite_cel` node per layer × frame | `image` gains `pixels`, `palette`, `frames` |
| Layers | Reuse the tree: `visible`, `locked`, `opacity`, rename, reorder, the layers panel | Same, plus a node per cel | A blob on a leaf; no layer machinery |
| A stroke writes | One layer row (its cel) | One cel row | The whole image row |
| Inserting a frame | One `sprite_frames` op re-keys the cels of each layer | Moves or renames many nodes | Rewrites the blob |
| Verdict | Small writes, reuses the node machinery, one new op | Fallback if layer rows grow too large | Rejected: mixes an imported file with an editable document |

## Decision (option D)

### Model

```text
sprite                        a scene node, on a page or inside a frame, like an image
  x, y, width, height         on-page box; a new sprite gets gridWidth*scale × gridHeight*scale
  gridWidth, gridHeight       1..1024 pixels each
  colorMode                   "indexed" | "rgba"
  palette                     up to 256 [{color: "#rrggbbaa" | "$token", name?}]
  transparentIndex            number | null (indexed; 0 by default, as in Aseprite)
  frames                      1..512 [{duration: ms}]
  tags                        [{name, from, to, direction: forward | reverse | pingpong | pingpong_reverse, repeat?}]
  children                    sprite_layer ids, bottom to top

sprite_layer                  a child of a sprite only
  name, visible, locked, opacity
  reference?                  true: shown while editing, left out of spriteRaster, exports and sheets
  cels                        {"<frame>": {x, y, w, h, data} | {link: <frame>}}
```

- **Grayscale** files import as `rgba` with gray values. There is no third color mode.
- **Cel encoding.** `data` is the cel's pixels, row-major, 1 byte per pixel (indexed) or 4 (rgba), run-length encoded, then base64. RLE keeps both cores byte-identical with a few dozen lines and no codec, so the goldens stay stable. A cel stores only its bounding box, and `{link: n}` reuses frame `n`'s pixels.
- **Palette and tokens.** An entry may be `"$token"`, so a theme mode can swap a palette (night, team colors) without touching pixels. Indexed pixels are resolved through the palette when a frame is composed.
- **Limits.** 1024 × 1024 grid, 512 frames, 64 layers, 256 palette entries, and a cap on the encoded size of one layer row (refused with the size and the cap). Page snapshots (ADR 0008) keep a large sprite set off other pages' first load.

### Ops

- **`paint`** `{op: "paint", id: <layer>, frame, runs: [{x, y, values}] | rect: {x, y, w, h, data}}` writes pixels into the cel, grows its box when needed, and returns the inverse as another `paint` with the previous values of exactly those pixels. History stays proportional to the stroke. Painting a linked cel needs `unlink: true`, so nothing changes another frame by surprise.
- **`sprite_frames`** `{op: "sprite_frames", id: <sprite>, action: insert | delete | move | duplicate, at, count?, to?}` re-keys the cels of every layer and the tag ranges, with an exact inverse.
- Everything else is an ordinary op: grid, palette, frames' durations and tags are an `update` of the sprite (with PAP-A-117 keys where they fit); layers are `create`, `delete` and `move` of `sprite_layer` nodes.
- Both cores, with goldens for every case, as for every op (AGENTS rule 4).

### Rendering

- **One raster source.** `spriteRaster(doc, spriteId, frame)` composes the visible, non-reference layers bottom to top (normal blend, layer opacity, integer math) into an RGBA buffer at grid size. It lives in both cores and has goldens.
- **Display list.** A sprite emits the image item (kind 8) with `pixelated` set and a picture taken from `spriteRaster` instead of a decoded file. The WASM canvas and `paprika-render` already draw it, with nearest-neighbour sampling and clipping by corners and parents, so no new item kind and no new fallback rule. The host passes the composed buffer the way it passes decoded images today.
- **DOM canvas.** A `<canvas>` at grid size, filled from `spriteRaster` and scaled with `image-rendering: pixelated`, cached per (sprite, frame, version).
- **Exports.** HTML and React write the current frame as a PNG data URL with `image-rendering: pixelated`; SVG writes the same `<image>`. The game deliverables (sheet PNG + JSON, GIF, WebP, per-frame PNG) come from `spriteRaster` in Go (PAP-A-112).
- **Which frame.** The canvas shows the frame being edited or played; screenshots and exports take `frame` (default 0).

### Team mode and agents

- A layer row is last-writer-wins in team sync, like any other field. Per-tile merge (for example 16 × 16 tiles as keys) is post-MVP and needs its own note in the sync ADR.
- MCP surface (PAP-A-113): `create_sprite`, `paint_pixels` (`rows` + `legend` for indexed art, `points`, primitives), `get_pixels` (rows or PNG, with a region cap; frame diff and a sprite lint as options), `set_palette` (with `remap`), `edit_frames`, `export_sprite`, `import_sprite`, and `render_screenshot` with `frame` and `onion`.

## Consequences

- Seven node fields and two ops in both cores. A `sprite` takes `sprite_layer` children only, and a layer cannot leave its sprite. As built (PAP-A-111), `isContainer` stays as it was: renderers and layout treat a sprite as a leaf, and the structural walks (delete, duplicate, nesting, team sync) go through `treeChildren`. Until component overrides learn about cels, a sprite cannot sit inside a component or an instance.
- No change to `paprika-render` or its protocol: a sprite is one more image picture.
- `.ase` import (PAP-A-115) maps layers, linked cels, palette, frames and tags one to one, including `pingpong_reverse`; tilemaps, blend modes, groups and user data go to `warnings`.
- A perf scenario lands with the first core PR (rule 7): a 256 × 256 sprite, 8 layers × 24 frames: open, scrub the frames, one 200-pixel stroke.
- If layer rows grow past the cap in real use, option E (cels as nodes) is the fallback, behind the same ops.
- As built (PAP-A-123, decided 2026-12-02): the WS delta does not resend a big layer for a stroke. A node row over 16 KB that kept its type and changed only some keys goes out as `nodes.patch: {id: {set: {path: value}, del: [path]}}`, where a path is a field (`"opacity"`) or one key of an object field (`"cels.3"`). The model above does not change. SQLite still rewrites the whole layer row (PAP-A-124).

## Not decided here

- The pixel edit mode's look and keymap (PAP-A-114, design-first board).
- The export JSON layout: Paprika's own by default, plus the Aseprite sheet layout as an option (PAP-A-112/113, as PR #361 proposes).
- Blend modes, layer groups, tilemaps, slices, symmetry and the other post-MVP items of PAP-A-116.
