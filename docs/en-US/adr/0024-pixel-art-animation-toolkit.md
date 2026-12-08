🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0024-kit-animacao-pixel-art.md)

# ADR 0024: Deterministic pixel art animation toolkit (Layer 1)

- **Status:** Accepted (2026-12-06)
- **Date:** 2026-12-06
- **Code:** `packages/core` (`spriteAnim.ts`, `spriteRig.ts`, `spriteOps.ts`, `index.ts`), the Go port in `server/internal/core` (`spriteanim.go`, `spriterig.go`, `spriteops.go`, `sprite_golden_test.go`), `server/internal/server` (`mcp_anim.go`, `mcp_sprite.go`, `mcp_rig.go`, `sprite_import.go`), `server/contract/mcp.json`, `apps/web/src/components/frontends/canvas/overlays/pixel-edit.tsx`
- **Related:** [ADR 0013: Sprite nodes](0013-sprite-nodes.md), [ADR 0022: Pixel art rigging and skeleton](0022-sprite-rigging.md), [ADR 0023: Pixel art animation suite](0023-sprite-animation-suite.md)

## Context

With ADR 0013, ADR 0022, and ADR 0023 in place, Paprika supports indexed and RGBA multi-layer sprites, sparse and linked cels, FK cutout rigging with reversible baking, configurable onion skinning, filmstrip verification (`preview_animation`), `.ase`/`.aseprite` import, and Godot 4 `SpriteFrames` (`.tres`) export.

In practice, producing clean pixel art animation cycles still hits five deterministic bottlenecks before any external or neural in-betweening is needed:

1. **Limited animation feedback and an onion-skin canvas papercut.** `preview_animation` only reports `staticTransitions` (byte-identical consecutive frames); it does not detect clipped silhouette edges, ground-line/pivot drift, area/height collapse, 1-frame color flicker, or loop seam jumps. Separately, in `PixelEditOverlay`, the background `onion` canvas calls `spriteOnionRaster` with the active frame painted at full opacity underneath `main`, so live eraser strokes on `main` keep showing the stale pre-stroke pixel from `onion` until pointer-up.
2. **No anchored canvas reframing.** Sprites cropped tight to a resting silhouette have no headroom for jumps, slashes, or recoil. Expanding `gridWidth`/`gridHeight` today does not shift cels or FK rig roots together.
3. **Manual per-frame rig posing.** `pose_rig` sets poses frame by frame; creating smooth cycles requires computing every intermediate angle, easing curve, world-space head stabilization, and loop closure manually.
4. **Raw nearest-neighbor rotation artifacts on rigged sprites.** Rotating cutout layers with inverse nearest-neighbor alone creates jagged steps, internal gaps, orphan 1 px specks, and double seams between adjacent joints.
5. **No grid recovery / flicker-free quantization on import.** `import_sprite` assumes incoming PNGs are already on a clean 1:1 grid. High-res drafts or generated frames arrive with anti-aliasing, mixed pixel sizes (*mixels*), semi-transparent fringes, and per-frame quantization flicker.

This ADR locks the architecture for **Layer 1** (100% deterministic Core + MCP capabilities), delivered as five independent slices in dependency order. Pixel edit mode UI additions (direct on-canvas bone dragging, selection/symmetry tools) remain deferred to follow-up design-first PRs, and pluggable external/local AI providers (Layer 2) stay out of scope here.

## Decision

### Slice 1 — Onion-skin `includeCurrent` and deterministic temporal audit (`PAP-A-191`)

1. **`includeCurrent` on `spriteOnionRaster`.**
   - `SpriteOnionOptions` gains `includeCurrent?: boolean` (default `true`, keeping all existing callers, screenshots, and goldens unchanged).
   - When `includeCurrent` is `false`, `spriteOnionRaster` composites only the `before` and `after` ghost frames (returning an all-transparent raster when no ghosts are drawn).
   - `PixelEditOverlay` passes `includeCurrent: false` to its background `onion` canvas so live eraser strokes on `main` immediately reveal transparency and ghosts.
2. **`spriteAuditAnimation` in both cores (TS + Go with goldens).**
   - Signature: `spriteAuditAnimation(doc, spriteId, { tag?, playOrder? })` (`playOrder` defaults to `true`, matching `preview_animation`).
   - Kept out of `lint_design` by default so general page linting never pays sprite rasterization cost; always returned in `preview_animation`'s `structuredContent` (reusing the cached frame rasters already built for the sequence).
   - Returns deterministic metrics computed with integer pixel math and `round4`:
     - `staticTransitions`: `[{ step, fromFrame, toFrame }]` — consecutive playback steps with byte-identical RGBA rasters (preserves existing `preview_animation` field).
     - `clippedEdges`: `[{ frame, edges }]` — unique frames (sorted ascending) with opaque pixels (`alpha > 0`) touching `top` (`y = 0`), `right` (`x = W - 1`), `bottom` (`y = H - 1`), or `left` (`x = 0`).
     - `pivotDrift`: `{ baseYMin, baseYMax, baseYRange, maxCenterStep, maxCenterStepIndex }` — ground-line (`max y` of opaque pixels) range and largest Euclidean centroid step between consecutive non-empty playback steps.
     - `areaStability`: `{ emptyFrames, minArea, maxArea, areaRatio, minHeight, maxHeight, heightRatio }` — opaque pixel area and bounding-box height stability across non-empty frames (`min / max`, `1` when empty).
     - `paletteFlicker`: `{ oscillatingPixels, singleFrameColorCount, singleFrameColors }` — count of unique `(x, y)` pixels that exhibit `A → B → A` color oscillation over any 3 consecutive opaque steps, plus colors appearing in only 1 unique frame (when ≥ 2 unique frames exist, capped to the first 16 sorted hex entries).
     - `loopSeam`: `null` when `loop` is `false` or the sequence has fewer than 2 steps; otherwise `{ fromFrame, toFrame, changedPixels, changedRatio, baseYDelta, centerDelta }` comparing the last playback step back to the first step (`changedPixels / unionOpaque`).

### Slice 2 — Anchored canvas reframe (`reframe_sprite`, `PAP-A-192`)

- Pure planner `reframeSpriteOps(doc, spriteId, options)` in both cores (TS + Go with goldens) emitting standard `update` ops (no new op type or sync protocol change) and exposed via a dedicated MCP tool `reframe_sprite`.
- Parameters: target dimensions via `scale` (`1.0..3.0` on the longer side, square or aspect-preserving) or explicit `gridWidth`/`gridHeight` (`1..1024`), `anchor` (`center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right`), `fill` (`"transparent"`, palette index / color, or `"edge-extend"` with optional `fillLayerId`), and `allowCrop` (default `false`).
- Shifts all layer cels by exact integer `(dx, dy)` without resampling and adds the same `(dx, dy)` to every root FK bone (`parentId: null`), keeping animations 100% intact.
- Preserves the sprite's current on-page `pixelScale` by updating `width`/`height` proportionally and adjusting node `x`/`y` by the anchor offset so existing pixels stay stationary on the page.
- Refuses shrinking that would clip opaque pixels with an actionable error reporting the occupied bounds unless `allowCrop: true` is passed.

### Slice 3 — FK keyframe interpolation (`interpolate_rig`, `PAP-A-193`)

- Pure planner `interpolateRigOps(doc, spriteId, options)` in both cores (TS + Go with goldens), exposed via a dedicated MCP tool `interpolate_rig`.
- Materializes interpolated poses directly into `sprite.rig.poses` in one undoable `update` op — zero document schema changes, so live `spriteRaster`, `bake_rig`, `preview_animation`, export JSON, and the web `PixelRig` panel work immediately.
- Reads either explicit sparse `keyframes` or the already-posed frames within the target range/`tag`, filling intermediate frames with:
  - shortest-arc angular interpolation (`shortest-angle`),
  - easing curves (`linear`, `ease-in`, `ease-out`, `ease-in-out`, `overshoot`),
  - `loop: true` (treating frame `end + 1` as wrapping back to the first keyframe),
  - `lockBones` (world-space stabilization such as `fixed-head`: counter-rotates listed bones against accumulated parent rotation),
  - optional `linkCelsFrom` parity with `pose_rig`.
- Keeps the core anatomy-agnostic (no hardcoded humanoid cycle presets).

### Slice 4 — Pixel-art-aware rotation and post-bake cleanup (`PAP-A-194`)

- `sprite.rig` gains an optional `rotationFilter?: "nearest" | "rotsprite"` (default `"nearest"`, keeping all existing documents and goldens byte-identical).
- When `"rotsprite"` is active, both live `spriteRaster` and `bake_rig` use the same deterministic integer RotSprite sampler (3× Scale3x/AdvMAME3x upscale → inverse rotation → deterministic 3× majority/center downsample), preserving ADR 0022's exact parity invariant (`spriteRaster(bakedDoc) === spriteRaster(liveDoc)`).
- `bake_rig` gains optional non-destructive post-processing flags:
  - `cleanupOrphans`: removes isolated 1 px specks produced by rotation on each baked layer cel.
  - `postOutline`: applies a 1 px exterior silhouette outline across the composed sprite onto a dedicated `"Outline"` `sprite_layer`, leaving individual part layers editable without double internal seams.
  - `smear`: draws motion-smear arcs between consecutive frame tip positions of selected bones onto a dedicated `"Smear"` `sprite_layer` using chosen palette indices/colors.

### Slice 5 — Grid recovery and shared-palette quantization on import (`pixelate`, `PAP-A-195`)

- `import_sprite` (MCP) and `POST /api/sprite/import` (HTTP) gain an optional `pixelate` block implemented in pure Go reusing `server/internal/vision` (`edge.go`, `quantize.go`, `color.go`):
  - `mode`: `"auto_grid"` (detect native pixel step via gradient projection + k-centroid cell sampling), `"k_centroid"` (downscale to explicit `targetWidth`/`targetHeight` via cell k-centroid), or `"pixeloe"` (local high-contrast outline preservation before downscaling).
  - `cleanAlpha` (default `true`, binary alpha threshold), `maxColors` (default `24` when no explicit `palette` is supplied), and `sharedPalette` (default `true`: extract one shared OKLab palette across every frame in the sheet/list before indexing, eliminating per-frame quantization flicker).

## Consequences

- Slices 1, 2, 3, and 5 require **zero document schema changes**; Slice 4 adds only one optional defaulted field (`rig.rotationFilter`) with zero impact on existing sprites.
- Every new core helper and planner ships in both `packages/core` and `server/internal/core` with golden fixtures in `server/internal/core/testdata/golden.json`.
- Worst-case performance budgets are added per slice in `packages/e2e/test/perf/` (starting with `spriteAuditMs` in Slice 1).
- UI surfaces (on-canvas bone dragging, reframe/interpolate dialogs, pixel-perfect/selection/symmetry tools) follow in design-first PRs drawn in Paprika over MCP.
