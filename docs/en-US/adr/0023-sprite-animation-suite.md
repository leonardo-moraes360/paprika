🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0023-suite-animacao-sprites.md)

# ADR 0023: Pixel art animation suite (onion skin, filmstrip verification, and engine presets)

- Status: Accepted (2026-12-04)
- Date: 2026-12-04
- Code: `packages/core` (`spriteAnim.ts`, `index.ts`), Go port in `server/internal/core` (`spriteanim.go`, `sprite_golden_test.go`), `server/internal/export` (`sprite.go`, `sprite_filmstrip.go`, `sprite_godot.go`), `server/internal/server` (`mcp.go`, `mcp_sprite.go`, `mcp_anim.go`, `http.go`), `server/contract/mcp.json`
- Related: [ADR 0013: Sprite nodes](0013-sprite-nodes.md), [ADR 0022: Pixel art rigging and skeleton](0022-sprite-rigging.md)

## Context

Sprites in Paprika already model frames with per-frame durations, named animation tags (`forward`, `reverse`, `pingpong`, `pingpong_reverse`, `repeat`), linked cels (ADR 0013), and live cutout FK rigging with per-frame bone poses (ADR 0022). Three gaps remained for visual verification and game engine delivery:

1. Onion skin was not configurable in core or screenshots. `render_screenshot` rendered a single frame (`frame: N`), and the web canvas overlay showed only `frame - 1` at a fixed 25% opacity, without tinting, look-ahead frames, loop wrapping, or server-side parity.
2. Multi-frame animations could not be inspected in one view. Checking a cycle over MCP meant calling `render_screenshot` once per frame or exporting a raw sprite sheet without checkerboard contrast, frame and duration labels, playback-order expansion, or rig bone overlays.
3. Game engine export presets were limited. `export_sprite` emitted Paprika JSON and Aseprite JSON (with an empty `layers` list and without tag `repeat`), and it did not include animation playback summaries (FPS, total duration, loop flag) or native Godot 4 `SpriteFrames` (`.tres`) resources.

Following the same delivery order as ADR 0022, this decision covers the core animation helpers (TypeScript and Go with golden parity), MCP tools, and export presets first. Pixel edit mode UI updates (configurable onion skin controls, timeline preview, and export dialog presets) are planned for a follow-up design-first slice.

## Decision

### 1. Canonical playback sequence (`spritePlaySequence`)

TypeScript exposes `spritePlaySequence(doc, spriteId, tag?)` and Go exposes `SpritePlaySequence(doc, spriteID, tag)`. For a full sprite or a named tag, the helper resolves frame indices in playback order and expands `forward`, `reverse`, `pingpong` (`[0..n-1, n-2..1]`), and `pingpong_reverse` (`[n-1..0, 1..n-2]`).

It also computes four playback fields:

- `totalDurationMs`: sum of frame durations across the playback sequence
- `fps`: `round4(frames.length * 1000 / totalDurationMs)`
- `repeat`: `tag.repeat` or `null`
- `loop`: `repeat !== 1`

To match the core schema, `create_sprite` and `edit_frames` also accept an optional `repeat` (`0..65535`) on tags.

### 2. Deterministic configurable onion skin (`spriteOnionRaster` and `spriteOnionFrameDoc`)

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

#### Rig support and renderer compatibility

Every ghost frame goes through `spriteRaster`, so live FK bone poses from ADR 0022 appear in onion skin automatically without separate rig code.

Renderer protocols stay unchanged. `spriteOnionFrameDoc` creates a temporary render copy of the document and replaces each sprite with a single RGBA `sprite_layer` at frame `"0"` holding the composited onion-skin pixels. It strips `rig` on that copy so poses are not applied twice. Because of that, `render_screenshot`, `/api/screenshot`, `paprika-render`, and Chromium all produce identical onion-skin output.

#### Integer math for TS/Go parity

To keep TypeScript and Go output identical, compositing uses integer arithmetic:

- Base ghost alpha byte: $A_0 = \lfloor \text{clamp}(\text{opacity}, 0.05, 0.95) \times 255 + 0.5 \rfloor$.
- Per-distance alpha for a side with `count` ghosts at distance $d \in [1, \text{count}]$ (composited from farthest to nearest): $A_d = \max(1, \lfloor A_0 \cdot (\text{count} + 1 - d) / \text{count} \rfloor)$.
- Tinted RGB channels when `tint` is enabled, blended with tint color $(T_r, T_g, T_b)$ via integer rounding: $c' = \lfloor (90 c + 165 T + 127) / 255 \rfloor$.
- Effective ghost alpha is `div255(srcA * A_d)`, composited from back to front (`before` from farthest to nearest, then `after` from farthest to nearest, then the active `frame` at full opacity on top) using the same Porter-Duff `over` integer blend as `spriteRaster`.

### 3. Filmstrip visual verification (`preview_animation` and `export_sprite` `format: "filmstrip"`)

#### Filmstrip format in `export_sprite`

`export_sprite` adds `format: "filmstrip"` (also available at `GET /api/sprite?format=filmstrip`) and writes `<base>-filmstrip.png`:

- Each frame renders on a transparency checkerboard at integer `scale` (auto-scaled to at least 64 px per cell when omitted in `preview_animation`).
- Frames wrap into a grid (`columns`, default up to 8 columns) with per-cell headers showing the frame index (`#0`, `#1`, ...), duration (`100ms`), and tag name when scoped to a tag.
- Options include `playOrder` to expand tag playback order, `onion` to apply onion skin to each cell, and `showRig` to draw ADR 0022 FK bones and joint pivots computed by `RigWorldBones` over each cell.

#### Single-call inspection with `preview_animation`

`preview_animation` is a read-only MCP tool (`readOnlyHint: true`) for visual and diagnostic inspection of an animation cycle in one call. It defaults to `playOrder: true`, an auto-readable cell scale, and `showRig: true` when the sprite has a rig.

The tool returns the filmstrip PNG (inline or saved to `path`) along with `structuredContent` reporting:

- The playback sequence, `totalDurationMs`, `fps`, `loop`, and `repeat`
- Summaries of all tags and the rig
- `staticTransitions`: consecutive playback steps with byte-identical rasters, which flag unintended freezes or missing cel edits

### 4. Game engine export presets (`paprika`, `aseprite`, `godot`)

`export_sprite` and `GET /api/sprite` extend the `json` parameter to `"paprika" | "aseprite" | "godot"` (default `"paprika"`).

#### `paprika`

`paprika` preserves all existing fields (`image`, `size`, `frameSize`, `scale`, `frames`, `tags`, and ADR 0022's `rig`), includes `repeat` on tags when set, and adds an `animations` summary list (`name`, `frames` in playback order, `direction`, `repeat`, `loop`, `totalDurationMs`, `fps`).

#### `aseprite`

`aseprite` populates `meta.layers` with the sprite's actual non-reference `sprite_layer` entries (`{ name, opacity, blendMode: "normal" }`) and emits `repeat` as a string on `meta.frameTags` when present, following the Aseprite JSON specification.

#### `godot`

`godot` writes `<base>-sheet.png` and `<base>.tres` (`text/plain; charset=utf-8`), a Godot 4 `SpriteFrames` resource (`[gd_resource type="SpriteFrames" format=3]`). The `.tres` file includes:

- An `ExtResource` for the sheet texture
- One `AtlasTexture` sub-resource per frame rectangle
- One animation entry per tag (or `"default"` when untagged), preserving playback direction (`reverse`, `pingpong`, `pingpong_reverse`), `loop` (`repeat !== 1`), `speed` (FPS), and per-frame `duration` multipliers

## Consequences

- No document schema changes: existing `.paprika.json` documents, SQLite rows, and sync payloads stay untouched, and sprites without tags or rigs incur no extra overhead.
- Golden fixtures in `server/internal/core/testdata/golden.json` lock TS/Go parity for `spriteOnionRaster`, `spriteOnionFrameDoc`, and `spritePlaySequence`.
- `packages/e2e/test/perf/` enforces a worst-case performance budget (`spriteOnionFrameMs`: 256×256, 8 layers × 24 frames, onion `before: 2, after: 2, tint: true`).
- Pixel edit mode UI (onion skin popover, floating animation preview, tag/`repeat` editor, and the Godot export option in the Export dialog) stays in a follow-up design-first PR drawn in Paprika over MCP.
