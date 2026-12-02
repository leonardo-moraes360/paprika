🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/aseprite-reference.md)

# Aseprite as the pixel art reference

Decided by the maintainer on 2026-12-02: [Aseprite](https://www.aseprite.org/) is the source of inspiration
for pixel art in Paprika. The [pixel art spike](pixel-art-2d.md) and the rows of
[backlog section AB](../backlog.md#ab-pixel-art-and-sprite-animation-2026-11-28) (PAP-A-109..116) were written
against "a dedicated pixel art editor"; this page names it, maps its features to those rows and lists what the
comparison adds. It was checked against the public Aseprite docs ([aseprite/docs](https://github.com/aseprite/docs))
and the file format spec on 2026-12-02. Nothing here is implemented.

## How we use it

Aseprite is a reference for **workflow, vocabulary and interoperability**, not something to copy.

- **What we take.** Which jobs a sprite artist does and in what order, the concepts that the job needs
  (indexed palette, layers × frames, cels, linked cels, tags, onion skin, sprite sheet + JSON), and the
  `.ase`/`.aseprite` file format and the sheet JSON layout, read and written from their public documentation
  so work moves both ways.
- **What we do not take.** Code, UI layout, icons, cursors, keyboard map, menu names, brand or look. Aseprite
  is source-available under an [EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt) that limits
  the source to personal use or contributions back, so no Aseprite source is read for implementation. Paprika
  keeps its own names (`sprite`, `sprite_layer`, `paint`, …), its own keys (decided on the design-first board)
  and the brand guide's components.
- **Where Paprika aims to differ.** Pixels live in a design document next to the UI, tokens and diagrams of
  the same project, they sync with the team, and agents draw and read them over MCP without vision (the
  `rows` + `legend` format of the spike).

## Feature map

Status: ✅ already in the AB plan, ➕ gap this comparison adds (see the next section), ⏸ post-MVP on purpose.

| Aseprite feature | What it is | Paprika plan | Status |
|---|---|---|---|
| [Color modes](https://github.com/aseprite/docs/blob/main/color-mode.md) | RGB, Indexed (up to 256 entries, a transparent index, 0 by default) and Grayscale | `colorMode: "indexed" \| "rgba"`, `transparentIndex` (PAP-A-110). Grayscale has no mode of its own | ➕ decide grayscale |
| Palette | Edit, reorder, load presets, swap colors | `palette` with token refs, `set_palette` with `remap` (PAP-A-110, A-113, A-114); ramps from tokens later (A-116) | ✅ |
| [Layers](https://github.com/aseprite/docs/blob/main/layers.md) | Visibility, lock, opacity, groups, blend modes | `sprite_layer` children reuse `hidden`/`locked`/`opacity` (A-110); groups and blend modes post-MVP (A-116) | ✅ / ⏸ |
| [Reference layer](https://github.com/aseprite/docs/blob/main/reference-layer.md) | An image to trace over that is never exported | Not planned | ➕ |
| Cels, [linked cels](https://github.com/aseprite/docs/blob/main/linked-cels.md) | One image per layer × frame; linked cels share pixels across frames | Sparse cels with `{ link: n }` (A-110) | ✅ |
| Frames | Duration per frame in ms | `frames: [{ duration }]` (A-110), `edit_frames` (A-113) | ✅ |
| [Tags](https://github.com/aseprite/docs/blob/main/tags.md) | Named frame ranges with direction and repeat | `tags` with `forward`/`reverse`/`pingpong` and `repeat` (A-110). The file format also has **ping-pong reverse** | ➕ add direction |
| [Onion skinning](https://github.com/aseprite/docs/blob/main/onion-skinning.md) | Previous/next frames shown faded or tinted | View state in the timeline (A-114), `render_screenshot` with `onion` (A-113) | ✅ |
| Tools | Pencil, eraser, bucket, eyedropper, line, rectangle, ellipse, selection, move | A-114 (MVP set), lasso and free selection in A-116 | ✅ / ⏸ |
| Pixel-perfect strokes | The pencil drops the extra corner pixel of a diagonal so lines stay one pixel thin | Not planned | ➕ |
| [Inks](https://github.com/aseprite/docs/blob/main/ink.md) | Simple, alpha compositing, copy alpha+color, lock alpha, [shading](https://github.com/aseprite/docs/blob/main/shading.md) | Normal blend in the MVP; shading brush in A-116. Lock alpha not planned | ➕ lock alpha |
| [Symmetry](https://github.com/aseprite/docs/blob/main/symmetry.md) | Mirror strokes on a horizontal and/or vertical axis | A-116 | ⏸ |
| [Tiled mode](https://github.com/aseprite/docs/blob/main/tiled-mode.md) | Repeats the canvas around itself so seamless tiles can be drawn across edges | Not planned (shift with wrap is in A-116) | ➕ |
| [Tilemaps and tilesets](https://github.com/aseprite/docs/blob/main/tilemap.md) | Tilemap layers whose cells point at tiles; manual, auto and stack modes | A-116 | ⏸ |
| [Slices](https://github.com/aseprite/docs/blob/main/slices.md) | Named regions with 9-slice and pivot, exported in the sheet JSON | A-116 | ⏸ |
| [Sprite sheet export](https://github.com/aseprite/docs/blob/main/sprite-sheet.md) | Rows, columns, packed; by layer or tag; JSON data | `export_sprite` (A-112, A-113) | ✅ |
| [CLI export options](https://github.com/aseprite/docs/blob/main/cli.md) | `--format json-hash\|json-array`, `--trim`, `--border-padding`, `--shape-padding`, `--inner-padding`, `--extrude`, `--split-layers`, `--split-tags`, `--scale`, batch mode | Padding and scale are in A-112; JSON layout is "Paprika's own plus an option for the common layout" | ➕ name the options |
| Sprite sheet import | Slice a PNG by cell size, offset and padding | A-115 (cell size only) | ➕ offset and padding |
| [File format](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) | Chunks for layers, cels, palette, tags, slices, tilesets, user data | Import in A-115; export for round trips in A-116 | ✅ / ⏸ |
| [Scripting](https://github.com/aseprite/docs/blob/main/scripting.md) | Lua API | Paprika's answer is the MCP surface (A-113) | ✅ |

## What the comparison adds

These are proposals for the AB rows. They are not in `backlog.md` yet because PAP-A-109 is being changed
there in another PR (#360); they go in once that merges, with the maintainer's ok.

1. **PAP-A-110 (ADR).** Add `pingpong_reverse` to tag directions, so `.ase` files round-trip without loss.
   Decide grayscale: import it as `rgba` with gray values (recommended, no new mode) or add a third mode.
   Add a `reference` flag on `sprite_layer`: shown while editing, skipped by `spriteRaster` for export and
   sheets.
2. **PAP-A-112 / A-113 (export).** Name the sheet options after the widely known set: `layout`
   (rows/columns/packed), `trim`, `borderPadding`, `shapePadding`, `innerPadding`, `extrude`, `scale`,
   `splitLayers`, `splitTags`, `tag`. The "common layout" option of `export_sprite` is the Aseprite sheet
   JSON (`frames` as hash or array, `meta.frameTags`, `meta.layers`, `meta.slices`), which game engine
   importers already read; Paprika's own JSON stays the default.
3. **PAP-A-114 (pixel mode).** Pixel-perfect strokes as a pencil option (on by default for 1 px), and lock
   alpha as a tool option (paint only where the layer already has pixels). Both are small, and both change
   how clean the result is.
4. **PAP-A-115 (import).** Sheet slicing with offset and padding, not only cell size.
5. **PAP-A-116 (later).** Tiled mode preview (draw across the edges of a seamless tile), next to shift with
   wrap and tilemaps.

## Agents: Aseprite over MCP

Community MCP servers already drive Aseprite from an agent through its Lua API. The largest one checked,
[diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp), says in its README that it has 123 tools in 18
categories, among them shading ramps with hue shifting, ordered dithering, outlines, retro palette presets
with quantization, onion-skin renders, frame diffing and bounds and lint checks for animation. Not run here;
this is what the README states.

Takeaways for PAP-A-113, to weigh in the ADR:

- **Feedback tools matter as much as drawing tools.** A frame diff (which pixels changed between two frames)
  and a lint (stray single pixels, colors outside the palette, pixels outside the tag's bounds) let an agent
  check its own animation without vision. Both fit as options of `get_pixels` or a small `check_sprite`.
- **Recipes beat primitives.** Ramps, dithering and outlines are where agents produce poor pixel art on
  their own; the pixel recipe in the server instructions (already planned) should cover them, and
  `transform_pixels` (A-116) should keep `outline` and recolor by map.
- **Paprika's edge stays the same.** Those servers need the desktop app open and drive it from outside;
  Paprika keeps the pixels in its own document, so the agent reads back exactly what it wrote, the team sees
  it live and history keeps each stroke.

## Sources

- Aseprite docs (Markdown sources): [aseprite/docs](https://github.com/aseprite/docs), pages linked in the
  table above.
- File format: [ase-file-specs.md](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md)
  (tags chunk `0x2018` with directions forward, reverse, ping-pong, ping-pong reverse).
- License: [Aseprite EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt).
- Agent comparison: [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp) README.
