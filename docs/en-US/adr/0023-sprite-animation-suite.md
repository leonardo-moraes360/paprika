🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0023-suite-animacao-sprites.md)

# ADR 0023: Pixel art animation suite (onion skin, filmstrip verification, and engine presets)

- **Status:** Accepted (2026-12-04)
- **Date:** 2026-12-04
- **Code:** `packages/core` (`spriteAnim.ts`, `index.ts`), the Go port in `server/internal/core` (`spriteanim.go`, `sprite_golden_test.go`), `server/internal/export` (`sprite.go`, `sprite_filmstrip.go`, `sprite_godot.go`), `server/internal/server` (`mcp.go`, `mcp_sprite.go`, `mcp_anim.go`, `http.go`), `server/contract/mcp.json`
- **Related:** [ADR 0013: Sprite nodes](0013-sprite-nodes.md), [ADR 0022: Pixel art rigging and skeleton](0022-sprite-rigging.md)

## Context

Sprites in Paprika already model frames with per-frame durations, named animation tags (`forward`, `reverse`, `pingpong`, `pingpong_reverse`, `repeat`), linked cels (ADR 0013), and live cutout FK rigging with per-frame bone poses (ADR 0022). However, visual verification and engine delivery for animation cycles still have three gaps:

1. **No configurable onion skin in core or screenshots.** `render_screenshot` can render a single frame (`frame: N`), and the web canvas overlay only shows `frame - 1` at fixed 25% opacity with no tint, no look-ahead frames, no loop wrapping, and no server-side parity.
2. **No single-glance cycle inspection.** Inspecting a multi-frame animation over MCP requires calling `render_screenshot` once per frame or exporting a raw sprite sheet without checkerboard contrast, frame/duration labels, playback-order expansion, or rig bone overlays.
3. **Limited game engine export presets.** `export_sprite` emits Paprika JSON and Aseprite JSON (with an empty `layers` list and without tag `repeat`), but does not emit animation playback summaries (FPS, total duration, loop flag) or native Godot 4 `SpriteFrames` (`.tres`) resources.

Following the same delivery order as ADR 0022, this ADR establishes the core animation helpers (TypeScript + Go with golden parity), MCP tools, and export presets first, leaving pixel edit mode UI updates (configurable onion skin controls, timeline preview, export dialog presets) to a follow-up design-first slice.

## Decision

### 1. Canonical playback sequence (`spritePlaySequence`)

Both cores expose `spritePlaySequence(doc, spriteId, tag?)` (TS) and `SpritePlaySequence(doc, spriteID, tag)` (Go):

- Resolves the frame indices in playback order for the full sprite or for a named tag, expanding `forward`, `reverse`, `pingpong` (`[0..n-1, n-2..1]`), and `pingpong_reverse` (`[n-1..0, 1..n-2]`).
- Computes `totalDurationMs` (sum of durations across the playback sequence), `fps` (`round4(frames.length * 1000 / totalDurationMs)`), `repeat` (`tag.repeat` or `null`), and `loop` (`repeat !== 1`).
- Keeps `create_sprite` and `edit_frames` aligned with the core schema by accepting optional `repeat` (`0..65535`) on tags.

### 2. Deterministic configurable onion skin (`spriteOnionRaster` & `spriteOnionFrameDoc`)

Both cores expose `spriteOnionRaster(doc, spriteId, frame, options?)` and `spriteOnionFrameDoc(doc, frame, options?)`:

```text
SpriteOnionOptions
  before?: number        // 0..8 previous frames (default 1)
  after?: number         // 0..8 next frames (default 1)
  opacity?: number       // 0.05..0.95 base ghost opacity at distance 1 (default 0.35)
  tint?: boolean         // true (default): tint previous warm (#e11d48) and next cool (#2563eb)
  beforeColor?: string   // #rgb or #rrggbb (default "#e11d48")
  afterColor?: string    // #rgb or #rrggbb (default "#2563eb")
  loop?: boolean         // wrap neighbors inside the frame/tag range (default false)
  tag?: string           // optional tag range used for clamping and loop wrapping
```

- **Integer math for TS/Go parity:**
  - Base ghost alpha byte: $A_0 = \lfloor \text{clamp}(\text{opacity}, 0.05, 0.95) \times 255 + 0.5 \rfloor$.
  - For a side with `count` ghosts at distance $d \in [1, \text{count}]$ (composited farthest-first): $A_d = \max(1, \lfloor A_0 \cdot (\text{count} + 1 - d) / \text{count} \rfloor)$.
  - When `tint` is enabled, each RGB channel blends with the tint color $(T_r, T_g, T_b)$ via integer rounding: $c' = \lfloor (90 c + 165 T + 127) / 255 \rfloor$.
  - Effective ghost alpha is `div255(srcA * A_d)`, composited back-to-front (`before` farthest→nearest, then `after` farthest→nearest, then the active `frame` at full opacity on top) using the same Porter-Duff `over` integer blend as `spriteRaster`.
- **Automatic rig support (ADR 0022):** Every ghost frame is rasterized through `spriteRaster`, so live FK bone poses appear automatically in onion skin without any special casing.
- **Zero renderer protocol changes:** `spriteOnionFrameDoc` replaces each sprite in a temporary render copy with a single RGBA `sprite_layer` at frame `"0"` holding the onion-composited pixels (and strips `rig` on that copy so poses are not applied twice). `render_screenshot`, `/api/screenshot`, `paprika-render`, and Chromium all render onion skin identically.

### 3. Filmstrip visual verification (`preview_animation` & `export_sprite` `format: "filmstrip"`)

- **`export_sprite`** gains `format: "filmstrip"` (also available on `GET /api/sprite?format=filmstrip`), producing `<base>-filmstrip.png`:
  - Renders each frame on a crisp transparency checkerboard at integer `scale` (auto-scaled to at least 64 px per cell when omitted in `preview_animation`).
  - Wraps frames into a grid (`columns`, default up to 8 columns for filmstrip) with per-cell headers showing frame index (`#0`, `#1`, …), duration (`100ms`), and tag name when scoped.
  - Supports `playOrder` (expand tag playback order), `onion` (apply onion skin to each cell), and `showRig` (draw ADR 0022 FK bones and joint pivots computed by `RigWorldBones` over each cell).
- **`preview_animation`** (read-only MCP tool, `readOnlyHint: true`):
  - Single-call visual + diagnostic inspection of an animation cycle. Defaults to `playOrder: true`, auto-readable cell scale, and `showRig: true` when the sprite has a rig.
  - Returns the filmstrip PNG (inline or saved to `path`) plus `structuredContent` reporting the playback sequence, `totalDurationMs`, `fps`, `loop`, `repeat`, all tag summaries, rig summary, and `staticTransitions` (consecutive playback steps with byte-identical rasters, catching unintended freezes or missing cel edits).

### 4. Game engine export presets (`paprika`, `aseprite`, `godot`)

`export_sprite` (and `GET /api/sprite`) extends `json` to `"paprika" | "aseprite" | "godot"` (default `"paprika"`):

- **`paprika`**: preserves all existing fields (`image`, `size`, `frameSize`, `scale`, `frames`, `tags`, and ADR 0022's `rig`), adds `repeat` on tags when set, and adds an `animations` summary list (`name`, `frames` in playback order, `direction`, `repeat`, `loop`, `totalDurationMs`, `fps`).
- **`aseprite`**: populates `meta.layers` with the sprite's actual non-reference `sprite_layer` entries (`{ name, opacity, blendMode: "normal" }`) and emits `repeat` as a string on `meta.frameTags` when present, matching the Aseprite JSON specification.
- **`godot`**: writes `<base>-sheet.png` and `<base>.tres` (`text/plain; charset=utf-8`), a Godot 4 `SpriteFrames` resource (`[gd_resource type="SpriteFrames" format=3]`) with an `ExtResource` for the sheet texture, one `AtlasTexture` sub-resource per frame rect, and one animation entry per tag (or `"default"` when untagged) honoring playback direction (`reverse`, `pingpong`, `pingpong_reverse`), `loop` (`repeat !== 1`), `speed` (FPS), and per-frame `duration` multipliers.

## Consequences

- Zero document schema changes: existing `.paprika.json` documents, SQLite rows, and sync payloads stay untouched, and sprites without tags or rigs pay zero overhead.
- `spriteOnionRaster`, `spriteOnionFrameDoc`, and `spritePlaySequence` are locked by golden fixtures in `server/internal/core/testdata/golden.json`.
- A worst-case perf budget (`spriteOnionFrameMs`: 256×256, 8 layers × 24 frames, onion `before: 2, after: 2, tint: true`) is enforced in `packages/e2e/test/perf/`.
- Pixel edit mode UI (onion skin popover, floating animation preview, tag/repeat editor, Godot export option in the Export dialog) is deferred to a follow-up design-first PR drawn in Paprika over MCP.
