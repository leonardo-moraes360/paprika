🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0012-render-no-servidor-sem-chromium.md)

# ADR 0012: Server rendering without Chromium

| Field | Value |
|---|---|
| Status | Accepted (maintainer's choice, 2026-11-30: option C) |
| Date | 2026-11-30 |
| Code | `crates/render`, `server/internal/server` (`screenshot.go`, `screenshot_canvas.go`, `webfonts.go`, `comparereference.go`, `fittoreference.go`, `mcp.go`), `server/internal/export`, `server/internal/core/layout.go`, `packages/core/src/displayList.ts`, `Dockerfile` |
| Backlog | PAP-A-089 "Remove Chromium from the image" (P2; the maintainer decided on 2026-11-27 that Chromium leaves the image) |

## Context

The `runtime` image ships Chrome headless shell (159.0.8154.6) and drives it with chromedp. Chrome accounts for most of the image size and forces `--no-sandbox`, the `ldd` closure in the `Dockerfile`, system fonts, and extra memory headroom in `memlimit.go`. The `slim` image omits Chrome and therefore lacks `render_screenshot`.

Measured on `main` `9cfe62e`, Chrome handles seven server features:

| Use | Where | Without Chrome today |
|---|---|---|
| `render_screenshot` (DOM) | `mcp.go`, `Chrome.ScreenshotMode` | Tool missing |
| `render_screenshot {renderer: "wasm"}` | `screenshot_canvas.go`: Chrome loads the canvas page and reads the WASM layer | Tool missing |
| `GET /api/screenshot` and the PNG archive | `http.go` | 404 |
| `compare_reference` | `comparereference.go` | Fails |
| `fit_to_reference`, the "Chromium" IoU that decides whether to write | `fittoreference.go` | Fails |
| `export_image` raster (PNG, JPEG, WebP, AVIF) | `mcp.go` | Falls back to the Go compositor with a warning (PAP-A-100) |
| `import_html {computed: true}` | `Chrome.ComputedHTML` | Fails with instructions on how to install Chromium |

### Existing renderers without Chrome

Two renderers already run without Chrome, and both fall short of full screenshots:

- Rust (`crates/render`, ADR 0002) uses vello on WebGPU and `vello_cpu`, compiled to WASM in about 1,100 lines. It paints frames, rectangles, ellipses, and paths only. `WASM_FALLBACK_RULES` in `displayList.ts` lists 20 reasons a node falls back to the DOM: text, images, groups, connectors, and shapes; uneven corners; oval and path contours; gradients; non-sRGB colors; outlines; filters and backdrop filters; multiple shadows, inset shadows, and path shadows; dashed strokes; outside or centered strokes. The display list exists in TypeScript only.
- Go (`server/internal/export`) uses oksvg and rasterx with layered effects from PAP-A-100 (shadows, filters, backdrop). Its known gaps are no even-odd fill, no `<image>`, and text drawn with `x/image` and the three embedded Inter weights, without shaping or fallback fonts.

### Text layout and measurement

Browsers lay out text using real font metrics. The Paprika cores estimate it: `MeasureText` in `layout.go` and `layout.ts` uses an average advance of `0.552 × fontSize`. Every `hug` frame around a label is sized by that estimate everywhere outside the DOM.

A browserless server renderer must shape text with real fonts and wrap lines the way Chromium does. Otherwise both the glyphs and every text-sized box shift.

## Options

| | A. Grow the Go compositor | B. Rust paints, hosted in Go through wazero | C. Rust paints, as a native sidecar (chosen) |
|---|---|---|---|
| Painter on the server | `server/internal/export` (oksvg/rasterx) | `crates/render` compiled to WASM (`vello_cpu`), run by wazero inside the Go binary | `crates/render` built native, a second process next to `paprika` (the way `paprika-sync` runs) |
| Text | `go-text/typesetting` (HarfBuzz port) in Go | `parley` + `skrifa` in Rust, the same code the canvas WASM layer would use | Same as B |
| Parity with the canvas | Two painters, Go on the server and Rust in the browser, kept equal by hand. Parity between the DOM and the GPU is already a recurring issue | One painter for the GPU canvas and the server. Every gap closed for screenshots also closes on the canvas (text leaves `non-shape`) | Same as B |
| Display list | Not needed (works from the SVG) | Ported to Go, or computed by the TS core and sent along. Proposed: a Go port with golden tests against `displayList.ts` | Same as B |
| Image and process | One static binary, as today | One static binary; the `.wasm` is embedded | Two binaries; the slim image grows by the Rust binary |
| Speed (to measure) | Fast for paths, slow for blur | wazero compiles to native code on amd64 and arm64; expected 2 to 4× slower than native. Not measured yet | Native |
| Risk | oksvg is not maintained; even-odd and `<image>` need a new rasterizer | wazero has no SIMD auto-vectorization, so large boards may be slow | Process supervision, a protocol, and a second build target to ship |

### Choice

The initial recommendation was option B; the maintainer chose option C on 2026-11-30.

Options B and C share one painter, so fixing a rendering gap once covers both the server and the GPU canvas. Option C runs natively with no WASM runtime between Go and Rust and no speed spike to validate, at the cost of a second binary and process supervision. The sidecar follows `paprika-sync` (ADR 0004): the same crate layout, the same Go supervisor pattern, and the same build stage in the `Dockerfile`.

## Decisions common to every option

1. Real text measurement lands in both cores. `MeasureText` uses shaped advances from the actual font files (embedded Inter plus the Google Fonts cache from PAP-A-088), falling back to average advance for unavailable faces. Because this changes `hug` sizes and `get_bounds` for text, goldens are regenerated once in a dedicated PR with a before/after table.
2. A parity gate runs before Chrome leaves. For every board in `packages/e2e/fixtures` and the style board, the new renderer must score at least 0.99 similarity against the Chrome capture (the `visualdiff` measure from PAP-A-100). Until every board passes, Chrome stays the default whenever it is installed, and the new renderer runs in `slim`.
3. `import_html {computed: true}` works only when `PAPRIKA_CHROMIUM` points to a user-installed browser. Chrome leaves the image, and the error explains how to install one. Writing a custom CSS cascade is out of scope.
4. `render_screenshot {renderer}` keeps `dom` and `wasm` as parameter values. Without Chrome, both run on the server renderer, and the response states which painter drew the image. `fit_to_reference` renames its `chromium` IoU field to `rendered` and keeps `chromium` as an alias for one release.
5. Once the parity gate passes, `runtime` and `slim` merge into one image containing Go, `paprika-sync`, `paprika-render`, and the web assets, with no Chrome and no system fonts. Cold builds drop the Chrome download and the `ldd` stage.

## Steps (option C)

### Step 0: Sidecar skeleton (done 2026-11-30)

Build a native `paprika-render` binary from `crates/render` (a `bin` target behind the `server` feature that paints with `vello_cpu`), started on demand by a Go supervisor in `server/internal/render`.

By maintainer decision (2026-11-30), the supervisor talks to the sidecar over an internal gRPC API (`tonic` in Rust, `grpc-go` in Go) on a Unix socket created in a private directory. It never binds TCP, so nothing listens on the network. The `proto/render/v1/render.proto` contract defines:

- `RenderService.Render(RenderRequest{items, paths, width, height, tx, ty, zoom, background, format}) → RenderResponse{data, width, height, format, warnings}`
- The standard gRPC health service

The supervisor enforces a per-call deadline, restarts the process on crash, and reads `PAPRIKA_RENDER` to locate the binary. CI builds it and copies it into both images. Results appear in "Step 0 results" below.

### Step 1: Text in Rust (1a and 1b done 2026-11-30)

The plan was to add `parley` and `skrifa` with embedded fonts, move text nodes and shape text onto the WASM canvas (narrowing `non-shape`), and update core `MeasureText` to use real advances (decision 1).

- Step 1a (done 2026-11-30): real text measurement landed in both cores (see "Step 1a results").
- Step 1b (done 2026-11-30): the WASM canvas draws plain Inter text. The core computes layout (lines, glyph positions, and baselines from Inter `hhea` metrics) and passes glyph runs in a `texts` table next to `paths`. Rust maps code points to glyphs with `skrifa` and fills outlines with vello (GPU) or `vello_cpu`, without hinting. Because layout stays in the core, `parley` is unnecessary for Latin text and will return only if complex scripts need shaping. Text with rich runs, links, other families, or non-solid colors stays on the DOM (`text-runs`, `text-link`, `text-font`, `text-color`).

### Step 2: Display list in Go (2a and 2b done 2026-11-30)

Port the display list builder to Go with golden tests against `displayList.ts`, wire the Go server to `paprika-render`, and enable `render_screenshot` in `slim`.

- Step 2a (done 2026-11-30): `server/internal/core/displaylist.go` produces the same display list as `displayList.ts` (items, path table, text glyph runs, painted sets, and fallback rules), checked item by item against TypeScript output on the golden documents and every board in `packages/e2e/fixtures`.
- Step 2b (done 2026-11-30): server integration and initial parity baseline (see "Step 2b results").

### Step 3: Close fallback rules (3a through 3g done 2026-11-30)

Close fallback rules in the order they appear on fixture boards: images, gradients, uneven corners and contours, dashed strokes and stroke positions, multiple and inset shadows, filters and backdrop blur, outlines, and non-sRGB colors. Removing a rule improves both the server sidecar and the GPU canvas.

| Sub-step | Scope | Completed |
|---|---|---|
| 3a | Uneven corners, dashed/dotted strokes, stroke positions | 2026-11-30 |
| 3b | Multiple outer shadows and inset shadows | 2026-11-30 |
| 3c | Linear, radial, and conic gradients | 2026-11-30 |
| 3d | Outlines and extended CSS color parsing | 2026-11-30 |
| 3e | Raster images | 2026-11-30 |
| 3f | Layer blur | 2026-11-30 |
| 3g | Backdrop blur | 2026-11-30 |

For filters, the maintainer reviewed the repository usage counts on 2026-11-30 and decided that Rust should draw layer blur (3f) and backdrop blur (3g). Color-matrix functions (`saturate`, `grayscale`, `brightness`, `sepia`, `invert`, `hue-rotate`), unused in every repository document, stay on the DOM and render without their color effect, with a warning, once Chrome leaves.

### Step 4: Gate and switch (done 2026-12-01)

Run the parity report (decision 2), switch the default renderer to `paprika-render`, remove Chrome from the Docker image, and merge `runtime` and `slim` (decision 5). Results appear in "Step 4 results" below.

## Step 0 results (2026-11-30)

The release `paprika-render` binary is 3.1 MB (glibc, not stripped further). Its `items` buffer uses the same flat `Float32Array` (25 floats per item) and path table as the canvas WASM layer, so the sidecar paints the same shapes as the GPU canvas, with no text yet.

The Go client in `server/internal/render` starts the sidecar on first use, waits for the gRPC health check (about 20 ms), and reuses the process. Calls default to a 60 s deadline unless the caller sets one. If the sidecar crashes, the client restarts it once and retries the call. Closing the client closes the sidecar's stdin, which causes it to exit and remove its socket.

Median latency of 7 `Render` calls to PNG over the Unix socket (display list from `packages/core`, 4 vCPU container, no GPU):

| Board | Items | Size at scale 1 | Scale 1 | Scale 2 |
|---|---|---|---|---|
| `brand.paprika.json` | 326 | 1120×2240 | 13 ms | 76 ms |
| `demo.paprika.json` | 17 | 780×760 | 3 ms | 11 ms |
| `styles.paprika.json` | 84 | 1056×1000 | 4 ms | 17 ms |

## Step 1a results (2026-11-30)

`MeasureText` in both cores (`packages/core/src/textMetrics.ts` and `server/internal/core/textmetrics.go`) uses per-character advances and kerning from the three embedded Inter font files for Latin text (`U+0020` to `U+007E` and `U+00A0` to `U+017F`). Weights map to the served `@font-face` ranges: 100 to 499 Regular, 500 to 649 SemiBold, and 650 to 900 Bold. Monospace families use 0.6 em; other families keep the average advance until their font files are measured.

Line breaking matches Chromium's `white-space: pre-wrap; overflow-wrap: anywhere`: lines break after spaces, trailing spaces hang, words wider than the box break per character, and letter spacing follows every character.

`scripts/fonts/gen-metrics.py` (using fontTools and HarfBuzz, pinned in `scripts/fonts/requirements.txt`) generates `packages/core/src/fontMetrics.ts` and `server/internal/core/fontmetrics_data.go`, at about 83 KB each.

`text-bounds.e2e.test.ts` compares `get_bounds` against the DOM for `hug` text across five size and weight pairs and for wrapping text. Every case lands within 0.5 px. Goldens were regenerated in the same PR.

Width of a `hug` label before and after real measurement:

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

The render request carries the `texts` table, and `paprika-render` embeds the three Inter faces to draw text the same way as the GPU canvas.

When Chrome is absent and `paprika-render` is available (next to `paprika` or via `PAPRIKA_RENDER`), the Go server builds the display list with the Go core and renders `render_screenshot` (both renderers), `/api/screenshot`, `compare_reference`, and `fit_to_reference` through the sidecar. Responses report `painter: "paprika-render"` and list undrawn nodes in `warnings`, grouped by fallback rule. When Chrome is installed, Chrome still draws (decision 2). The `slim` image now includes `render_screenshot`, verified by its smoke test.

Similarity of `paprika-render` against the Chrome capture (`visualdiff`, threshold 0.2, whole canvas at scale 1):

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

The display list item grows from 25 to 32 floats to include the other three corner radii, stroke position (inside, center, outside), dash and gap lengths, and a dotted flag. `displayList.ts` and `displaylist.go` write these fields, and `crates/render` reads them for the WASM canvas (CPU and GPU) and `paprika-render`.

Rust now draws frames, rectangles, and ellipses with four distinct corner radii, `dashed` or `dotted` strokes, or `center` and `outside` strokes:

- Corner radii scale down as in CSS when adjacent radii exceed a side.
- Center and outside strokes follow the shape expanded by half or all of the stroke width.
- Dashes are 3w on and 2.5w off with butt caps; dots are round, one per 2w.
- Clipping frames with uneven corners clip their children to that shape so those children stay on the WASM canvas.

Fallback rules removed: `uneven-corners`, `under-uneven-frame`, and `non-solid-stroke-style`. Remaining rules from this group: `uneven-corner-shadow` (until shadows land in step 3) and `stroke-position` (only for paths with non-centered strokes).

A new fixture, `wasm-strokes.paprika.json`, covers uneven corners, dashed and dotted strokes, outside and center strokes, an outside ellipse, and an uneven clipping frame. `paprika-render` scores 0.9973 against Chrome, and `TestSidecarMatchesChromium` keeps it at 0.99 or above. Other boards keep their step 2b scores. On `wasm-layers.paprika.json`, the dashed nodes received a backdrop blur so the board continues testing DOM and WASM layer order.

## Step 3b results (2026-11-30)

Two item kinds join the display list: `6` (a standalone outer shadow) and `7` (an inset shadow). Both carry box geometry and one shadow in the standard fields. Inset items also carry the inside stroke width because CSS paints inset shadows inside the border.

Shadow ordering matches CSS `box-shadow`:

- A node's first outer shadow stays on its own item; extra outer shadows come before it, last first.
- Nodes with inset shadows split into fill (with the first outer shadow), inset shadows (last first), and stroke.
- Clipping frames push their clip with the stroke item so children paint above the inset shadows.

`crates/render` draws inset shadows with vello's inverted blurred rounded rectangle (`draw_blurred_rounded_rect_in` on GPU, `fill_blurred_rounded_rect_in` on `vello_cpu`), clipped to the padding box.

Rule changes: `several-shadows` is removed, `inner-shadow` now applies only to nodes other than frames and rectangles (an ellipse's corners are not a rounded rectangle), and `non-solid-shadow-color` checks every shadow (previously only the first).

A new fixture, `wasm-shadows.paprika.json`, tests three stacked shadows, inset shadows on a rectangle, a neumorphic frame with an inside stroke, an ellipse with two shadows, a card with outer and inset shadows, and a clipping frame with an inset shadow and child. `paprika-render` scores 1.0000 against Chrome, verified by `TestSidecarMatchesChromium`. `styles.paprika.json` improves from 0.9792 to 0.9811, leaving gradients, filters, and backdrop blur.

## Step 3c results (2026-11-30)

The display list adds a fourth table, `gradients`, alongside `paths` and `texts`. Each gradient fill takes one line (`<type> <angle> <cx> <cy> <radius>`) followed by `<offset> <r> <g> <b> <a>` stop groups sorted by offset. Items grow to 33 floats, with field 32 holding the 1-based gradient line index (0 for none). The render request (`gradients = 11` in `render.proto`) and WASM `setScene` pass the table.

`crates/render` builds peniko gradients from the node box following CSS rules:

- Linear gradients run through the center along the CSS angle over `|w sin a| + |h cos a|`.
- Radial gradients form an ellipse of `radius × w` by `radius × h` at `(cx, cy)`, drawn as a unit circle under a brush transform.
- Conic gradients start at the CSS angle (0 at the top, clockwise) under a brush transform.
- Colors interpolate in premultiplied sRGB (the CSS default), and the gradient replaces the fill just as `background` does in the DOM.

The `gradient` fallback rule now covers only gradients on other node types (paths, text) and gradients with a stop outside classic solid colors.

A new fixture, `wasm-gradients.paprika.json`, tests linear gradients at 0, 90, and 135 degrees, an off-center radial gradient, a conic gradient from 30 degrees, a fade to transparent, a clipping card with stroke and shadow, a radial ellipse, and a half-transparent node. `paprika-render` scores 1.0000 against Chrome, checked by `TestSidecarMatchesChromium`. `styles.paprika.json` improves from 0.9811 to 0.9936, leaving filters and backdrop blur.

During testing, an early version started the conic sweep at a negative angle, causing `vello_cpu` to pad part of the turn with one color. `visualdiff` still reported 1.0000, so visual inspection caught the bug and a Rust test now checks the full turn.

## Step 3d results (2026-11-30)

Outlines require no new item kind. When a node's stroke is inside or absent, the outline is emitted as an `outside` stroke on the box expanded by `offset` (with corner radii expanded equally), drawn after the node and any frame children to match Chrome. When a node's stroke is centered or outside, the DOM already uses CSS `outline` for the stroke and draws the outline as a ring `box-shadow` (spread equal to width), so the display list emits it as an extra outer shadow beneath the others.

The display list now resolves every color the core can parse (`oklch()`, `color(display-p3 …)`, `color(srgb …)`, `color-mix()`, and known named colors) to 8-bit sRGB using the same conversion as contrast checks, clipping out-of-gamut channels. Unparsed colors (`hsl()` and other named colors) still fall back.

Rule changes: `outline` now applies only to paths, and `non-solid-outline-color` is added. The `non-solid-*` rules and `text-color` keep their IDs, now meaning a color the core cannot resolve.

A new fixture, `wasm-outlines.paprika.json`, tests solid outlines, dashed outlines with offset, an ellipse, a dotted outline on a clipping frame with uneven corners, a negative offset, text, Display P3, `color(srgb …)`, `color-mix()` in a fill and shadow, an out-of-gamut `oklch()`, and an outline next to an outside stroke. `paprika-render` scores 1.0000 against Chrome, and sampled pixels match Chrome exactly, including the out-of-gamut green. `TestSidecarMatchesChromium` verifies it.

Finding deferred to step 4: Chrome snaps border and outline widths to device pixels (values below 1 become 1; higher values round down, so 1.7 draws 1 and 2.7 draws 2). Rust draws exact widths, so `wasm-fractional-path.paprika.json` remains at 0.9937 with its 0.3 px outline now drawn.

## Step 3e results (2026-11-30)

Images use a new item kind (`8`). Paint order matches Chrome's `<img>`: node fill, first outer shadow, inset shadows, the image inside the content box (inside any inside stroke, with corner radii reduced by the stroke width), then the stroke and outline. The item carries `fit` (`cover`, `contain`, `fill`) and an index into a new `images` source table. The renderer centers the image per `object-fit` and clips it to the rounded content box.

The display list names the image while the host handles decoding:

- The Go server decodes data URLs (PNG, JPEG with EXIF orientation, WebP, AVIF) and sends straight-alpha RGBA in `repeated Image images = 12` of the proto, within a 192 MiB budget per call.
- The browser decodes via `createImageBitmap` and uploads pixels to the WASM renderer once (`addImage`, `removeImage`, and IDs in `setScene`). Nodes stay on the DOM until decoded, and undecodable images remain there permanently.

Bilinear sampling (`ImageQuality::Medium`) matches Chrome more closely than bicubic on this board: 0.19% of pixels differ by more than 16 levels, compared with 0.32% for bicubic.

A new rule, `image-source`, keeps remote URLs (which the server would have to fetch and the browser cannot read back cross-origin), GIFs (which may animate), and SVGs on the DOM. Without Chromium, undecodable images appear as `image-decode` in `warnings`.

A new fixture, `wasm-images.paprika.json`, tests all three fits, a round crop, a stroke with a shadow, a centered stroke with uneven corners from an asset, an inset shadow with an outline over a letterbox, a half-transparent PNG at 0.7 opacity, a rotated AVIF, a downscaled JPEG, and an upscaled WebP. `paprika-render` scores 1.0000 against Chrome and matches visually; the largest difference appears in upscaled images, where Chrome's filter retains slightly more source pixels. `TestSidecarMatchesChromium` checks it, and the GPU parity `images` scene now uses a PNG so `pnpm test:gpu` covers the GPU path.

Two side fixes landed alongside image support:

- WASM-painted nodes previously kept their CSS `outline` in the DOM, causing center strokes, outside strokes, and outlines to draw twice; the DOM now drops `outline` with the rest of the paint.
- The display list `hidden` option now applies to any node type (previously text only), letting the canvas keep images on the DOM while they decode.

## Step 3f results (2026-11-30)

An audit of the 20 repository documents found 3 layer blurs and 3 backdrop blurs (one with `saturate`), all in test fixtures, and no color-matrix functions. A prototype comparing `vello_cpu`'s Gaussian filter layer against Chrome's `filter: blur()` at 4, 8, and 16 px differed by at most 5 levels out of 255.

A node with `filter.blur` opens a filter layer (item kind `9`, standard deviation in field 19) before painting and closes it (kind `3`, like a clip) after its children and outline, so the blur covers the whole subtree as in CSS. `vello_cpu` paints it for both `paprika-render` and the CPU canvas. Because vello on WebGPU lacks filters, the WebGPU canvas builds the display list with `blur: false` and leaves blurred nodes on the DOM.

The `filter` rule now covers color-matrix functions only. A painted node keeps its CSS `filter` in the DOM (where its own paint is transparent) so any DOM-painted children are still blurred by it.

A new fixture, `wasm-filters.paprika.json`, tests a rounded rectangle, an ellipse, a clipping card with stroke, shadow, and children, an image, text, and a half-transparent blurred node over a sharp one. `paprika-render` scores 1.0000 against Chrome, 0.23% of pixels differ by more than 16 levels at scale 2, and the boards match visually. `TestSidecarMatchesChromium` verifies it.

On the styles board, the Aurora card sat above three DOM-blurred glows and therefore stayed on the DOM; with layer blur in Rust, it now paints in WASM. Its text brings the known sub-pixel text gap (Chrome snaps text and box edges to device pixels, addressed before step 4), shifting the board's DOM-vs-WASM diff from under 0.5% to under 0.6% of pixels.

## Step 3g results (2026-11-30)

A frame, rectangle, or image with `backdropFilter.blur` emits a backdrop item (item kind `10`, carrying box geometry, corners, and standard deviation in field 19) before its paint. Because `vello_cpu` has no built-in backdrop filter, the CPU renderer paints all preceding items into a separate device-sized pixmap for the node's box, then draws that pixmap back clipped to the node's shape inside a blur filter layer with mirrored edges. Chrome samples backdrops the same way (mirror edge mode inside the element's box), which makes the blur edges match.

Limits and DOM interactions:

- Ellipses and paths with a backdrop filter, plus backdrop filters with color functions (`saturate` and similar), stay on the DOM.
- On WebGPU, which has no filters, frosted nodes also stay on the DOM.
- A painted node drops its CSS `backdrop-filter` in the DOM so the canvas is not blurred twice.
- A DOM node with a backdrop filter now counts as covering what lies beneath it, so nothing that follows is painted under it.
- Fixtures that used `backdropFilter: { blur: 2 }` solely to force a node onto the DOM (`wasm-layers.paprika.json` and the paint order tests) now use `saturate`.

A new fixture, `wasm-backdrop.paprika.json`, tests a frosted clipping card with stroke and text over stripes and a disc, a pane over text, a half-transparent pane, and a pane cut by its parent's clip. `paprika-render` scores 1.0000 against Chrome, 0.24% of pixels differ by more than 16 levels at scale 2, and the boards match visually. `TestSidecarMatchesChromium` verifies it.

At scale 2 (1320×720), the backdrop board renders in 25 ms, compared with 15 ms for the layer blur board, because each of its four backdrops repaints what lies behind it within its own box.

## Text on the pixel grid (2026-11-30)

Measurements across 132 Inter text nodes (96 single-line, 36 with two or three lines; sizes 11 to 32; line heights 1.2 to 1.6; tops at quarter and tenth pixels; single-line nodes at scales 1 and 2) showed how Chromium places baselines: line top plus floored half-leading plus ascent, where ascent and descent each round to whole pixels and line height truncates to 1/64 px (one LayoutUnit), all on the device grid (at scale 2, metrics round at twice the size). Glyphs then draw on a whole device row.

`textGlyphRun` in both cores now computes baselines this way using a `deviceScale` option (`DeviceScale` in Go): the canvas passes `devicePixelRatio` and the server passes the screenshot scale. The Rust renderer rounds each glyph's device baseline to a whole row on both CPU and GPU when text is unrotated and unskewed.

Every measured baseline now lands on Chromium's row (previously about a third landed one row lower). Pixels differing by more than 16 levels against Chromium:

| Board | Scale 1 (before → after) | Scale 2 (before → after) |
|---|---|---|
| `wasm-text` | 1.39% → 0.94% | 0.92% → 0.58% |
| `brand` | 1.75% → 1.42% | 1.69% → 1.57% |
| `styles` | 4.68% → 4.50% | 4.57% → 4.20% |

On the canvas, the styles board's DOM-vs-WASM diff drops from 0.52% to 0.49%. Most of the remaining difference comes from box edges, which Chromium also snaps to device pixels.

## Boxes on the pixel grid (2026-11-30)

Chromium snaps a box to device pixels before painting (rounding each edge so width is the difference of rounded edges) and floors border and outline widths to whole device pixels, with a minimum of 1. It performs this snapping in the element's own coordinates before any CSS transform. Because the canvas world is a transformed element, an earlier attempt to snap after the view transform in Rust made the canvas worse: 1.9% of pixels differed from the DOM on the button board, up from under 0.5%.

Both cores now snap boxes while building the display list on the `deviceScale` grid (renamed from `textScale`; `DeviceScale` in Go). Frames, rectangles, ellipses, images, text box paints, shadows, backdrops, and outlines receive snapped boxes; inside strokes, outside and center strokes (drawn by CSS as outlines), and outlines receive snapped widths. Paths (whose SVG strokes Chromium does not snap) and text glyphs keep exact positions.

Pixels differing by more than 16 levels against Chromium (boards on whole pixels did not change):

| Board | Scale 1 (before → after) | Scale 2 (before → after) |
|---|---|---|
| `brand` | 1.42% → 1.05% | 1.57% → 0.98% |
| `demo` | 0.72% → 0.50% | 0.39% → 0.28% |
| `styles` | 4.50% → 4.38% | 4.20% → 4.15% |

On the canvas, the styles board's DOM-vs-WASM diff drops from 0.49% to 0.46%. What remains on `styles` is mainly the glass card (whose backdrop filter uses `saturate` and was still skipped without Chrome) and dash phases on dashed and dotted strokes, which Chromium distributes along each side.

## Color filters without Chrome (2026-12-01)

Following the filter decision, the sidecar now draws nodes whose `filter` or `backdropFilter` includes color-matrix functions (`saturate`, `grayscale`, `brightness`, `sepia`, `invert`, `hue-rotate`): the blur stays and the color functions are omitted. `warnings` reports these nodes on a separate line ("color filters … are drawn without their effect on …"), distinct from undrawn nodes.

The Go core adds a `Standalone` display list option used only by the sidecar. Because a Chrome-free screenshot has no DOM, an undrawable node is skipped without forcing nodes above it onto a nonexistent DOM; those overlying nodes still paint in order. The WASM canvas keeps its existing rules, leaving color filters on the DOM.

Backdrop filters on ellipses and paths remain undrawn.

On `styles`, pixels differing by more than 16 levels against Chromium drop from 4.38% to 3.77% at scale 1 and from 4.15% to 3.52% at scale 2 because the glass card now draws without `saturate`. All fixture boards remain at 0.997 or higher.

## Page gradient without Chrome (2026-12-01)

Previously, the sidecar drew pages with a gradient background in white and emitted a warning. The Go core now accepts the page through a `Backdrop` display list option and emits it first as a rectangle covering the screenshot area with the page gradient. Chrome stretches the `body` background gradient over the same area, so the two match at 1.000 on linear, radial, and conic page gradients at scales 1 and 2.

A page gradient with a stop color that the core cannot resolve to sRGB is still drawn white with a warning.

## Step 4 results (2026-12-01)

The parity gate (decision 2) passes: all 17 boards in `packages/e2e/fixtures` (including `styles`) score 0.997 or higher against the Chrome capture at scales 1 and 2. The lowest scores are `wasm-strokes` (0.9973 at scale 1, 0.9982 at scale 2, due to dash phase), `brand` (0.9996), and `wasm-text` (0.9995 at scale 2).

### Painter selection

On 2026-12-01, the maintainer decided to switch all endpoints at once and drop Chrome immediately, without keeping Chrome in the image until the sidecar draws other fonts. Whenever `paprika-render` is available, it handles `render_screenshot` (both renderers), `/api/screenshot`, raster `export_image` formats, `compare_reference`, and `fit_to_reference`.

When Chromium is also present (for example when running from source), any screenshot whose scene produces a sidecar warning falls back to Chromium, and `renderer: "wasm"` still captures the real canvas. Setting `PAPRIKA_PAINTER=chromium` sends every screenshot to Chromium.

### Image and API changes

- One image (decision 5): distroless `static` with `paprika`, `paprika-render`, `paprika-sync`, the web app, and the health check client. The Chrome download, the Ubuntu `rootfs` stage, its fonts, and `tini` are gone. `--target slim` builds the same image; `runtime` stays the default name. The smoke test verifies that `render_screenshot` uses `paprika-render` with no warnings and that `export_image` responds.
- `fit_to_reference` reports `iou.rendered`, with `iou.chromium` kept as an identical alias for one release (decision 4).
- Accepted gap: text outside Inter (other families or scripts Inter does not cover) is omitted from screenshots in the container image with a warning, and Google Fonts are not fetched there (follow-up: PAP-A-122). `import_html {computed: true}` requires a user-installed Chromium (decision 3).

## Consequences

- Paprika needs no browser on the server. The image drops Chrome, `--no-sandbox`, system fonts, and the memory reserved for Chrome.
- The GPU canvas gains text and remaining CSS-only features over time, shrinking DOM fallbacks.
- Text box sizes change once when real measurement lands, a visible change for existing documents noted in the CHANGELOG.
- The Go export compositor (PAP-A-100) stays for SVG-layer export and PDF until the Rust renderer covers effects, after which it can be removed or kept only for PDF.
- The stack gains more Rust code (text and effects), a second binary in the image, a sidecar process supervised by Go, and gRPC (`grpc-go`, `tonic`, `prost`) with a `.proto` contract and generated code in both languages. Without the sidecar binary (a plain `go build`), the server keeps its previous fallbacks.
