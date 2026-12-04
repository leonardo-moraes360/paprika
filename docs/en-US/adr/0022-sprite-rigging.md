🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0022-rigging-de-sprites.md)

# ADR 0022: Pixel art rigging and skeleton

- **Status:** Accepted (2026-12-04)
- **Date:** 2026-12-04
- **Code:** `packages/core` (`schema.ts`, `sprite.ts`, `spriteRig.ts`, `spriteOps.ts`), the Go port in `server/internal/core` (`schema_sprite.go`, `sprite.go`, `spriterig.go`, `spriteops.go`), `server/internal/export/sprite.go`, `server/contract/mcp.json`, `server/internal/server/mcp_rig.go`
- **Related:** [ADR 0013: Sprite nodes](0013-sprite-nodes.md)

## Context

Sprites in Paprika (ADR 0013) hold a fixed pixel grid, a palette, frames, tags, and `sprite_layer` children with sparse RLE-encoded cels. Animating a multi-part character (head, torso, arms, legs, weapons) by hand requires redrawing or manually shifting every frame's cels, and agents have no way to pose a character hierarchically across frames.

Pixel art rigging needs to stay faithful to crisp pixel edges, fit cleanly into the existing `sprite` + `sprite_layer` node tree, preserve deterministic byte-for-byte parity between TypeScript and Go (`spriteRaster`), and let artists or agents switch back to per-pixel hand cleanup at any time.

## Decision

### 1. Cutout layer-bound skeleton with Forward Kinematics (FK)

A `sprite` gains an optional `rig` field and a `sprite_layer` gains an optional `boneId` field:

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

- **Zero overhead for non-rigged sprites.** When `rig` is omitted, documents, goldens, and `spriteRaster` are completely unchanged.
- **Validation.** Both cores reject duplicate bone IDs, missing `parentId` references, cycles in the bone hierarchy, pose frame keys past `frames.length - 1`, poses referencing unknown bone IDs, and `sprite_layer.boneId` referencing a missing rig or bone.
- **Frame operations (`sprite_frames`).** Inserting, duplicating, moving, or deleting frames re-keys `rig.poses` in lockstep with layer cels, with exact undo/redo inverses.

### 2. Live FK evaluation in `spriteRaster`

Layers are painted in the sprite's rest pose. On any frame `f`, `spriteRaster` evaluates each bone in topological order (parents before children):

- **Rest world transform** $R(b) = \text{compose}(R(\text{parent}), (b.x, b.y, b.\text{rotation}))$.
- **Posed world transform** $P(b) = \text{compose}(P(\text{parent}), (b.x + p.dx, b.y + p.dy, b.\text{rotation} + p.\text{rotation}))$.
- **Layer delta transform:** $\Delta\theta = P_\theta - R_\theta$. When $\Delta\theta = 0$ and $(P_x, P_y) = (R_x, R_y)$, the layer runs the existing fast identity loop.
- **Crisp inverse nearest-neighbor sampling:** For a non-identity transform, `spriteRaster` computes the tight destination bounding box from the cel's four transformed corners and inverse-maps each destination pixel center $(x + 0.5, y + 0.5)$ back into source cel coordinates:
  - $sx = \lfloor R_x + (x + 0.5 - P_x)\cos\Delta\theta + (y + 0.5 - P_y)\sin\Delta\theta + 10^{-9} \rfloor$
  - $sy = \lfloor R_y - (x + 0.5 - P_x)\sin\Delta\theta + (y + 0.5 - P_y)\cos\Delta\theta + 10^{-9} \rfloor$
- **TS/Go determinism:** Exact multiples of 90° use exact integer `(cos, sin)` values; other angles round `cos` and `sin` to 9 decimal places (`1e-9`) and avoid FMA contraction in Go, ensuring byte-for-byte identical rasters across V8 and Go.
- **All surfaces follow automatically:** `spriteFrameDoc` remaps `rig.poses[frame]` to `"0"`, so `render_screenshot`, `export_image`, `export_code`, `export_sprite` (sheet PNG, animated GIF/WebP, per-frame ZIP), DOM canvas, and WASM canvas all render posed frames consistently. `frameComposer` applies the same transform for non-edited layers during pixel preview.

### 3. Baking poses to editable pixel cels (`bakeRigOps`)

Baking transforms each bound layer's cel for the requested frames using the exact same inverse nearest-neighbor sampler (preserving palette indices in indexed mode and raw RGBA in rgba mode) and emits standard `paint` + `update` ops:

- Linked cels pointing to a modified source frame are unlinked first so no unbaked frame changes unexpectedly.
- When baking all frames with `keepRig: false` (default), `boneId` is cleared from layers and `rig` is removed from the sprite.
- When baking a subset of frames or with `keepRig: true`, only the baked frames' entries in `rig.poses` are cleared.
- **Exact parity invariant:** `spriteRaster(bakedDoc, id, f)` is byte-for-byte identical to `spriteRaster(doc, id, f)` for every frame `f`, and the entire bake is one undoable transaction.

### 4. MCP surface and sheet JSON export

Four MCP tools cover rigging workflows:

- `set_rig`: create, update, or clear `rig.bones` and layer `bindings`, returning computed world rest positions and tips.
- `pose_rig`: set or clear bone pose deltas on one frame or across multiple frames in one call, with an optional `linkCelsFrom` convenience to link empty cels of bound layers from a base frame.
- `get_rig`: read-only inspection of bones, bindings, poses, and computed world FK joint/tip positions for rest and an optional frame.
- `bake_rig`: bake posed frames into editable pixel cels.

When exporting a rigged sprite as a `sheet` with `json: "paprika"`, the JSON includes a `rig` object (`bones`, `bindings`, and the exported frames' `poses`) in grid coordinates. Sprites without a rig omit `rig` to keep existing sheet JSON byte-for-byte unchanged.

## Consequences

- No new node types or sync protocol changes: `rig` and `boneId` travel through existing `update` and `sprite_frames` ops, and baking emits standard `paint` + `update` ops.
- Pixel edit mode UI (bone creation/selection overlay, rotation handles, pose timeline lane) is deferred to a follow-up design-first slice drawn in Paprika over MCP before implementation.
- Post-MVP extensions (2-bone IK targets, RotSprite rotation filter, per-pixel weights/regions, continuous keyframe interpolation) can extend `sprite.rig` without breaking this model.
