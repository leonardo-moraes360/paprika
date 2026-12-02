🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0012-render-no-servidor-sem-chromium.md)

# ADR 0012: Server rendering without Chromium

- **Status:** Accepted (maintainer's choice, 2026-11-30: option C)
- **Date:** 2026-11-30
- **Code:** `crates/render`, `server/internal/server` (`screenshot.go`, `screenshot_canvas.go`, `webfonts.go`, `comparereference.go`, `fittoreference.go`, `mcp.go`), `server/internal/export`, `server/internal/core/layout.go`, `packages/core/src/displayList.ts`, `Dockerfile`
- **Backlog:** PAP-A-089 "Remove Chromium from the image" (P2; the maintainer decided on 2026-11-27 that Chromium leaves the image)

## Context

The `runtime` image ships Chrome headless shell (159.0.8154.6) and drives it with chromedp. Chrome is most of the image, the reason for `--no-sandbox`, the `ldd` closure in the `Dockerfile`, the system fonts and the memory headroom in `memlimit.go`. The `slim` image has no Chrome and so no `render_screenshot`. Measured on `main` 9cfe62e, Chrome serves seven things:

| Use | Where | Without Chrome today |
|---|---|---|
| `render_screenshot` (DOM) | `mcp.go`, `Chrome.ScreenshotMode` | Tool missing |
| `render_screenshot {renderer: "wasm"}` | `screenshot_canvas.go`: Chrome loads the canvas page and reads the WASM layer | Tool missing |
| `GET /api/screenshot` and the PNG archive | `http.go` | 404 |
| `compare_reference` | `comparereference.go` | Fails |
| `fit_to_reference`, the "Chromium" IoU that decides whether to write | `fittoreference.go` | Fails |
| `export_image` raster (PNG, JPEG, WebP, AVIF) | `mcp.go` | Falls back to the Go compositor with a warning (PAP-A-100) |
| `import_html {computed: true}` | `Chrome.ComputedHTML` | Fails with how to install Chromium |

Two renderers already run without Chrome, and both stop short of a screenshot:

- **Rust (`crates/render`, ADR 0002).** vello on WebGPU and `vello_cpu`, compiled to WASM, about 1,100 lines. It paints frames, rects, ellipses and paths only. `WASM_FALLBACK_RULES` in `displayList.ts` lists 20 reasons a node goes back to the DOM: text, images, groups, connectors and shapes; uneven corners; oval and path contours; gradients; non-sRGB colors; outlines; filters and backdrop filters; more than one shadow, inset shadows, path shadows; dashed strokes; strokes outside or centred. The display list is built in TypeScript only.
- **Go (`server/internal/export`).** oksvg + rasterx with layered effects from PAP-A-100 (shadows, filters, backdrop). Its known gaps are no even-odd fill, no `<image>`, and text drawn with `x/image` and the three embedded Inter weights, without shaping or fallback fonts.

**Text is the hard part.** The browser lays text out with real font metrics. The cores do not: `MeasureText` in `layout.go` (and `layout.ts`) uses an average advance of `0.552 × fontSize`. A `hug` frame around a label is sized by that estimate everywhere except the DOM. A server renderer with no browser must therefore shape text with the real fonts and break lines the way Chromium does. Otherwise both the glyphs and every box sized by text move.

## Options

| | A. Grow the Go compositor | B. Rust paints, hosted in Go through wazero | C. Rust paints, as a native sidecar (chosen) |
|---|---|---|---|
| Painter on the server | `server/internal/export` (oksvg/rasterx) | `crates/render` compiled to WASM (`vello_cpu`), run by wazero inside the Go binary | `crates/render` built native, a second process next to `paprika` (the way `paprika-sync` runs) |
| Text | `go-text/typesetting` (HarfBuzz port) in Go | `parley` + `skrifa` in Rust, the same code the canvas WASM layer would use | Same as B |
| Parity with the canvas | Two painters, Go on the server and Rust in the browser, kept equal by hand. Parity between the DOM and the GPU is already a recurring issue | One painter for the GPU canvas and the server. Every gap closed for screenshots also closes on the canvas (text leaves `non-shape`) | Same as B |
| Display list | Not needed (works from the SVG) | Ported to Go, or computed by the TS core and sent along. Proposed: a Go port with golden tests against `displayList.ts` | Same as B |
| Image and process | One static binary, as today | One static binary; the `.wasm` is embedded | Two binaries; the slim image grows by the Rust binary |
| Speed (to measure) | Fast for paths, slow for blur | wazero compiles to native code on amd64 and arm64; expected 2–4× slower than native. Not measured yet | Native |
| Risk | oksvg is not maintained; even-odd and `<image>` need a new rasterizer | wazero has no SIMD auto-vectorization, so large boards may be slow | Process supervision, a protocol, and a second build target to ship |

**Recommendation was B; the maintainer chose C (2026-11-30).** B and C share the painter, so closing a gap once serves both the server and the GPU canvas. C runs it native, with no WASM runtime between Go and Rust and no speed spike to pass, at the cost of a second binary and a process to supervise. The sidecar follows `paprika-sync` (ADR 0004): same crate layout, same supervisor style in Go, same build stage in the `Dockerfile`.

## Decisions common to every option

1. **Text measurement becomes real in the cores.** `MeasureText` uses the shaped advances of the same font files (Inter embedded, plus the Google Fonts cache of PAP-A-088), with an average-advance fallback for faces that are not available. This changes `hug` sizes and `get_bounds` for text. The goldens are regenerated once, in their own PR, with a before/after table.
2. **Gate before Chrome leaves.** For every board in `packages/e2e/fixtures` and the style board, the new renderer scores at least 0.99 similarity against the current Chrome capture (the `visualdiff` measure PAP-A-100 used). Until every board passes, Chrome stays the default whenever it is present, and the new renderer serves `slim`.
3. **`import_html {computed: true}`** keeps working only when `PAPRIKA_CHROMIUM` points at a browser the user installed. It leaves the image; the error says how to install one. A CSS cascade of our own is out of scope.
4. **`render_screenshot {renderer}`** keeps `dom` and `wasm` as names. Without Chrome, both are served by the server renderer, and the result says which painter drew it. `fit_to_reference` renames its `chromium` IoU field to `rendered` and keeps `chromium` as an alias for one release.
5. **One image.** When the gate passes, `runtime` and `slim` merge into one image (Go, `paprika-sync`, `paprika-render`, web assets; no Chrome, no system fonts). Cold builds lose the Chrome download and the `ldd` stage.

## Steps (option C)

0. **Sidecar skeleton:** a native binary `paprika-render` from `crates/render` (a `bin` target behind the `server` feature; it paints with `vello_cpu`), started on demand by a Go supervisor in `server/internal/render`. Protocol (maintainer's call, 2026-11-30): an internal gRPC API, `tonic` in Rust and `grpc-go` in Go, over a Unix socket the supervisor creates in a private directory (never TCP, so nothing listens on the network). A `proto/render/v1/render.proto` contract with `RenderService.Render(RenderRequest{items, paths, width, height, tx, ty, zoom, background, format}) → RenderResponse{data, width, height, format, warnings}` and the standard health service; a deadline per call, restart on crash, `PAPRIKA_RENDER` to point at the binary. Built in CI and copied into both images. Numbers for three fixture boards go into this ADR. **Done (2026-11-30):** see "Step 0 results" below.
1. **Text in Rust:** `parley` + `skrifa` with the embedded fonts. Text nodes and the text of shapes go on the WASM canvas (the `non-shape` rule narrows). Core `MeasureText` uses the real advances (decision 1). **1a done (2026-11-30):** real measurement in the cores, see "Step 1a results" below. **1b done (2026-11-30):** the WASM canvas draws plain Inter text. The core lays the text out (lines, glyph positions, baselines from the Inter `hhea` metrics) and sends glyph runs in a `texts` table next to `paths`; the Rust side maps code points to glyphs with `skrifa` and fills the outlines with vello (GPU) or `vello_cpu`, with no hinting. Since layout stays in the core, `parley` is not needed for Latin text; it comes back only if complex scripts need shaping. Text with rich runs, links, other families or non-solid colors stays on the DOM (rules `text-runs`, `text-link`, `text-font`, `text-color`).
2. **Display list in Go**, with golden tests against `displayList.ts`. The Go server renders through `paprika-render`, and `slim` gets `render_screenshot`. **2a done (2026-11-30):** `server/internal/core/displaylist.go` builds the same display list as `displayList.ts` (items, path table, text glyph runs, painted sets and the fallback rules), checked item by item against the TypeScript output for the golden documents and every board in `packages/e2e/fixtures`. **2b done (2026-11-30):** see "Step 2b results" below.
3. **Close the fallback rules** in the order they appear on the fixture boards: images, gradients, uneven corners and contours, dashed strokes and stroke positions, shadows (several, inset), filters and backdrop, outlines, non-sRGB colors. Each rule removed also shows on the GPU canvas. **3a done (2026-11-30):** see "Step 3a results" below. **3b done (2026-11-30):** see "Step 3b results" below. **3c done (2026-11-30):** see "Step 3c results" below. **3d done (2026-11-30):** see "Step 3d results" below. **3e done (2026-11-30):** see "Step 3e results" below. Filters, the maintainer's call with the numbers (2026-11-30): the Rust renderer draws the two blurs, layer blur (3f) and backdrop blur (3g); the color-matrix functions (saturate, grayscale, brightness, sepia, invert, hue-rotate), unused in every document of the repository, stay on the DOM and are drawn without the effect, with a warning, once Chrome leaves. **3f done (2026-11-30):** see "Step 3f results" below. **3g done (2026-11-30):** see "Step 3g results" below.
4. **Gate and switch:** run the parity report (decision 2). The server renderer becomes the default, then Chrome leaves the image and the two images merge (decision 5). **Done (2026-12-01):** see "Step 4 results" below.

## Step 0 results (2026-11-30)

- `paprika-render` is 3.1 MB (release, glibc, not stripped further). The display list in `items` is the same flat `Float32Array` (25 floats per item) and path table the canvas WASM layer gets, so the sidecar paints exactly what the GPU canvas paints today: shapes only, no text yet.
- The Go client in `server/internal/render` starts the sidecar on first use, waits for the gRPC health check (about 20 ms) and reuses it. A call has a 60 s deadline unless the caller sets one; a sidecar that died is restarted once and the call retried. Closing the client closes the sidecar's stdin, which makes it exit and remove its socket.
- Time for one `Render` call to PNG, through the socket, display list from `packages/core` on the fixture boards (4 vCPU container, no GPU, median of 7):

| Board | Items | Size at scale 1 | Scale 1 | Scale 2 |
|---|---|---|---|---|
| `brand.paprika.json` | 326 | 1120×2240 | 13 ms | 76 ms |
| `demo.paprika.json` | 17 | 780×760 | 3 ms | 11 ms |
| `styles.paprika.json` | 84 | 1056×1000 | 4 ms | 17 ms |

## Step 1a results (2026-11-30)

- `MeasureText` in both cores (`packages/core/src/textMetrics.ts`, `server/internal/core/textmetrics.go`) uses the per-character advances of the three embedded Inter files plus their kerning for Latin text (U+0020–U+007E, U+00A0–U+017F), with weights matched the way the served `@font-face` ranges do (100–499 Regular, 500–649 SemiBold, 650–900 Bold). Monospace families use 0.6 em; other families keep the average advance until their files are measured.
- Lines break the way `white-space: pre-wrap; overflow-wrap: anywhere` does in Chromium: after spaces, trailing spaces hang, a word longer than the box breaks per character, and letter spacing follows every character.
- The tables are generated by `scripts/fonts/gen-metrics.py` (fontTools and HarfBuzz, pinned in `scripts/fonts/requirements.txt`) into `packages/core/src/fontMetrics.ts` and `server/internal/core/fontmetrics_data.go`, about 83 KB each.
- `text-bounds.e2e.test.ts` compares `get_bounds` against the DOM for hug text at five size and weight pairs and for wrapping text: every case is within 0.5 px. Goldens were regenerated in the same PR. Width of a `hug` label, before and after:

| Text | Size/weight | Before (px) | After (px) |
|---|---|---|---|
| Button | 14/600 | 46.4 | 44.5 |
| Get started | 16/600 | 97.2 | 86.4 |
| Throw in a little spice | 24/700 | 304.7 | 247.7 |
| Settings | 13/400 | 57.4 | 50.1 |
| The quick brown fox jumps over the lazy dog | 16/400 | 379.8 | 339.8 |
| WAVY AVATAR | 20/700 | 121.4 | 146.4 |
| iiiiiiii | 16/400 | 70.7 | 31.0 |
| MMMMMMMM | 16/400 | 70.7 | 115.6 |

## Step 2b results (2026-11-30)

- The render request carries the `texts` table, and `paprika-render` embeds the three Inter faces, so the sidecar draws text like the GPU canvas.
- Without Chrome and with `paprika-render` found (next to `paprika` or through `PAPRIKA_RENDER`), the Go server builds the display list with the Go core and draws `render_screenshot` (both renderers), `/api/screenshot`, `compare_reference` and `fit_to_reference` through the sidecar. The result says `painter: "paprika-render"` and lists in `warnings` the nodes the sidecar does not draw yet, grouped by fallback rule. With Chrome present, Chrome still draws (decision 2). The `slim` image now has `render_screenshot`, and its smoke test checks it.
- Similarity of `paprika-render` against the current Chrome capture (the `visualdiff` measure, threshold 0.2), whole canvas at scale 1:

| Board | Similarity | What differs |
|---|---|---|
| `bezier.paprika.json` | 1.0000 | |
| `wasm-path-stroke.paprika.json` | 1.0000 | |
| `wasm-gpu-blank.paprika.json` | 1.0000 | |
| `brand.paprika.json` | 0.9999 | |
| `wasm-nested-borders.paprika.json` | 0.9999 | |
| `wasm-text.paprika.json` | 0.9998 | |
| `demo.paprika.json` | 0.9996 | |
| `wasm-fractional-path.paprika.json` | 0.9937 | an outline (rule `outline`) |
| `styles.paprika.json` | 0.9792 | gradients, filters, backdrop blur, stacked shadows, and the nodes drawn over them |
| `wasm-layers.paprika.json` | 0.8605 | dashed strokes and a Georgia label (rules `non-solid-stroke-style`, `text-font`), and the nodes drawn over them |

## Step 3a results (2026-11-30)

- The display list item grows from 25 to 32 numbers: the other three corner radii, the stroke position (inside, center, outside), the dash and gap lengths and a dotted flag. `displayList.ts` and `displaylist.go` write them; `crates/render` reads them for the WASM canvas (CPU and GPU) and for `paprika-render`.
- Frames, rectangles and ellipses with four different radii, a `dashed` or `dotted` stroke, or a `center` or `outside` stroke are now drawn by Rust instead of the DOM. Radii are scaled down as CSS does when they add up to more than a side, a centre or outside stroke follows the shape grown by half or all of its width, dashes are 3w on and 2.5w off with butt caps, and dots are round, one per 2w. A clipping frame with uneven corners clips its children to that shape, so they stay on the WASM canvas too.
- Rules removed: `uneven-corners`, `under-uneven-frame`, `non-solid-stroke-style`. What is left of them: `uneven-corner-shadow` (a shadow under uneven corners, until step 3 reaches shadows) and `stroke-position` only for a path whose stroke is not centred.
- New fixture `wasm-strokes.paprika.json` (uneven corners, dashed, dotted, outside and centre strokes, an outside ellipse, an uneven clipping frame): `paprika-render` scores 0.9973 against Chrome, and `TestSidecarMatchesChromium` keeps it at 0.99 or more. The other boards keep their step 2b scores; on `wasm-layers.paprika.json` the dashed nodes got a backdrop blur so the board still tests what it was made for, the DOM and WASM layer order.

## Step 3b results (2026-11-30)

- Two item kinds join the display list: `6`, an outer shadow on its own, and `7`, an inset shadow. Both carry the box geometry and one shadow in the usual fields; an inset item also carries the width of an inside stroke, because CSS draws inset shadows inside the border.
- A node's first outer shadow stays in its own item. The other outer shadows come before it, last first, as CSS stacks `box-shadow`. With inset shadows the node is split: its fill (and first outer shadow), then its inset shadows, last first, then its stroke. A clipping frame pushes its clip with the stroke item, so the children stay above the inset shadows.
- `crates/render` draws an inset shadow with vello's blurred rounded rectangle in inverted mode (`draw_blurred_rounded_rect_in` on the GPU, `fill_blurred_rounded_rect_in` on `vello_cpu`), clipped to the padding box.
- Rules: `several-shadows` is removed. `inner-shadow` now covers only nodes other than frames and rectangles (an ellipse's elliptical corners are not a rounded rectangle). `non-solid-shadow-color` checks every shadow instead of the first.
- New fixture `wasm-shadows.paprika.json` (three stacked shadows, inset shadows on a rect, a neumorphic frame with an inside stroke, an ellipse with two shadows, a card with outer and inset shadows, a clipping frame with an inset shadow and a child): `paprika-render` scores 1.0000 against Chrome, and `TestSidecarMatchesChromium` checks it. `styles.paprika.json` goes from 0.9792 to 0.9811; what is left there is gradients, filters and backdrop blur.

## Step 3c results (2026-11-30)

- The display list gets a fourth table, `gradients`, next to `paths` and `texts`: one line per gradient fill, `<type> <angle> <cx> <cy> <radius>`, then one `<offset> <r> <g> <b> <a>` group per stop, sorted by offset. The item grows to 33 numbers; field 32 is the gradient line plus one (0 for none). The render request (`gradients = 11` in `render.proto`) and the WASM `setScene` carry the table.
- `crates/render` builds the peniko gradient from the node box as CSS does: a linear gradient runs through the centre along the CSS angle over `|w sin a| + |h cos a|`; a radial one is an ellipse of `radius × w` by `radius × h` at `(cx, cy)`, drawn as a unit circle under a brush transform; a conic one starts at the CSS angle (0 at the top, clockwise), also through a brush transform. Colors interpolate in premultiplied sRGB, the CSS default, and a gradient replaces the fill as `background` does in the DOM.
- The `gradient` rule now covers only gradients on other nodes (paths, text) and gradients with a stop that is not a classic solid color.
- New fixture `wasm-gradients.paprika.json` (linear at 0, 90 and 135 degrees, radial off centre, conic from 30 degrees, a fade to transparent, a clipping card with a stroke and a shadow, a radial ellipse, a half-transparent node): `paprika-render` scores 1.0000 against Chrome, and `TestSidecarMatchesChromium` checks it. `styles.paprika.json` goes from 0.9811 to 0.9936; what is left there is filters and backdrop blur. A first version started the conic sweep at a negative angle, and `vello_cpu` padded part of the turn with one color; the `visualdiff` measure still gave 1.0000, so the board was also compared by eye and a Rust test now checks the turn.

## Step 3d results (2026-11-30)

- Outlines need no new item kind. When the node's stroke is inside (or absent), the outline is an `outside` stroke on the box grown by `offset`, with the corner radii grown the same way, drawn after the node (after a frame's children, as Chrome paints outlines). When the node's stroke is centred or outside, the DOM already uses the CSS outline for the stroke and writes the outline as a ring `box-shadow` (spread = width), so the display list adds it as one more outer shadow under the others.
- Colors: the display list now resolves every color the core parses (`oklch()`, `color(display-p3 …)`, `color(srgb …)`, `color-mix()`, the named colors it knows) to 8-bit sRGB with the same conversion as the contrast checks, clipping out-of-gamut channels. A color the core cannot parse (`hsl()`, other named colors) still falls back.
- Rules: `outline` now covers only paths; new `non-solid-outline-color`. The `non-solid-*` rules and `text-color` keep their ids but now mean "a color the core cannot resolve".
- New fixture `wasm-outlines.paprika.json` (solid, dashed with offset, an ellipse, a dotted outline on a clipping frame with uneven corners, a negative offset, text, Display P3, `color(srgb …)`, `color-mix()` in a fill and a shadow, an out-of-gamut `oklch()`, and an outline next to an outside stroke): `paprika-render` scores 1.0000 against Chrome, and sampled pixels match Chrome exactly, the out-of-gamut green included. `TestSidecarMatchesChromium` checks it.
- On the styles board the Aurora card, which sat above three DOM-blurred glows and so stayed on the DOM, now paints in WASM. Its text brings the known sub-pixel text gap with it (Chrome snaps text and box edges to device pixels, to be handled before step 4), so the DOM against WASM check of that board moves from under 0.5% to under 0.6% of pixels.
- Found on the way, left for step 4: Chrome snaps border and outline widths to device pixels (under 1 becomes 1, otherwise rounded down: 1.7 draws 1, 2.7 draws 2). The Rust renderer draws the exact width, which is why `wasm-fractional-path.paprika.json` stays at 0.9937 with its 0.3 px outline now drawn.

## Step 3e results (2026-11-30)

- Images are a new item kind (8). The node's fill, its first outer shadow and its inset shadows are drawn first, then the picture in the content box (inside an inside stroke, with the corner radii reduced by the stroke width), then the stroke and the outline, which is the order Chrome paints an `<img>`. The item carries the `fit` (`cover`, `contain`, `fill`) and the index of the picture in a new `images` table of sources; the renderer places the picture centred as `object-fit` does and clips it to the rounded content box.
- The display list only names the picture; the host decodes it. The Go server decodes the data URL (PNG, JPEG with its EXIF orientation, WebP, AVIF) and sends straight-alpha RGBA in a new `repeated Image images = 12` of the proto, within a 192 MiB budget per call. The browser decodes with `createImageBitmap` and hands the pixels to the WASM renderer once (`addImage`, `removeImage`, and the ids in `setScene`); until a picture is decoded, its node stays on the DOM, and a picture that cannot be decoded stays there for good.
- Sampling is bilinear (`ImageQuality::Medium`), which is closer to Chrome than bicubic on this board: 0.19% of pixels differ by more than 16 levels, against 0.32% with bicubic.
- New rule `image-source`: remote URLs (the server would have to fetch them, and the browser cannot read back a cross-origin picture), GIF (it may animate) and SVG stay on the DOM. Without Chromium, a picture that does not decode is reported as `image-decode` in `warnings`.
- New fixture `wasm-images.paprika.json` (the three fits, a round crop, a stroke with a shadow, a centred stroke with uneven corners through an asset, an inset shadow with an outline over a letterbox, a half-transparent PNG at 0.7 opacity, a rotated AVIF, a downscaled JPEG and an upscaled WebP): `paprika-render` scores 1.0000 against Chrome and the boards match by eye; the largest difference is in the upscaled pictures, where Chrome's filter keeps a little more of the source pixels. `TestSidecarMatchesChromium` checks it. The `images` scene of the GPU parity run now uses a PNG, so `pnpm test:gpu` covers the GPU path.
- Found on the way: a node the WASM layer painted kept its CSS `outline` in the DOM, so center and outside strokes and outlines were drawn twice; the DOM now drops it with the rest of the paint.
- The `hidden` option of the display list now applies to any node, not only text: the canvas uses it to keep an image whose picture is still decoding on the DOM.

## Step 3f results (2026-11-30)

- Numbers behind the decision: across the 20 documents of the repository there were 3 layer blurs and 3 backdrop blurs (one with `saturate`), all in test fixtures, and no color-matrix function. A prototype of `vello_cpu`'s gaussian filter layer against Chrome's `filter: blur()` at 4, 8 and 16 px differed by at most 5 levels out of 255.
- A node with `filter.blur` opens a filter layer (new item kind 9, the standard deviation in field 19) before its paint and closes it (kind 3, as a clip) after its children and outline, so the blur covers the subtree as CSS does. `vello_cpu` draws it, so `paprika-render` and the CPU canvas blur. vello on WebGPU has no filters: the canvas builds the display list with `blur: false` there, and blurred nodes stay on the DOM.
- The `filter` rule now covers only the color-matrix functions. A painted node keeps its CSS `filter` in the DOM, where its own paint is transparent, so children the DOM still paints are blurred by it.
- New fixture `wasm-filters.paprika.json` (a rounded rect, an ellipse, a clipping card with a stroke, a shadow and children, an image, text, and a half-transparent blurred node over a sharp one): `paprika-render` scores 1.0000 against Chrome, 0.23% of pixels differ by more than 16 levels at scale 2, and the boards match by eye. `TestSidecarMatchesChromium` checks it.

## Step 3g results (2026-11-30)

- A frame, rectangle or image with `backdropFilter.blur` gets a backdrop item (new kind 10: the node's box and corners, the standard deviation in field 19) before its own paint. `vello_cpu` has no backdrop filter, so the CPU renderer paints, into a separate pixmap the size of the node's box on the device, every item that comes before it, then draws that pixmap back clipped to the node's shape, inside a blur filter layer, with the pixmap mirrored past its edges. Chrome samples the backdrop the same way (mirror edge mode inside the element's box), and that edge is what makes the blur match.
- Ellipses and paths with a backdrop filter, and backdrop filters with color functions (`saturate` and the like), stay on the DOM. On WebGPU, which has no filters, frosted nodes stay on the DOM too. A painted node drops its CSS `backdrop-filter` in the DOM, so the canvas is not blurred twice. A DOM node with a backdrop filter now counts as covering what lies under it, so nothing that comes after it is painted below it.
- Fixtures that used `backdropFilter: { blur: 2 }` only to force a node onto the DOM (`wasm-layers.paprika.json` and the paint order tests) now use `saturate`.
- New fixture `wasm-backdrop.paprika.json` (a frosted clipping card with a stroke and text over stripes and a disc, a pane over text, a half-transparent pane, and a pane cut by its parent's clip): `paprika-render` scores 1.0000 against Chrome, 0.24% of pixels differ by more than 16 levels at scale 2, and the boards match by eye. `TestSidecarMatchesChromium` checks it.
- Cost: the board renders in 25 ms at scale 2 (1320×720), against 15 ms for the layer blur board, because each of its four backdrops paints what lies behind it again, but only inside its own box.

## Text on the pixel grid (2026-11-30)

- Measured on 132 Inter text nodes (96 with one line, 36 with two or three; sizes 11 to 32, line heights 1.2 to 1.6, tops at quarter and tenth pixels; the one-line nodes at scales 1 and 2), Chromium places a baseline at: the line's top, plus the half leading floored, plus the ascent, where ascent and descent are each rounded to whole pixels and the line height is truncated to 1/64 px (a LayoutUnit), all on the device grid (at scale 2 the metrics round at twice the size); the glyphs are then drawn on a whole device row.
- `textGlyphRun` (both cores) now computes baselines that way, with a `deviceScale` option (`DeviceScale` in Go): the canvas passes `devicePixelRatio`, the server passes the screenshot scale. The Rust renderer rounds each glyph's device baseline to a whole row when the text is not rotated or skewed, on the CPU and on the GPU.
- Result: every baseline measured lands on Chromium's row (before, about a third were one row lower). Pixels off by more than 16 levels against Chromium: `wasm-text` 1.39% to 0.94% at scale 1 and 0.92% to 0.58% at scale 2, `brand` 1.75% to 1.42% and 1.69% to 1.57%, `styles` 4.68% to 4.50% and 4.57% to 4.20%. On the canvas, the styles board's DOM against WASM check goes from 0.52% to 0.49%. What is left is mostly box edges, which Chromium also snaps to device pixels: the next step.

## Boxes on the pixel grid (2026-11-30)

- Chromium snaps a box to device pixels before painting it (each edge rounded, so the width is the difference of the rounded edges) and rounds border and outline widths down to whole device pixels, at least one. It does this in the element's own coordinates, before any CSS transform: on the canvas the world is a transformed element, so snapping after the view transform (a first try, in the Rust renderer) made the canvas worse, 1.9% of pixels off against the DOM on the button board instead of under 0.5%.
- Both cores now do it while building the display list, on the `deviceScale` grid (renamed from `textScale`; `DeviceScale` in Go): frames, rectangles, ellipses, images, the text box paint, shadows, backdrops and outlines get the snapped box, and inside strokes, outside and center strokes (drawn by CSS as outlines) and outlines get the snapped width. Paths, whose SVG strokes Chromium does not snap, and text glyphs keep their exact positions.
- Pixels off by more than 16 levels against Chromium (scale 1 / scale 2): `brand` 1.42% to 1.05% / 1.57% to 0.98%, `demo` 0.72% to 0.50% / 0.39% to 0.28%, `styles` 4.50% to 4.38% / 4.20% to 4.15%; the boards on whole pixels are unchanged. On the canvas, the styles board's DOM against WASM check goes from 0.49% to 0.46%. What is left on `styles` is mostly the glass card, whose backdrop filter has `saturate` and so is not drawn without Chrome, and dash phases on dashed and dotted strokes, which Chromium spreads along each side.

## Color filters without Chrome (2026-12-01)

- As decided for filters, the sidecar now draws a node whose `filter` or `backdropFilter` has color-matrix functions (saturate, grayscale, brightness, sepia, invert, hue-rotate): the blur is kept and the color functions are left out. `warnings` names those nodes in their own line ("color filters … are drawn without their effect on …"), apart from the nodes it does not draw.
- The Go core has a `Standalone` display list option for this, used only by the sidecar. A screenshot without Chrome has no DOM, so a node that cannot be drawn is skipped without sending the nodes over it to a DOM that does not exist: they are drawn in their order. The WASM canvas keeps the rules unchanged, with color filters on the DOM.
- A backdrop filter on an ellipse or a path is still not drawn.
- Pixels off by more than 16 levels against Chromium on `styles`: 4.38% to 3.77% at scale 1, 4.15% to 3.52% at scale 2 (the glass card is now drawn, without its `saturate`). The fixture boards stay at 0.997 or more.

## Page gradient without Chrome (2026-12-01)

- A page whose background is a gradient was drawn white by the sidecar, with a warning. The Go core now takes the page as a `Backdrop` display list option and emits it first as a rectangle over the screenshot area, filled with the page gradient. Chrome lays the gradient of the `body` background over the same area, so the two match: 1.000 on linear, radial and conic page gradients at scales 1 and 2.
- A page gradient with a stop color the core cannot resolve to sRGB is still drawn white, with the warning.

## Step 4 results (2026-12-01)

- The gate (decision 2) passes: every board in `packages/e2e/fixtures` (17, the styles board among them) scores 0.997 or more against the Chrome capture at scales 1 and 2. The lowest are `wasm-strokes` (0.9973 / 0.9982, dash phase), `brand` (0.9996) and `wasm-text` (0.9995 at scale 2).
- The maintainer chose (2026-12-01) to switch everything at once rather than keep Chrome in the image until the sidecar draws other fonts. So `paprika-render` draws whenever it is there: `render_screenshot` (both renderers), `/api/screenshot`, the raster `export_image` formats, `compare_reference` and `fit_to_reference`.
- With a Chromium also present (running from source), a screenshot whose scene has anything the sidecar does not draw (any warning) goes to Chromium, and `renderer: "wasm"` still captures the real canvas there. `PAPRIKA_PAINTER=chromium` sends every screenshot to Chromium.
- One image (decision 5): distroless `static`, with `paprika`, `paprika-render`, `paprika-sync`, the web app and the health check client. The Chrome download, the Ubuntu `rootfs` stage, its fonts and `tini` are gone. `--target slim` builds the same image; `runtime` stays the default name. The smoke test checks that `render_screenshot` is drawn by `paprika-render` with no warning, and that `export_image` answers.
- `fit_to_reference` reports `iou.rendered`; `iou.chromium` is the same pair, kept for one release (decision 4).
- Known loss, accepted: text outside Inter (another family, or scripts Inter does not cover) is left out of screenshots in the image, with a warning, and Google Fonts are not fetched there. Follow-up: PAP-A-122. `import_html {computed: true}` needs a Chromium the user installs (decision 3).

## Consequences

- Paprika needs no browser on the server. The image loses Chrome, `--no-sandbox`, the system fonts and the memory reserved for Chrome.
- The GPU canvas gains text and the remaining CSS-only features over time, so the DOM fallback shrinks.
- Text boxes change size once, when real measurement lands. That is a visible change for existing documents, called out in the CHANGELOG.
- The Go export compositor (PAP-A-100) remains for SVG-layer export and PDF until the Rust renderer covers effects, then it is removed or kept only for PDF.
- More Rust code (text, effects), a second binary in the image, a process for the Go server to supervise, and gRPC (`grpc-go`, `tonic`, `prost`) plus a `.proto` contract with generated code in both languages. Without the binary (a plain `go build`), the server keeps today's fallbacks.
