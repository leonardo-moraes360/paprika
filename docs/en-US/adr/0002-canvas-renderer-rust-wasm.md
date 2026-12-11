🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0002-renderizador-canvas-rust-wasm.md)

# ADR 0002: Canvas renderer in Rust/WASM (WebGPU with a CPU fallback)

| Field | Value |
|---|---|
| Status | Accepted as an opt-in hybrid renderer (see the 2026-11-21 update). The DOM stays the default. |
| Date | 2026-11-21 |
| Code | [`crates/render`](../../../crates/render), [`packages/core/src/displayList.ts`](../../../packages/core/src/displayList.ts), `web-legacy/src/wasmLayer.ts` |
| Benchmark harness | [`experiments/canvas-wasm/`](https://github.com/paprikaoss/paprika/tree/040b843/experiments/canvas-wasm/README.md) |

> Historical notes: In 2026-11, `web-legacy` was replaced by `apps/web` and removed from the tree, so paths to `web-legacy` below no longer resolve. On 2026-11-25, the `experiments/canvas-wasm` prototype was removed from the tree; links to it below point to commit `040b843`, the last commit that contains it.

## Context

The canvas (`web-legacy/src/Canvas.tsx`) renders one HTML element per node, styled by `nodeStyle` (`packages/core/src/style.ts`), with pan and zoom handled by a CSS transform. Path nodes (bezier) render as inline SVG built by `pathAttrs`.

The same `nodeStyle` produces the HTML used by `render_screenshot` (Playwright) and the React/HTML export, so what an agent inspects in a PNG matches what a human sees on screen (architecture decision 4, invariant: "nodeStyle is the single rendering source").

Can canvas drawing move to Rust compiled to WASM to draw faster, using WebGPU when a GPU is available and falling back to the CPU when it is not?

## Options considered

| Option | GPU | CPU fallback | Paths (bezier) | Text | Notes |
|---|---|---|---|---|---|
| A. Keep DOM/CSS (today) | Browser compositor | Browser | SVG | Browser | One engine for canvas, screenshot, and export. |
| B. Canvas2D renderer in TS | Browser (Skia, GPU when available) | Browser (Skia) | `Path2D` | `fillText` + manual layout | No new toolchain; the browser picks GPU or CPU on its own. |
| C. vello (WebGPU) + vello_cpu, Rust/WASM (prototyped) | WebGPU compute | vello_cpu (SIMD) | Native (`kurbo::BezPath`) | Needs parley/skrifa + font loading | Same scene model on both backends. vello requires compute shaders, so there is no WebGL2 tier. |
| D. Custom wgpu renderer (instanced SDF quads) | WebGPU, or WebGL2 through wgpu | None (or tiny-skia) | Needs tessellation (lyon) | Glyph atlas | Fast for boxes, much more code for paths and text. |
| E. tiny-skia only (Rust/WASM) | No | Yes | Yes | Needs a shaper | Mature, but CPU only; vello_cpu is the newer, faster CPU option. |
| F. CanvasKit (Skia WASM) | WebGL | Yes | Yes | Yes (full paragraph API) | ~6 to 7 MB, C++ codebase, and a second engine that diverges from CSS. |

## What the prototype does

The `experiments/canvas-wasm` prototype uses Rust 2024, vello 0.12, vello_cpu 0.4, wgpu 30, and wasm-bindgen 0.2.130.

### Display list and backend selection

JavaScript flattens the document into a packed `Float32Array` display list (16 floats per node: box, radius, rotation, opacity, fill, and stroke) plus a path table (`viewBox`, fill rule, caps, joins, and `d`). Layout stays in the browser: when a frame uses auto layout, the prototype measures boxes once from a hidden DOM built with `nodeStyle`.

`createRenderer(canvas, "auto")` tries WebGPU first. Every step that can fail (adapter, device, and vello shaders) runs before the canvas receives a `webgpu` context, so a failure leaves the same canvas free for the CPU path, which draws with vello_cpu and `putImageData`.

Software adapters count as having no GPU. Headless Chromium exposes a SwiftShader WebGPU adapter, where vello's compute shaders took 500 to 830 ms per frame, 45 to 220× slower than vello_cpu. For that reason, `auto` rejects adapters with `DeviceType::Cpu` (`mode: "gpu"` still forces them).

### Shape coverage

The prototype draws rectangles, ellipses, rounded corners, inner borders, rotation around the center, frame clipping, and path nodes (fill rule, caps, joins, and `viewBox` with `xMidYMid meet`).

It leaves out text, images, shadows, gradients, and group opacity.

### Verification

| Check | Result |
|---|---|
| `cargo test` (native, vello_cpu) | 4/4: rect/ellipse/clip, zoom, rotation pivot, path with `viewBox` + `evenodd` |
| `cargo clippy --all-targets`, `cargo fmt --check` | clean |
| `bench/gpu-readback-check.cjs` (vello on WebGPU, pixels read back from the GPU target) | PASS |
| GPU vs CPU still frames (pixels differing by more than 16/255) | demo 86, bezier 348, 1,000 shapes 4,087 of 1,024,000 (antialiasing edges only) |
| Fallback without WebGPU (headless Chromium, no adapter) | `auto` picks CPU and reports the reason in `fallbackReason` |
| `bench/tsconfig.json` (`tsc --strict`) | clean |

The bezier example renders identically across all four paths ([comparison](https://github.com/paprikaoss/paprika/blob/040b843/experiments/canvas-wasm/bench/results/compare-bezier.png)).

Presenting a WebGPU canvas on screen was not verified. In this container (headless Chromium, no GPU), even a plain-JS WebGPU canvas loses its device when presented (`bench/webgpu-canvas-probe.cjs`), so the GPU path was checked offscreen only. Verifying on-screen presentation requires a run on a machine with a real GPU.

## Benchmark

The prototype was benchmarked without a GPU to measure CPU-side performance and DOM overhead:

- Environment: Chromium 1243 headless, 4 vCPU Xeon 2.1 GHz, no GPU, 1280×800 at DPR 1.
- Scene: synthetic boards of 100 shapes (rects, ellipses, bezier blobs, strokes, rotation, translucency).
- Zoom test: animates zoom and pan for 120 frames, causing a full re-raster on every frame.
- Edit test: changes one node's fill per frame.
- Metrics: times are in ms (mean main-thread work per frame); fps is the `requestAnimationFrame` cadence.
- Raw data: [`bench-nogpu.jsonl`](https://github.com/paprikaoss/paprika/blob/040b843/experiments/canvas-wasm/bench/results/bench-nogpu.jsonl).

| Nodes | Mode | First frame | Zoom work | Zoom fps | Edit work |
|---:|---|---:|---:|---:|---:|
| 1,010 | DOM (today) | 18.9 | 0.03 | 60 | 0.05 |
| 1,010 | Canvas2D (JS) | 27.4 | 3.7 | 56 | 5.6 |
| 1,010 | vello_cpu (WASM) | 30.7 | 19.3 | 49 | 27.6 |
| 10,100 | DOM (today) | 181 | 0.03 | 56 | 0.05 |
| 10,100 | Canvas2D (JS) | 114 | 57.7 | 15.5 | 77.5 |
| 10,100 | vello_cpu (WASM) | 236 | 134 | 7.4 | 168 |
| 50,500 | DOM (today) | 1,021 | 0.04 | 17.6 | 0.09 |
| 50,500 | Canvas2D (JS) | 478 | 249 | 3.9 | 482 |
| 50,500 | vello_cpu (WASM) | 810 | 626 | 1.6 | 807 |

### What the numbers show

1. Without a GPU, WASM does not draw faster. Single-threaded vello_cpu with SIMD128 is 2.3 to 5× slower than the browser's native Canvas2D, and both fall behind the DOM. Because DOM zoom runs on the compositor threads, the main thread stays free and raster time does not appear in the work column; the fps column shows the compositor reaching its limit at 50k nodes (17.6 fps).
2. The DOM's real costs are building the tree (1 s for 50k nodes) and React re-rendering every node on each document change (`RenderNode` is not memoized). The benchmark's DOM edit test updates a single element, which is the best case.
3. Hardware GPU performance remains unmeasured here. vello on a real GPU is expected to pull well ahead at 10k+ shapes, though there is no measurement in this benchmark. Below ~1,000 nodes (every current example), all three modes hold 60 fps.

## Trade-offs against the HTML/CSS export

### Parity, layout, and tooling costs

- Export and screenshots remain HTML/CSS. Adding a WASM canvas introduces a second engine that must match `nodeStyle`. That breaks the "single rendering source" invariant unless `@paprika/core` generates the display list alongside `nodeStyle` and a pixel-parity test checks it against the HTML screenshot.
- Handling text in WASM adds the most complexity. Today the browser shapes, wraps, and measures text; reproducing that in WASM requires a shaper and line breaker (parley/skrifa), font loading and fallback, and CSS-compatible wrapping. The alternative is a hybrid layout that keeps text in a DOM layer above the canvas.
- CSS currently solves `hug`, `fill`, row/column, and `wrap`. Either the browser keeps running layout (the prototype measures a hidden DOM, which costs a layout pass per change) or Rust takes over layout with taffy, and the export must reproduce the same output.
- Selection boxes, frame labels, and hit testing read `getBoundingClientRect` from the DOM today. A standalone canvas needs its own hit testing that handles rotation and paths.
- The WASM bundle adds 1.9 MB (≈600 KB gzip), the build requires a Rust toolchain and `wasm-bindgen-cli`, and a canvas has no native accessibility tree.

### What a WASM renderer brings

With WASM, the canvas gets native bezier geometry and a single scene model across GPU and CPU. Once text rendering works in WASM, it also opens a path to screenshots without Chromium: the Go server could run the same WASM renderer inside a WASM runtime such as wazero (untested).

## Decision

1. Keep the DOM canvas on `main`. Leave the prototype in `experiments/canvas-wasm` as evidence and as a benchmark harness.
2. Measure on a machine with a real GPU (`bench/run.cjs` or the bench page) before adopting the renderer.
3. Do the cheap DOM optimizations first if large documents become a real use case: memoize `RenderNode` per node, skip off-screen boards (`content-visibility: auto` on root frames), and avoid DOM measurements on every render.
4. Revisit this decision (moving to Accepted with a hybrid design) only if hardware-GPU benchmarks show vello holding 60 fps where the DOM drops below 30 fps (10k+ nodes) and documents of that size exist. In that hybrid design, a WASM layer draws shapes and paths, a DOM layer keeps text and selection, `@paprika/core` builds the display list, and a parity test compares the result with the HTML screenshot.

## Consequences

- No change to the product, exports, or MCP behavior.
- `experiments/` stays outside the pnpm workspace and `pnpm check`; building it requires Rust (`experiments/canvas-wasm/build.sh`).
- The display-list format, the software-adapter rule, and the readback check can be reused if the hybrid design is adopted later.

## Update 2026-11-21: integrated as an opt-in hybrid

After reading the evaluation above, the project owner asked to integrate the renderer right away, taking step 4 without waiting for hardware-GPU measurements. What shipped is the hybrid design from step 4 behind a toggle, with the DOM still set as the default.

### Build and display list

- `crates/render` (moved out of `experiments/`) is built by `pnpm build` into `web-legacy/src/wasm/`. Without a Rust toolchain, the build warns and skips it, leaving only the DOM renderer in the canvas.
- `@paprika/core` builds the display list (`displayList`, `wasmPaintable`) from the same node fields that `nodeStyle` reads. The browser still lays out the DOM; after each render, the canvas measures the boxes (`offsetLeft`/`offsetTop`, before rotation) and uploads the list.

### Hybrid rendering behavior

- In WASM mode, the DOM keeps every element for layout, text, images, hit testing, and selection, while setting the fill, border color, and shadow of WASM-drawn nodes to transparent. Borders keep their width so auto layout does not shift, and paths become empty boxes.
- The renderer now also draws box shadows (blurred rounded rectangles) and stroke alpha. The CPU path can draw onto a transparent canvas so the dotted canvas background shows through.
- Nodes the renderer cannot draw accurately (non-solid colors, a shadow on a path) stay painted by the DOM.
- `render_screenshot` and the exports stay HTML/CSS, so agent-facing output does not change.

### Parity tests and overlap rules

- `packages/e2e/test/e2e/wasm.e2e.test.ts` renders the bezier example and `packages/e2e/fixtures/wasm-layers.paprika.json` in both modes and requires fewer than 0.5% differing pixels.
- Because the WASM canvas sits under the DOM, parity covers overlap: a shape stays on WASM only when no DOM-painted node earlier in paint order overlaps its painted bounds (including ancestors with their own paint, stroke, shadow, rotation, and clip). Everything else goes back to the DOM, cascading.
- The suite also checks that an MCP edit reaches the WASM pixels, that both the TypeScript and Go servers serve `.wasm` as `application/wasm`, and that the toggle persists.

### Known differences and open work

- Nested opacity is multiplied per node instead of composited per group.
- A DOM-painted node no longer floats above every WASM shape; overlap detection sends covered shapes back to the DOM.
- Measuring performance on a hardware GPU remains open.
