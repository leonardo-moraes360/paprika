🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/aseprite-reference.md)

# Aseprite as the pixel art reference

On 2026-12-02, the maintainer chose [Aseprite](https://www.aseprite.org/) as the reference for pixel art in Paprika. The [pixel art spike](pixel-art-2d.md) and [backlog section AB](../backlog.md#ab-pixel-art-and-sprite-animation-2026-11-28) (PAP-A-109..116) previously referred to "a dedicated pixel art editor".

All comparisons below were checked on 2026-12-02 against the public Aseprite documentation ([aseprite/docs](https://github.com/aseprite/docs)) and file format specification. None of this is implemented yet.

## How we use it

Paprika uses Aseprite as a reference for workflow, vocabulary, and file interoperability.

### What we take

- The tasks a sprite artist performs and the order they work in.
- Core concepts: indexed palette, layers × frames, cels, linked cels, tags, onion skin, and sprite sheet + JSON.
- The `.ase`/`.aseprite` file format and sprite sheet JSON layout, read and written strictly from their public documentation so assets move both ways.

### What we leave out

Code, UI layout, icons, cursors, keyboard maps, menu names, branding, and visual styling stay out of scope. Aseprite is source-available under an [EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt) that limits its source code to personal use or contributions back to Aseprite, so Paprika contributors never read Aseprite's source code for implementation.

Paprika keeps its own names (`sprite`, `sprite_layer`, `paint`, and similar identifiers), its own keyboard shortcuts (decided on the design-first board), and the components from its brand guide.

### Where Paprika differs

In Paprika, pixels live inside the same design document as the project's UI, tokens, and diagrams, and edits sync with the team. Agents also draw and read sprites over MCP without vision, using the `rows` + `legend` format from the spike.

## Feature map

Status meanings: "In AB" is already in backlog section AB, "Gap" marks additions proposed in the next section, and "Post-MVP" marks features deferred on purpose.

| Aseprite feature | What it is | Paprika plan | Status |
|---|---|---|---|
| [Color modes](https://github.com/aseprite/docs/blob/main/color-mode.md) | RGB, Indexed (up to 256 entries, a transparent index, 0 by default), and Grayscale | `colorMode: "indexed" \| "rgba"`, `transparentIndex` (PAP-A-110). Grayscale has no mode of its own | Gap: decide grayscale |
| Palette | Edit, reorder, load presets, swap colors | `palette` with token refs, `set_palette` with `remap` (PAP-A-110, A-113, A-114); ramps from tokens later (A-116) | In AB |
| [Layers](https://github.com/aseprite/docs/blob/main/layers.md) | Visibility, lock, opacity, groups, blend modes | `sprite_layer` children reuse `hidden`/`locked`/`opacity` (A-110); groups and blend modes post-MVP (A-116) | In AB / Post-MVP |
| [Reference layer](https://github.com/aseprite/docs/blob/main/reference-layer.md) | An image to trace over that is never exported | Not planned | Gap |
| Cels, [linked cels](https://github.com/aseprite/docs/blob/main/linked-cels.md) | One image per layer × frame; linked cels share pixels across frames | Sparse cels with `{ link: n }` (A-110) | In AB |
| Frames | Duration per frame in ms | `frames: [{ duration }]` (A-110), `edit_frames` (A-113) | In AB |
| [Tags](https://github.com/aseprite/docs/blob/main/tags.md) | Named frame ranges with direction and repeat | `tags` with `forward`/`reverse`/`pingpong` and `repeat` (A-110). The file format also has ping-pong reverse | Gap: add direction |
| [Onion skinning](https://github.com/aseprite/docs/blob/main/onion-skinning.md) | Previous/next frames shown faded or tinted | View state in the timeline (A-114), `render_screenshot` with `onion` (A-113) | In AB |
| Tools | Pencil, eraser, bucket, eyedropper, line, rectangle, ellipse, selection, move | A-114 (MVP set); lasso and free selection in A-116 | In AB / Post-MVP |
| Pixel-perfect strokes | The pencil drops the extra corner pixel of a diagonal so lines stay one pixel thin | Not planned | Gap |
| [Inks](https://github.com/aseprite/docs/blob/main/ink.md) | Simple, alpha compositing, copy alpha+color, lock alpha, [shading](https://github.com/aseprite/docs/blob/main/shading.md) | Normal blend in the MVP; shading brush in A-116. Lock alpha is not planned | Gap: lock alpha |
| [Symmetry](https://github.com/aseprite/docs/blob/main/symmetry.md) | Mirror strokes on a horizontal and/or vertical axis | A-116 | Post-MVP |
| [Tiled mode](https://github.com/aseprite/docs/blob/main/tiled-mode.md) | Repeats the canvas around itself so repeating tiles can be drawn across edges | Not planned (shift with wrap is in A-116) | Gap |
| [Tilemaps and tilesets](https://github.com/aseprite/docs/blob/main/tilemap.md) | Tilemap layers whose cells point at tiles; manual, auto, and stack modes | A-116 | Post-MVP |
| [Slices](https://github.com/aseprite/docs/blob/main/slices.md) | Named regions with 9-slice and pivot, exported in the sheet JSON | A-116 | Post-MVP |
| [Sprite sheet export](https://github.com/aseprite/docs/blob/main/sprite-sheet.md) | Rows, columns, packed; by layer or tag; JSON data | `export_sprite` (A-112, A-113) | In AB |
| [CLI export options](https://github.com/aseprite/docs/blob/main/cli.md) | `--format json-hash\|json-array`, `--trim`, `--border-padding`, `--shape-padding`, `--inner-padding`, `--extrude`, `--split-layers`, `--split-tags`, `--scale`, batch mode | Padding and scale are in A-112; JSON layout is "Paprika's own plus an option for the common layout" | Gap: name options |
| Sprite sheet import | Slice a PNG by cell size, offset, and padding | A-115 (cell size only) | Gap: offset and padding |
| [File format](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) | Chunks for layers, cels, palette, tags, slices, tilesets, user data | Import in A-115; export for round trips in A-116 | In AB / Post-MVP |
| [Scripting](https://github.com/aseprite/docs/blob/main/scripting.md) | Lua API | Covered by Paprika's MCP surface (A-113) | In AB |

## What the comparison adds

These proposals target the AB backlog rows. They are not in `backlog.md` yet because PR #360 is editing PAP-A-109 there; they will be added once that PR merges, pending the maintainer's approval.

### PAP-A-110 (ADR)

- Add `pingpong_reverse` to tag directions so `.ase` files round-trip without loss.
- Decide how to handle grayscale: import it as `rgba` with gray values (recommended, since it avoids adding a third mode) or add a dedicated grayscale mode.
- Add a `reference` flag on `sprite_layer` so a tracing layer stays visible while editing and is skipped by `spriteRaster` during export and sprite sheet generation.

### PAP-A-112 / A-113 (export)

Name the sprite sheet options after the widely known set: `layout` (rows/columns/packed), `trim`, `borderPadding`, `shapePadding`, `innerPadding`, `extrude`, `scale`, `splitLayers`, `splitTags`, and `tag`.

Use Aseprite's sheet JSON (`frames` as hash or array, `meta.frameTags`, `meta.layers`, `meta.slices`) as the "common layout" option in `export_sprite`, since game engine importers already read it. Paprika's own JSON format stays the default.

### PAP-A-114 (pixel mode)

Add pixel-perfect strokes as a pencil option (enabled by default for 1 px brushes) and lock alpha as a tool option (painting only where the layer already has pixels). Both are small additions that make drawn results much cleaner.

### PAP-A-115 (import)

Support offset and padding when slicing imported sprite sheets, in addition to cell size.

### PAP-A-116 (later)

Add a tiled mode preview for drawing across the edges of a repeating tile, alongside shift with wrap and tilemaps.

## Agents: Aseprite over MCP

Community MCP servers already drive Aseprite through its Lua API. According to its README (not run here), the largest server checked is [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp), which lists 123 tools across 18 categories. Those tools cover shading ramps with hue shifting, ordered dithering, outlines, retro palette presets with quantization, onion-skin renders, frame diffing, and bounds and lint checks for animation.

### Takeaways for the PAP-A-113 ADR

Feedback tools matter as much as drawing tools when an agent works without vision. A frame diff (reporting which pixels changed between two frames) and a lint check (flagging stray single pixels, colors outside the palette, and pixels outside the tag's bounds) let an agent check its own animation. Both fit as options on `get_pixels` or in a small `check_sprite` tool.

Recipes and higher-level helpers do more good than raw primitives for ramps, dithering, and outlines, where agents tend to produce poor pixel art on their own. The planned pixel recipe in the server instructions should cover those techniques, and `transform_pixels` (A-116) should keep `outline` and recoloring by map.

External Aseprite MCP servers need the desktop app open and drive it from outside. Paprika keeps pixel data inside its own document, so an agent reads back exactly what it wrote, the team sees changes live, and history records every stroke.

## Sources

- Aseprite docs (Markdown sources): [aseprite/docs](https://github.com/aseprite/docs), pages linked in the table above.
- File format: [ase-file-specs.md](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) (tags chunk `0x2018` with directions forward, reverse, ping-pong, ping-pong reverse).
- License: [Aseprite EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt).
- Agent comparison: [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp) README.
