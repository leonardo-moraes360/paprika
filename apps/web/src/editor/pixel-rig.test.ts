import { applyOps, createDocument, encodeCel, spriteRaster, type Document, type Op, type SpriteNode } from "@paprika/core";
import { describe, expect, it } from "vitest";
import {
  addBoneOps,
  bakeRigAllOps,
  bakeRigFrameOps,
  bindLayerOps,
  deleteBoneOps,
  poseBoneOps,
  resetFramePoseOps,
  updateBoneOps,
} from "./pixel-rig";

function baseSpriteDoc(): Document {
  const ops: Op[] = [
    {
      op: "create",
      node: {
        type: "sprite",
        id: "s",
        name: "Hero",
        gridWidth: 8,
        gridHeight: 8,
        palette: [{ color: "#00000000" }, { color: "#ff0000" }],
        frames: [{ duration: 100 }, { duration: 100 }],
        children: [
          {
            type: "sprite_layer",
            id: "l0",
            name: "Body",
            cels: {
              "0": { x: 2, y: 2, w: 2, h: 2, data: encodeCel(Uint8Array.of(1, 1, 1, 1), 1) },
              "1": { link: 0 },
            },
          },
        ],
      },
    } as unknown as Op,
  ];
  return applyOps(createDocument("Rig", "d"), ops).doc;
}

describe("pixel-rig op builders", () => {
  it("adds root and child bones, updates fields while preventing cycles, poses, binds, bakes, and deletes cleanly", () => {
    let doc = baseSpriteDoc();

    // Add root bone
    const r1 = addBoneOps(doc, "s", null)!;
    expect(r1.boneId).toBe("bone-1");
    doc = applyOps(doc, r1.ops).doc;
    expect((doc.nodes.s as SpriteNode).rig?.bones).toHaveLength(1);

    // Add child bone
    const r2 = addBoneOps(doc, "s", "bone-1")!;
    expect(r2.boneId).toBe("bone-2");
    doc = applyOps(doc, r2.ops).doc;
    expect((doc.nodes.s as SpriteNode).rig?.bones[1]?.parentId).toBe("bone-1");

    // Reject reparenting root under its own child (cycle)
    expect(updateBoneOps(doc, "s", "bone-1", { parentId: "bone-2" })).toBeNull();

    // Rename & edit rest coords
    const upd = updateBoneOps(doc, "s", "bone-1", { name: "Hip", x: 3, y: 3, rotation: 0, length: 3 })!;
    doc = applyOps(doc, upd).doc;
    expect((doc.nodes.s as SpriteNode).rig?.bones[0]).toMatchObject({ name: "Hip", x: 3, y: 3, length: 3 });

    // Bind layer
    doc = applyOps(doc, bindLayerOps("l0", "bone-1")).doc;
    expect((doc.nodes.l0 as { boneId?: string }).boneId).toBe("bone-1");

    // Pose bone on frame 1 (merge dx + rotation)
    doc = applyOps(doc, poseBoneOps(doc, "s", 1, "bone-1", { dx: 2 })!).doc;
    doc = applyOps(doc, poseBoneOps(doc, "s", 1, "bone-1", { rotation: 90 })!).doc;
    expect((doc.nodes.s as SpriteNode).rig?.poses["1"]?.["bone-1"]).toEqual({ dx: 2, rotation: 90 });

    // Bake frame 1 keeps rig and preserves pixel-for-pixel raster
    const liveF1 = [...spriteRaster(doc, "s", 1).data];
    const bakeF1 = bakeRigFrameOps(doc, "s", 1)!;
    const bakedOne = applyOps(doc, bakeF1).doc;
    expect((bakedOne.nodes.s as SpriteNode).rig).toBeDefined();
    expect((bakedOne.nodes.s as SpriteNode).rig?.poses["1"]).toBeUndefined();
    expect([...spriteRaster(bakedOne, "s", 1).data]).toEqual(liveF1);

    // Bake all clears rig & bindings while matching live raster
    const bakeAll = bakeRigAllOps(doc, "s")!;
    const bakedAllDoc = applyOps(doc, bakeAll).doc;
    expect((bakedAllDoc.nodes.s as SpriteNode).rig).toBeUndefined();
    expect((bakedAllDoc.nodes.l0 as { boneId?: string }).boneId).toBeUndefined();
    expect([...spriteRaster(bakedAllDoc, "s", 1).data]).toEqual(liveF1);

    // Reset frame pose
    const resetDoc = applyOps(doc, resetFramePoseOps(doc, "s", 1)!).doc;
    expect((resetDoc.nodes.s as SpriteNode).rig?.poses["1"]).toBeUndefined();

    // Deleting bone-1 reparents bone-2 to null, unbinds l0, and keeps rig; deleting bone-2 removes rig
    doc = applyOps(doc, deleteBoneOps(doc, "s", "bone-1")!).doc;
    expect((doc.nodes.l0 as { boneId?: string }).boneId).toBeUndefined();
    expect((doc.nodes.s as SpriteNode).rig?.bones).toHaveLength(1);
    expect((doc.nodes.s as SpriteNode).rig?.bones[0]?.parentId).toBeNull();

    doc = applyOps(doc, deleteBoneOps(doc, "s", "bone-2")!).doc;
    expect((doc.nodes.s as SpriteNode).rig).toBeUndefined();
  });
});
