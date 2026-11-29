🇺🇸 English | [🇧🇷 Português](../../../pt-BR/research/gpu-parity-2026-11-28/README.md)

# DOM × WASM/GPU parity on a real GPU (2026-11-28)

The v0.1.0 gate check for PAP-A-012 and PAP-A-096. CI only compares DOM and WASM on vello_cpu, because headless Chromium has no hardware WebGPU adapter. This run used the maintainer's machine, a real GPU and a headed Chrome. It compared every parity scene in the three renderers, found one GPU-only divergence, and fixed it.

## Verdict

- **One real GPU divergence, fixed.** Before the fix, 67 of the 88 variants had pixels where the GPU capture was brighter than every pixel around it in the vello_cpu capture: 0.1 % to 6.4 % of the viewport, worst on `fixture:demo`. The cause is in `crates/render`: vello's GPU output has straight alpha, but the canvas surface is premultiplied, and the copy did not convert. Every antialiased edge over the empty canvas came out lighter than the shape itself, as a seam along the edges of boards and shapes. After the fix, 0 of 88 variants differ from vello_cpu (worst 0.001 %).
- **No shape is missing on the GPU** (PAP-A-012). The PAP-A-012 fixture (`wasm-gpu-blank`, the whale board), the 4 real workspaces (up to 18,451 nodes) and every scene were painted completely on WebGPU, with no device loss or wgpu error. The blank board from 2026-11-24 did not reproduce on this machine. It was already not reproduced on this RTX 5090 before, so it stays open for the other machine and is not closed by this run.
- **What is left is DOM × vello, not the GPU.** After the fix, DOM × GPU equals DOM × CPU within 0.03 percentage point in every variant. The remaining differences (up to 2.15 % of pixels over the tolerance at 180–195 % zoom, on 1–2 px strokes and fractional edges) are the same in vello_cpu, which CI checks with `wasm.e2e` near 100 % only. They are logged as a new backlog item (PAP-A-105), not fixed here.

## Environment

| Field | Value |
|---|---|
| GPU | NVIDIA GeForce RTX 5090 (GB202, Blackwell), 32 GB, driver 595.99.02 (the active GPU in `chrome://gpu`); AMD Radeon (Granite Ridge iGPU) also present, unused |
| OS | Linux 7.0.0-44-generic, GNOME on Wayland |
| Browser | Google Chrome 158.0.8127.88, headed, launched by Playwright 1.65.1 with `--enable-unsafe-webgpu --ignore-gpu-blocklist` |
| `chrome://gpu` | WebGPU: Hardware accelerated; WebGL, Canvas, Compositing, Rasterization: Hardware accelerated; GL_RENDERER ANGLE (NVIDIA GeForce RTX 5090, OpenGL ES 3.2 NVIDIA 595.99.02); Dawn on the Vulkan backend of the RTX 5090 |
| WebGPU adapter seen by the page | `vendor: nvidia`, `architecture: blackwell`, `isFallbackAdapter: false` (not SwiftShader). The layer reported `data-backend="webgpu"` in all 88 GPU captures |
| Headless | `--headless` with any flag combination tried (Vulkan, ANGLE Vulkan, ozone headless) gets **no adapter**; with ANGLE gl-egl it gets SwiftShader (`isFallbackAdapter: true`), which the renderer rejects. This is why the suite is headed |
| Paprika | worktree of `origin/main` `dc1c5b2` + this branch, Go server built from the worktree, one fresh server per scene (the Docker instance on 4777 was not touched) |
| Viewport | 1280 × 800, device scale factor 1, canvas viewport 710 × 753 px (the panels open) |

## Method

`pnpm test:gpu` (`packages/e2e/test/gpu/gpu-parity.test.ts`, new). For each scene it starts a server seeded with the document, then for each variant (light and dark theme; the fit zoom and three zoom-in steps, 1.25³ ≈ 1.95×) it opens a new browser context and captures the canvas viewport three times: `?renderer=dom`, `?renderer=cpu` and `?renderer=gpu`. Before each capture it waits for the camera to hold still for 300 ms. It checks that the three captures share one camera and one theme, and hides the bars, the selection and hover overlays and the tooltips, which no renderer paints.

Three comparisons per variant, with the `wasm.e2e` measure (a pixel differs when a channel is off by more than 40):

- **DOM × GPU**: what a person sees when switching renderers. Also measured after a 3×3 blur of both images (the `slack` of `wasm.e2e`), so a sub-pixel edge offset drops out.
- **DOM × CPU**: the baseline that CI checks. What the GPU adds on top of it is the GPU's own.
- **CPU × GPU, out of range**: share of GPU pixels outside the colour range of their 3×3 neighbourhood in the CPU capture by more than 12. Antialiasing differences between the two rasterizers stay inside that range. A compositing error (wrong alpha, a seam, a missing shape) does not.

The gate (the test fails otherwise): backend `webgpu`, no page or wgpu error, CPU × GPU out of range < 0.05 %, and DOM × GPU ≤ DOM × CPU + 0.1 percentage point. Reported verdicts: `ok` (DOM × GPU < 0.5 %), `aa-only` (over 0.5 % only before the blur), `dom-vs-vello` (over 0.5 % after the blur too, and vello_cpu shows the same), `gpu-divergent` (gate failed).

Scenes: ten synthetic boards (`packages/e2e/test/gpu/scenes.ts`), the eight fixtures of `packages/e2e/fixtures` (including `wasm-layers`, `bezier` and the bordered fractional layout of PAP-A-065, as PAP-A-096 asks), and the four workspaces of the maintainer's local Paprika. These were exported from a copy of the Docker volume, read only, through `PAPRIKA_GPU_EXTRA`, and are not committed. 22 scenes × 4 variants = 88 variants, 264 captures per run. A full run takes 8 min 14 s.

The "before" run used the build without the fix and an earlier revision of the harness. That revision did not yet hide the selection overlay and tooltips or check the theme, so a few of its DOM × GPU numbers include those. Its CPU × GPU column compares two renderer captures of the same page and is not affected.

## Results per scene

| Scene | Covers | Nodes (WASM-eligible) | Zooms | CPU×GPU out of range, before → after (worst) | DOM×GPU >40 (worst) | DOM×CPU >40 (worst) | DOM×GPU blurred (worst) | Verdicts after (light fit · light zoomed · dark fit · dark zoomed) |
|---|---|---|---|---|---|---|---|---|
| `scene:shapes` | solid rect, ellipse and path fills, nested frames | 9 (9) | 100 %, 195 % | 0.529 % → 0.000 % | 0.939 % | 0.944 % | 0.355 % | ok · aa-only · ok · aa-only |
| `scene:strokes` | inside solid strokes 1/2/6 px, center and dashed strokes (DOM fallback), path stroke | 10 (8) | 100 %, 195 % | 0.529 % → 0.000 % | 1.915 % | 1.916 % | 0.907 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `scene:corners` | uniform radius, pill, per-corner radii (DOM fallback) and a rounded frame that clips | 9 (8) | 100 %, 195 % | 0.529 % → 0.000 % | 0.852 % | 0.850 % | 0.327 % | ok · aa-only · ok · aa-only |
| `scene:shadows` | one outer shadow (WASM), spread, several shadows and inner shadow (DOM fallback) | 6 (4) | 100 %, 195 % | 0.133 % → 0.000 % | 0.501 % | 0.494 % | 0.415 % | ok · ok · ok · aa-only |
| `scene:gradients` | linear, radial and conic gradients (DOM) over and under WASM shapes | 7 (3) | 100 %, 195 % | 0.529 % → 0.000 % | 0.267 % | 0.267 % | 0.000 % | ok · ok · ok · ok |
| `scene:opacity` | node opacity, nested opacity, alpha in fill and stroke colours | 7 (7) | 100 %, 195 % | 0.133 % → 0.000 % | 0.917 % | 0.917 % | 0.512 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:rotation` | rotated rect and ellipse (WASM), rotated frame with children (DOM fallback) | 6 (5) | 100 %, 195 % | 0.529 % → 0.000 % | 0.786 % | 0.783 % | 0.575 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:text` | text over WASM shapes and shapes over text (paint order), weights and sizes | 8 (4) | 100 %, 195 % | 0.529 % → 0.000 % | 1.141 % | 1.139 % | 0.003 % | aa-only · aa-only · aa-only · aa-only |
| `scene:images` | image fit cover, contain and fill, with radius, between WASM shapes | 7 (3) | 100 %, 195 % | 0.529 % → 0.000 % | 0.737 % | 0.737 % | 0.275 % | aa-only · ok · aa-only · ok |
| `scene:connectors` | diagram shapes and connectors (DOM) beside WASM shapes | 8 (2) | 100 %, 195 % | 0.133 % → 0.000 % | 0.526 % | 0.526 % | 0.001 % | ok · ok · ok · aa-only |
| `fixture:bezier` | `packages/e2e/fixtures/bezier.paprika.json` | 8 (8) | 100 %, 195 % | 0.130 % → 0.000 % | 0.989 % | 1.010 % | 0.766 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `fixture:wasm-layers` | `packages/e2e/fixtures/wasm-layers.paprika.json` | 9 (6) | 100 %, 195 % | 0.131 % → 0.000 % | 0.348 % | 0.348 % | 0.000 % | ok · ok · ok · ok |
| `fixture:wasm-gpu-blank` | `packages/e2e/fixtures/wasm-gpu-blank.paprika.json` | 14 (13) | 49 %, 96 % | 0.326 % → 0.000 % | 0.303 % | 0.301 % | 0.177 % | ok · ok · ok · ok |
| `fixture:wasm-nested-borders` | `packages/e2e/fixtures/wasm-nested-borders.paprika.json` | 23 (19) | 92 %, 180 % | 0.000 % → 0.000 % | 2.149 % | 2.149 % | 0.892 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `fixture:wasm-path-stroke` | `packages/e2e/fixtures/wasm-path-stroke.paprika.json` | 7 (7) | 100 %, 195 % | 0.131 % → 0.000 % | 0.673 % | 0.673 % | 0.845 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `fixture:wasm-fractional-path` | `packages/e2e/fixtures/wasm-fractional-path.paprika.json` | 3 (2) | 100 %, 195 % | 0.334 % → 0.000 % | 0.273 % | 0.273 % | 0.143 % | ok · ok · ok · ok |
| `fixture:demo` | `packages/e2e/fixtures/demo.paprika.json` | 23 (10) | 76 %, 148 % | 6.354 % → 0.000 % | 1.223 % | 1.223 % | 0.414 % | aa-only · aa-only · aa-only · aa-only |
| `fixture:brand` | `packages/e2e/fixtures/brand.paprika.json` | 376 (291) | 28 %, 55 % | 0.973 % → 0.000 % | 1.902 % | 1.901 % | 0.747 % | aa-only · aa-only · aa-only · dom-vs-vello |
| `extra:a4dsy2qnvp` | real workspace (exported, not committed) | 18451 (12866) | 32 %, 63 % | 0.462 % → 0.000 % | 1.487 % | 1.470 % | 0.891 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `extra:l9gunew9dk` | real workspace (exported, not committed) | 1612 (974) | 14 %, 27 % | 0.378 % → 0.001 % | 1.429 % | 1.428 % | 0.106 % | aa-only · aa-only · aa-only · aa-only |
| `extra:xmie89ok27` | real workspace (exported, not committed) | 7546 (5461) | 17 %, 34 % | 0.141 % → 0.000 % | 0.713 % | 0.713 % | 0.114 % | aa-only · aa-only · aa-only · aa-only |
| `extra:m1nbvc1i13` | real workspace (exported, not committed) | 4914 (3118) | 32 %, 63 % | 0.462 % → 0.000 % | 1.502 % | 1.487 % | 0.895 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |

The extra workspaces are `a4dsy2qnvp` (App · nova interface), `l9gunew9dk` (Site · LP e docs), `m1nbvc1i13` (Interface · marca) and `xmie89ok27` (Bibliotecas · proposta). The `m1nbvc1i13` row comes from a rerun after the tooltip was hidden: the first run caught the "Hide properties panel" tooltip in one capture. Full numbers per variant are in [`after/report.json`](after/report.json) and [`before/report.json`](before/report.json).

## The divergence and the fix

At 195 % in the dark theme, in the same column across the top edge of a red rect (`#e63946` = 230, 57, 70) over the canvas background (15, 18, 32):

| Row | DOM | GPU before | GPU after |
|---|---|---|---|
| 23 | (15, 18, 32) | (59, 28, 44) | (15, 18, 32) |
| 24 | (140, 45, 61) | **(243, 73, 96)** | (140, 45, 61) |
| 25 | (230, 57, 70) | (230, 57, 70) | (230, 57, 70) |

Before the fix, row 24 is brighter than the fill and brighter than the background. No correct blend of the two can produce that. vello's fine shader (`vello_shaders` 0.12, `fine.wgsl`) divides the colour by alpha before `textureStore`, so the target holds straight alpha. `web.rs` configures the canvas with `CompositeAlphaMode::PreMultiplied` and paints on a transparent base colour (`setBackground(0, 0, 0, 0)`), and the `TextureBlitter` copied the texels as they were. The compositor then computed `rgb + (1 − a) · behind` with a straight `rgb`. The edge pixels came out too light: white rows along light boards, brighter edges on dark scenes. vello_cpu hands straight alpha to `putImageData`, which expects it, so CI never saw it.

The fix (`crates/render/src/present.rs`): when the surface is premultiplied, the blit uses a blend state that multiplies the colour by alpha (`src × SrcAlpha + dst × 0`, alpha replaced). The copy pass now premultiplies at no extra cost. `readPixels` still reads the straight-alpha target, which is what `ImageData` expects. Unit tests in `present.rs` check the blend math. The GPU suite is the regression test on hardware (CI has no GPU).

## Performance

Wheel pan on `a4dsy2qnvp` (18,451 nodes) in GPU mode, headed Chrome, 3 runs of 120 wheel events × 2 sessions per build, frame intervals from `requestAnimationFrame` (the display runs at about 180 Hz):

| Build | p50 | p95 | max |
|---|---|---|---|
| Before (straight copy) | 5.6 ms | 7.1–8.0 ms | 8.4 ms |
| After (premultiplying copy) | 5.5–5.6 ms | 7.1–7.7 ms | 11.1 ms (one outlier; other runs 8.1–8.4 ms) |

No measurable change: the blend is one multiply in a pass that already ran.

## Gallery

Diff colours: red = a channel off by more than 40, amber = more than 8, blue = out of the neighbourhood range, grey = the reference image.

**`scene:shapes`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_shapes__light_100__dom.png" width="180" alt="scene:shapes dom"> <img src="after/scene_shapes__light_100__gpu.png" width="180" alt="scene:shapes gpu"> <img src="after/scene_shapes__light_100__diff-dom-gpu.png" width="180" alt="scene:shapes domGpu"> <img src="before/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU before"> <img src="after/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU after">

**`scene:strokes`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_strokes__light_100__dom.png" width="180" alt="scene:strokes dom"> <img src="after/scene_strokes__light_100__gpu.png" width="180" alt="scene:strokes gpu"> <img src="after/scene_strokes__light_100__diff-dom-gpu.png" width="180" alt="scene:strokes domGpu"> <img src="before/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU before"> <img src="after/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU after">

**`scene:corners`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_corners__light_100__dom.png" width="180" alt="scene:corners dom"> <img src="after/scene_corners__light_100__gpu.png" width="180" alt="scene:corners gpu"> <img src="after/scene_corners__light_100__diff-dom-gpu.png" width="180" alt="scene:corners domGpu"> <img src="before/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU before"> <img src="after/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU after">

**`scene:shadows`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_shadows__light_100__dom.png" width="180" alt="scene:shadows dom"> <img src="after/scene_shadows__light_100__gpu.png" width="180" alt="scene:shadows gpu"> <img src="after/scene_shadows__light_100__diff-dom-gpu.png" width="180" alt="scene:shadows domGpu"> <img src="before/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU before"> <img src="after/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU after">

**`scene:gradients`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_gradients__light_100__dom.png" width="180" alt="scene:gradients dom"> <img src="after/scene_gradients__light_100__gpu.png" width="180" alt="scene:gradients gpu"> <img src="after/scene_gradients__light_100__diff-dom-gpu.png" width="180" alt="scene:gradients domGpu"> <img src="before/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU before"> <img src="after/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU after">

**`scene:opacity`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_opacity__light_100__dom.png" width="180" alt="scene:opacity dom"> <img src="after/scene_opacity__light_100__gpu.png" width="180" alt="scene:opacity gpu"> <img src="after/scene_opacity__light_100__diff-dom-gpu.png" width="180" alt="scene:opacity domGpu"> <img src="before/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU before"> <img src="after/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU after">

**`scene:rotation`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_rotation__light_100__dom.png" width="180" alt="scene:rotation dom"> <img src="after/scene_rotation__light_100__gpu.png" width="180" alt="scene:rotation gpu"> <img src="after/scene_rotation__light_100__diff-dom-gpu.png" width="180" alt="scene:rotation domGpu"> <img src="before/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU before"> <img src="after/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU after">

**`scene:text`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_text__light_100__dom.png" width="180" alt="scene:text dom"> <img src="after/scene_text__light_100__gpu.png" width="180" alt="scene:text gpu"> <img src="after/scene_text__light_100__diff-dom-gpu.png" width="180" alt="scene:text domGpu"> <img src="before/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU before"> <img src="after/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU after">

**`scene:images`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_images__light_100__dom.png" width="180" alt="scene:images dom"> <img src="after/scene_images__light_100__gpu.png" width="180" alt="scene:images gpu"> <img src="after/scene_images__light_100__diff-dom-gpu.png" width="180" alt="scene:images domGpu"> <img src="before/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU before"> <img src="after/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU after">

**`scene:connectors`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/scene_connectors__light_100__dom.png" width="180" alt="scene:connectors dom"> <img src="after/scene_connectors__light_100__gpu.png" width="180" alt="scene:connectors gpu"> <img src="after/scene_connectors__light_100__diff-dom-gpu.png" width="180" alt="scene:connectors domGpu"> <img src="before/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU before"> <img src="after/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU after">

**`fixture:bezier`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_bezier__light_100__dom.png" width="180" alt="fixture:bezier dom"> <img src="after/fixture_bezier__light_100__gpu.png" width="180" alt="fixture:bezier gpu"> <img src="after/fixture_bezier__light_100__diff-dom-gpu.png" width="180" alt="fixture:bezier domGpu"> <img src="before/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU before"> <img src="after/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU after">

**`fixture:wasm-layers`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_wasm-layers__light_100__dom.png" width="180" alt="fixture:wasm-layers dom"> <img src="after/fixture_wasm-layers__light_100__gpu.png" width="180" alt="fixture:wasm-layers gpu"> <img src="after/fixture_wasm-layers__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-layers domGpu"> <img src="before/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU before"> <img src="after/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU after">

**`fixture:wasm-gpu-blank`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_wasm-gpu-blank__light_49__dom.png" width="180" alt="fixture:wasm-gpu-blank dom"> <img src="after/fixture_wasm-gpu-blank__light_49__gpu.png" width="180" alt="fixture:wasm-gpu-blank gpu"> <img src="after/fixture_wasm-gpu-blank__light_49__diff-dom-gpu.png" width="180" alt="fixture:wasm-gpu-blank domGpu"> <img src="before/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU before"> <img src="after/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU after">

**`fixture:wasm-nested-borders`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_wasm-nested-borders__light_92__dom.png" width="180" alt="fixture:wasm-nested-borders dom"> <img src="after/fixture_wasm-nested-borders__light_92__gpu.png" width="180" alt="fixture:wasm-nested-borders gpu"> <img src="after/fixture_wasm-nested-borders__light_92__diff-dom-gpu.png" width="180" alt="fixture:wasm-nested-borders domGpu"> <img src="before/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU before"> <img src="after/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU after">

**`fixture:wasm-path-stroke`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_wasm-path-stroke__light_100__dom.png" width="180" alt="fixture:wasm-path-stroke dom"> <img src="after/fixture_wasm-path-stroke__light_100__gpu.png" width="180" alt="fixture:wasm-path-stroke gpu"> <img src="after/fixture_wasm-path-stroke__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-path-stroke domGpu"> <img src="before/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU before"> <img src="after/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU after">

**`fixture:wasm-fractional-path`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_wasm-fractional-path__light_100__dom.png" width="180" alt="fixture:wasm-fractional-path dom"> <img src="after/fixture_wasm-fractional-path__light_100__gpu.png" width="180" alt="fixture:wasm-fractional-path gpu"> <img src="after/fixture_wasm-fractional-path__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-fractional-path domGpu"> <img src="before/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU before"> <img src="after/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU after">

**`fixture:demo`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_demo__light_76__dom.png" width="180" alt="fixture:demo dom"> <img src="after/fixture_demo__light_76__gpu.png" width="180" alt="fixture:demo gpu"> <img src="after/fixture_demo__light_76__diff-dom-gpu.png" width="180" alt="fixture:demo domGpu"> <img src="before/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU before"> <img src="after/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU after">

**`fixture:brand`** — light, fit zoom: DOM · GPU · DOM×GPU diff. Dark, zoomed: CPU×GPU diff before · after the fix.

<img src="after/fixture_brand__light_28__dom.png" width="180" alt="fixture:brand dom"> <img src="after/fixture_brand__light_28__gpu.png" width="180" alt="fixture:brand gpu"> <img src="after/fixture_brand__light_28__diff-dom-gpu.png" width="180" alt="fixture:brand domGpu"> <img src="before/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU before"> <img src="after/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU after">


## Left open

- **PAP-A-012**: not reproduced here (again). Painting is complete on WebGPU in every scene. The fix above does not explain a fully blank board, so the row stayed open for a retry on the machine where it happened. Update 2026-11-29: the maintainer confirmed it was this same RTX 5090, so PAP-A-012 is closed as not reproducible; the whale fixture stays in `pnpm test:gpu`.
- **PAP-A-105 (new)**: DOM × vello at fractional zoom. Up to 2.15 % of pixels (0.9 % after the blur) differ on 1–2 px inside strokes, rotated shapes and fractional edges at 180–195 %, identical in vello_cpu and on the GPU. Chrome snaps borders to device pixels under the scale transform, and vello covers them analytically. `wasm.e2e` only checks near 100 %.
- **PAP-A-106 (new)**: a GPU parity run in CI. That needs a runner with a GPU and a display. Until then `pnpm test:gpu` is a manual step in the release checklist (PAP-A-097).
