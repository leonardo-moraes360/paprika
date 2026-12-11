🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0024-kit-animacao-pixel-art.md)

# ADR 0024: Deterministic pixel art animation toolkit (Layer 1)

- Status: Accepted (2026-12-06)
- Date: 2026-12-06
- Code: `packages/core` (`spriteAnim.ts`, `spriteRig.ts`, `spriteOps.ts`, `index.ts`), the Go port in `server/internal/core` (`spriteanim.go`, `spriterig.go`, `spriteops.go`, `sprite_golden_test.go`), `server/internal/server` (`mcp_anim.go`, `mcp_sprite.go`, `mcp_rig.go`, `sprite_import.go`), `server/contract/mcp.json`, `apps/web/src/components/frontends/canvas/overlays/pixel-edit.tsx`
- Related: [ADR 0013: Sprite nodes](0013-sprite-nodes.md), [ADR 0022: Pixel art rigging and skeleton](0022-sprite-rigging.md), [ADR 0023: Pixel art animation suite](0023-sprite-animation-suite.md)

## Context

With ADR 0013, ADR 0022, and ADR 0023 in place, Paprika supports indexed and RGBA multi-layer sprites, sparse and linked cels, FK cutout rigging with reversible baking, configurable onion skinning, filmstrip verification (`preview_animation`), `.ase`/`.aseprite` import, and Godot 4 `SpriteFrames` (`.tres`) export.

Even before external or neural in-betweening enters the workflow, building clean pixel art animation cycles hits five deterministic bottlenecks:

1. `preview_animation` only reports `staticTransitions` (byte-identical consecutive frames). It misses clipped silhouette edges, ground-line or pivot drift, area or height collapse, 1-frame color flicker, and loop seam jumps. Separately, the background `onion` canvas in `PixelEditOverlay` calls `spriteOnionRaster` with the active frame painted at full opacity underneath `main`, so live eraser strokes on `main` keep showing the stale pre-stroke pixel from `onion` until pointer-up.
2. Sprites cropped tight to a resting silhouette have no headroom for jumps, slashes, or recoil, and expanding `gridWidth`/`gridHeight` does not shift cels and FK rig roots together.
3. `pose_rig` sets poses one frame at a time, so building smooth cycles requires computing every intermediate angle, easing curve, world-space head stabilization, and loop closure by hand.
4. Rotating cutout layers with inverse nearest-neighbor sampling alone creates jagged steps, internal gaps, orphan 1 px specks, and double seams between adjacent joints.
5. `import_sprite` assumes incoming PNGs are already on a clean 1:1 pixel grid. High-res drafts and generated frames arrive with anti-aliasing, mixed pixel sizes (*mixels*), semi-transparent fringes, and per-frame quantization flicker.

This ADR defines the architecture for Layer 1 (100% deterministic Core and MCP capabilities), split into five independent slices in dependency order. Pixel edit mode UI additions (direct on-canvas bone dragging, selection and symmetry tools) stay deferred to follow-up design-first PRs, and pluggable external or local AI providers (Layer 2) are out of scope.

## Decision

### Slice 1: Onion-skin `includeCurrent` and deterministic temporal audit (`PAP-A-191`)

#### Onion-skin `includeCurrent`

`SpriteOnionOptions` adds `includeCurrent?: boolean`, defaulting to `true` so existing callers, screenshots, and goldens stay unchanged. When `includeCurrent` is `false`, `spriteOnionRaster` composites only the `before` and `after` ghost frames and returns an all-transparent raster when no ghosts are drawn. `PixelEditOverlay` passes `includeCurrent: false` to its background `onion` canvas so live eraser strokes on `main` reveal transparency and ghost frames right away.

#### Deterministic temporal audit (`spriteAuditAnimation`)

Both cores (TS and Go with goldens) implement `spriteAuditAnimation(doc, spriteId, { tag?, playOrder? })`, with `playOrder` defaulting to `true` to match `preview_animation`. The audit stays out of `lint_design` by default so general page linting pays no sprite rasterization cost, and `preview_animation` always includes it in `structuredContent` by reusing the cached frame rasters already built for the sequence.

All metrics use integer pixel math and `round4`:

| Metric | Shape | What it checks |
| --- | --- | --- |
| `staticTransitions` | `[{ step, fromFrame, toFrame }]` | Consecutive playback steps with byte-identical RGBA rasters (keeps the existing `preview_animation` field). |
| `clippedEdges` | `[{ frame, edges }]` | Unique frames, sorted ascending, with opaque pixels (`alpha > 0`) touching `top` (`y = 0`), `right` (`x = W - 1`), `bottom` (`y = H - 1`), or `left` (`x = 0`). |
| `pivotDrift` | `{ baseYMin, baseYMax, baseYRange, maxCenterStep, maxCenterStepIndex }` | Ground-line (`max y` of opaque pixels) range and largest Euclidean centroid step between consecutive non-empty playback steps. |
| `areaStability` | `{ emptyFrames, minArea, maxArea, areaRatio, minHeight, maxHeight, heightRatio }` | Opaque pixel area and bounding-box height stability across non-empty frames (`min / max`, or `1` when empty). |
| `paletteFlicker` | `{ oscillatingPixels, singleFrameColorCount, singleFrameColors }` | Count of unique `(x, y)` pixels with `A → B → A` color oscillation over any 3 consecutive opaque steps, plus colors appearing in only 1 unique frame (when ≥ 2 unique frames exist, capped to the first 16 sorted hex entries). |
| `loopSeam` | `null` or `{ fromFrame, toFrame, changedPixels, changedRatio, baseYDelta, centerDelta }` | `null` when `loop` is `false` or the sequence has fewer than 2 steps; otherwise compares the last playback step back to the first (`changedPixels / unionOpaque`). |

### Slice 2: Anchored canvas reframe (`reframe_sprite`, `PAP-A-192`)

`reframe_sprite` resizes a sprite's pixel grid without resampling. It shifts every layer cel by exact integer `(dx, dy)` offsets and adds the same `(dx, dy)` to every root FK bone (`parentId: null`), keeping animations 100% intact. Updating `width` and `height` proportionally preserves the current on-page `pixelScale`, and adjusting node `x` and `y` by the anchor offset keeps existing pixels stationary on the page. If a smaller target grid would clip opaque pixels, the tool refuses the operation with an actionable error reporting the occupied bounds unless `allowCrop: true` is passed.

The pure planner `reframeSpriteOps(doc, spriteId, options)` ships in both cores (TS and Go with goldens) and emits standard `update` ops, with no new op type or sync protocol change.

Parameters:

- Target dimensions via `scale` (`1.0..3.0` on the longer side, square or aspect-preserving) or explicit `gridWidth`/`gridHeight` (`1..1024`).
- `anchor`: `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, or `bottom-right`.
- `fill`: `"transparent"`, a palette index or color, or `"edge-extend"` with an optional `fillLayerId`.
- `allowCrop`: defaults to `false`.

### Slice 3: FK keyframe interpolation (`interpolate_rig`, `PAP-A-193`)

`interpolate_rig` fills in intermediate FK rig poses in one undoable `update` op. The pure planner `interpolateRigOps(doc, spriteId, options)` ships in both cores (TS and Go with goldens) and writes the interpolated poses directly into `sprite.rig.poses`. Because the document schema does not change, live `spriteRaster`, `bake_rig`, `preview_animation`, export JSON, and the web `PixelRig` panel work with the result right away. The core stays agnostic to anatomy, with no hardcoded humanoid cycle presets.

The planner reads either explicit sparse `keyframes` or the already-posed frames in the target range or `tag`, and supports:

- Shortest-arc angular interpolation (`shortest-angle`).
- Easing curves: `linear`, `ease-in`, `ease-out`, `ease-in-out`, and `overshoot`.
- `loop: true`, which treats frame `end + 1` as wrapping back to the first keyframe.
- `lockBones` for world-space stabilization (such as `fixed-head`), counter-rotating listed bones against accumulated parent rotation.
- Optional `linkCelsFrom` matching `pose_rig`.

### Slice 4: Pixel-art-aware rotation and post-bake cleanup (`PAP-A-194`)

#### RotSprite rotation filter

`sprite.rig` adds an optional `rotationFilter?: "nearest" | "rotsprite"` field, defaulting to `"nearest"` so existing documents and goldens stay identical byte for byte. When set to `"rotsprite"`, both live `spriteRaster` and `bake_rig` run the same deterministic integer RotSprite sampler: a 3× Scale3x/AdvMAME3x upscale, inverse rotation, and a deterministic 3× majority/center downsample. This preserves ADR 0022's exact parity invariant (`spriteRaster(bakedDoc) === spriteRaster(liveDoc)`).

#### Post-bake cleanup flags

`bake_rig` adds three optional non-destructive post-processing flags:

- `cleanupOrphans`: removes isolated 1 px specks produced by rotation on each baked layer cel.
- `postOutline`: draws a 1 px exterior silhouette outline across the composed sprite onto a dedicated `"Outline"` `sprite_layer`, leaving individual part layers editable without double internal seams.
- `smear`: draws motion-smear arcs between consecutive frame tip positions of selected bones onto a dedicated `"Smear"` `sprite_layer` using chosen palette indices or colors.

### Slice 5: Grid recovery and shared-palette quantization on import (`pixelate`, `PAP-A-195`)

`import_sprite` (MCP) and `POST /api/sprite/import` (HTTP) accept an optional `pixelate` block written in pure Go, reusing `server/internal/vision` (`edge.go`, `quantize.go`, `color.go`).

Sampling modes (`mode`):

- `"auto_grid"`: detects the native pixel step through gradient projection and k-centroid cell sampling.
- `"k_centroid"`: downscales to explicit `targetWidth`/`targetHeight` through cell k-centroid sampling.
- `"pixeloe"`: preserves local high-contrast outlines before downscaling.

Alpha and palette options:

- `cleanAlpha` (default `true`): applies a binary alpha threshold.
- `maxColors` (default `24` when no explicit `palette` is supplied).
- `sharedPalette` (default `true`): extracts one shared OKLab palette across every frame in the sheet or list before indexing, eliminating per-frame quantization flicker.

## Consequences

- Slices 1, 2, 3, and 5 require zero document schema changes. Slice 4 adds a single optional defaulted field (`rig.rotationFilter`) with zero impact on existing sprites.
- Every new core helper and planner ships in both `packages/core` and `server/internal/core`, with golden fixtures in `server/internal/core/testdata/golden.json`.
- Worst-case performance budgets are added per slice in `packages/e2e/test/perf/`, starting with `spriteAuditMs` in Slice 1.
- UI surfaces (on-canvas bone dragging, reframe and interpolate dialogs, pixel-perfect, selection, and symmetry tools) follow in design-first PRs drawn in Paprika over MCP.
