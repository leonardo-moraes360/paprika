🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0022-rigging-de-sprites.md)

# ADR 0022: Pixel art rigging and skeleton

- Status: Accepted (2026-12-04)
- Date: 2026-12-04
- Code: `packages/core` (`schema.ts`, `sprite.ts`, `spriteRig.ts`, `spriteOps.ts`), the Go port in `server/internal/core` (`schema_sprite.go`, `sprite.go`, `spriterig.go`, `spriteops.go`), `server/internal/export/sprite.go`, `server/contract/mcp.json`, `server/internal/server/mcp_rig.go`
- Related: [ADR 0013: Sprite nodes](0013-sprite-nodes.md)

## Context

Sprites in Paprika (ADR 0013) store a fixed pixel grid, a palette, frames, tags, and `sprite_layer` children with sparse RLE-encoded cels. Animating a multi-part character (head, torso, arms, legs, weapons) by hand requires redrawing or shifting every frame's cels manually, and agents had no way to pose a character hierarchically across frames.

Rigging for pixel art has four requirements:

- Keep pixel edges crisp.
- Fit into the existing `sprite` + `sprite_layer` node tree.
- Keep deterministic byte-for-byte parity between TypeScript and Go (`spriteRaster`).
- Let artists or agents return to per-pixel hand cleanup at any time.

## Decision

### 1. Cutout layer-bound skeleton with forward kinematics (FK)

A `sprite` gains an optional `rig` field, and a `sprite_layer` gains an optional `boneId` field to bind that layer to a bone in its parent sprite's rig. When `rig` is omitted, existing documents, goldens, and `spriteRaster` have zero overhead and stay unchanged.

```text
sprite
  rig?: {
    bones: [                       // up to 64 bones
      {
        id: string,                // [A-Za-z0-9_-]{1,64}, unique within the rig
        name: string,              // 1..100 chars
        parentId: string | null,   // parent bone id (null for root bones)
        x: number,                 // rest joint X (sprite grid coords if root, parent-local if child)
        y: number,                 // rest joint Y (sprite grid coords if root, parent-local if child)
        rotation: number,          // rest angle in degrees (clockwise in screen space: +X right, +Y down)
        length: number,            // bone length in grid pixels (0..1024, for joint tip / UI visualization)
      }
    ],
    poses: {
      "<frameIndex>": {
        "<boneId>": {
          dx?: number,             // local translation delta X relative to rest pose
          dy?: number,             // local translation delta Y relative to rest pose
          rotation?: number,       // local rotation delta in degrees relative to rest pose
        }
      }
    }
  }

sprite_layer
  boneId?: string                  // binds this layer to a bone in the parent sprite's rig
```

#### Validation and frame operations

Both the TypeScript and Go cores reject invalid rigs:

- Duplicate bone IDs
- Missing `parentId` references
- Cycles in the bone hierarchy
- Pose frame keys past `frames.length - 1`
- Poses referencing unknown bone IDs
- `sprite_layer.boneId` referencing a missing rig or bone

Frame operations (`sprite_frames`) that insert, duplicate, move, or delete frames re-key `rig.poses` in lockstep with layer cels, with exact undo/redo inverses.

### 2. Live FK evaluation in `spriteRaster`

Layers are painted in the sprite's rest pose. On any frame `f`, `spriteRaster` evaluates every bone in topological order (parents before children):

- Rest world transform: $R(b) = \text{compose}(R(\text{parent}), (b.x, b.y, b.\text{rotation}))$.
- Posed world transform: $P(b) = \text{compose}(P(\text{parent}), (b.x + p.dx, b.y + p.dy, b.\text{rotation} + p.\text{rotation}))$.
- Layer delta transform: $\Delta\theta = P_\theta - R_\theta$. When $\Delta\theta = 0$ and $(P_x, P_y) = (R_x, R_y)$, the layer takes the existing fast identity loop.

#### Inverse nearest-neighbor sampling and TS/Go determinism

For a non-identity transform, `spriteRaster` computes a tight destination bounding box from the cel's four transformed corners and inverse-maps each destination pixel center $(x + 0.5, y + 0.5)$ back into source cel coordinates:

- $sx = \lfloor R_x + (x + 0.5 - P_x)\cos\Delta\theta + (y + 0.5 - P_y)\sin\Delta\theta + 10^{-9} \rfloor$
- $sy = \lfloor R_y - (x + 0.5 - P_x)\sin\Delta\theta + (y + 0.5 - P_y)\cos\Delta\theta + 10^{-9} \rfloor$

Exact multiples of 90° use exact integer `(cos, sin)` values. Other angles round `cos` and `sin` to 9 decimal places (`1e-9`) and avoid FMA contraction in Go, so V8 and Go produce identical rasters byte for byte.

#### Rendering and export surfaces

Because `spriteFrameDoc` remaps `rig.poses[frame]` to `"0"`, every rendering and export surface handles posed frames automatically: `render_screenshot`, `export_image`, `export_code`, `export_sprite` (sheet PNG, animated GIF/WebP, per-frame ZIP), the DOM canvas, and the WASM canvas. During pixel preview, `frameComposer` applies the same transform to non-edited layers.

### 3. Baking poses to editable pixel cels (`bakeRigOps`)

Baking transforms each bound layer's cel for the requested frames with the exact same inverse nearest-neighbor sampler. It preserves palette indices in indexed mode and raw RGBA in rgba mode, and emits standard `paint` + `update` ops:

- Linked cels pointing to a modified source frame are unlinked first, so unbaked frames do not change unexpectedly.
- Baking all frames with `keepRig: false` (the default) clears `boneId` from layers and removes `rig` from the sprite.
- Baking a subset of frames, or passing `keepRig: true`, clears only the baked frames' entries in `rig.poses`.

For every frame `f`, `spriteRaster(bakedDoc, id, f)` is identical byte for byte to `spriteRaster(doc, id, f)`. The entire bake runs as one undoable transaction.

### 4. MCP tools and sheet JSON export

Four MCP tools cover rigging workflows:

| Tool | Purpose |
| --- | --- |
| `set_rig` | Create, update, or clear `rig.bones` and layer `bindings`, and return computed world rest positions and tips. |
| `pose_rig` | Set or clear bone pose deltas on one or multiple frames in a single call, with optional `linkCelsFrom` to link empty cels of bound layers from a base frame. |
| `get_rig` | Inspect bones, bindings, poses, and computed world FK joint and tip positions for the rest pose and an optional frame (read-only). |
| `bake_rig` | Bake posed frames into editable pixel cels. |

#### Sheet JSON export

When exporting a rigged sprite as a `sheet` with `json: "paprika"`, the JSON includes a `rig` object (`bones`, `bindings`, and the exported frames' `poses`) in grid coordinates. Sprites without a rig omit `rig`, so existing sheet JSON stays identical byte for byte.

## Consequences

- The model adds no new node types and needs no sync protocol changes. Both `rig` and `boneId` travel through existing `update` and `sprite_frames` ops, and baking emits standard `paint` + `update` ops.
- Pixel edit mode UI (bone creation and selection overlay, rotation handles, and a pose timeline lane) is deferred to a follow-up design-first slice, drawn in Paprika over MCP before implementation.
- Post-MVP extensions (2-bone IK targets, a RotSprite rotation filter, per-pixel weights or regions, and continuous keyframe interpolation) can extend `sprite.rig` without breaking this model.
