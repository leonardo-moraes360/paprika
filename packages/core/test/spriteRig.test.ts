import { describe, expect, it } from "vitest";
import {
  applyOps,
  bakeRigOps,
  createDocument,
  encodeCel,
  frameComposer,
  rigLayerTransforms,
  rigWorldBones,
  spriteFrameDoc,
  spriteRaster,
  spriteRasterInputs,
  sameInputs,
  type Document,
  type SpriteNode,
} from "../src/index.js";

const cel = (x: number, y: number, w: number, h: number, px: number[], bpp = 1) => ({
  x,
  y,
  w,
  h,
  data: encodeCel(Uint8Array.from(px), bpp),
});

function pixelAt(doc: Document, id: string, frame: number, x: number, y: number): number[] {
  const r = spriteRaster(doc, id, frame);
  const o = (y * r.width + x) * 4;
  return [...r.data.slice(o, o + 4)];
}

function makeRiggedDoc(): Document {
  return applyOps(createDocument("RigTest", "r1"), [
    {
      op: "create",
      node: {
        type: "sprite",
        id: "hero",
        name: "Hero",
        width: 80,
        height: 80,
        gridWidth: 10,
        gridHeight: 10,
        palette: [{ color: "#00000000" }, { color: "#ff0000" }, { color: "#0000ff" }, { color: "#00ff00" }],
        frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
        rig: {
          bones: [
            { id: "root", name: "Root", parentId: null, x: 5, y: 5, rotation: 0, length: 3 },
            { id: "arm", name: "Arm", parentId: "root", x: 1, y: 0, rotation: 0, length: 2 },
          ],
          poses: {
            "1": { root: { dx: 1, dy: 0, rotation: 90 } },
            "2": { root: { dx: 0, dy: -1 }, arm: { rotation: 90 } },
          },
        },
        children: [
          {
            type: "sprite_layer",
            id: "torso",
            name: "Torso",
            boneId: "root",
            cels: {
              "0": cel(5, 5, 2, 1, [1, 1]),
              "1": { link: 0 },
              "2": { link: 0 },
            },
          },
          {
            type: "sprite_layer",
            id: "arm-layer",
            name: "Arm",
            boneId: "arm",
            cels: {
              "0": cel(6, 5, 2, 1, [2, 3]),
              "1": { link: 0 },
              "2": { link: 0 },
            },
          },
        ],
      },
    },
  ]).doc;
}

describe("sprite rigging validation", () => {
  it("rejects duplicate bone ids, missing parents, cycles, out-of-range pose frames, unknown pose bones and unknown layer boneId", () => {
    const base = createDocument("Bad", "b1");
    const mk = (rig: unknown, extraLayer: Record<string, unknown> = {}) => [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "s",
          gridWidth: 8,
          gridHeight: 8,
          frames: [{ duration: 100 }],
          ...(rig !== undefined ? { rig } : {}),
          children: [{ type: "sprite_layer", id: "l", ...extraLayer }],
        },
      },
    ];

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A" }, { id: "a", name: "A2" }] })),
    ).toThrow('duplicate bone id "a"');

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A", parentId: "missing" }] })),
    ).toThrow('bone "a" references missing parent bone "missing"');

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A", parentId: "a" }] })),
    ).toThrow('bone "a" is part of a cycle');

    expect(() =>
      applyOps(
        base,
        mk({
          bones: [
            { id: "a", name: "A", parentId: "b" },
            { id: "b", name: "B", parentId: "a" },
          ],
        }),
      ),
    ).toThrow('bone "a" is part of a cycle');

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A" }], poses: { "1": { a: { rotation: 10 } } } })),
    ).toThrow("pose for frame 1 is past the last frame (the sprite has 1 frame(s))");

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A" }], poses: { "0": { ghost: { rotation: 10 } } } })),
    ).toThrow('pose for frame 0 references unknown bone "ghost"');

    expect(() => applyOps(base, mk(undefined, { boneId: "a" }))).toThrow(
      'sprite layer "l" references unknown bone "a"',
    );

    expect(() =>
      applyOps(base, mk({ bones: [{ id: "a", name: "A" }] }, { boneId: "b" })),
    ).toThrow('sprite layer "l" references unknown bone "b"');
  });

  it("forbids removing a rig while a layer still binds to one of its bones", () => {
    const doc = makeRiggedDoc();
    expect(() => applyOps(doc, [{ op: "update", id: "hero", props: { rig: null } }])).toThrow(
      'sprite layer "torso" references unknown bone "root"',
    );
  });
});

describe("sprite FK kinematics and live rasterization", () => {
  it("computes hierarchical world bone positions and tips for rest and posed frames", () => {
    const doc = makeRiggedDoc();
    const rig = (doc.nodes.hero as SpriteNode).rig!;
    const rest = rigWorldBones(rig);
    expect(rest).toEqual([
      { id: "root", name: "Root", parentId: null, x: 5, y: 5, rotation: 0, length: 3, tipX: 8, tipY: 5 },
      { id: "arm", name: "Arm", parentId: "root", x: 6, y: 5, rotation: 0, length: 2, tipX: 8, tipY: 5 },
    ]);

    // Frame 1: root shifts +1 in X and rotates 90 deg clockwise (+X -> +Y).
    const f1 = rigWorldBones(rig, 1);
    expect(f1).toEqual([
      { id: "root", name: "Root", parentId: null, x: 6, y: 5, rotation: 90, length: 3, tipX: 6, tipY: 8 },
      { id: "arm", name: "Arm", parentId: "root", x: 6, y: 6, rotation: 90, length: 2, tipX: 6, tipY: 8 },
    ]);

    // Frame 2: root shifts -1 in Y, child arm rotates +90 deg around its own joint (6, 4).
    const f2 = rigWorldBones(rig, 2);
    expect(f2).toEqual([
      { id: "root", name: "Root", parentId: null, x: 5, y: 4, rotation: 0, length: 3, tipX: 8, tipY: 4 },
      { id: "arm", name: "Arm", parentId: "root", x: 6, y: 4, rotation: 90, length: 2, tipX: 6, tipY: 6 },
    ]);

    const t0 = rigLayerTransforms(rig, 0);
    expect(t0.get("root")?.identity).toBe(true);
    expect(t0.get("arm")?.identity).toBe(true);
  });

  it("renders posed cutout layers live in spriteRaster, frameComposer, and spriteFrameDoc", () => {
    const doc = makeRiggedDoc();

    // Frame 0 (rest): torso red at (5,5),(6,5); arm overrides (6,5) blue and (7,5) green.
    expect(pixelAt(doc, "hero", 0, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(doc, "hero", 0, 6, 5)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(doc, "hero", 0, 7, 5)).toEqual([0, 255, 0, 255]);

    // Frame 1: root moved to (6,5) and rotated 90 deg clockwise around (5,5):
    // Source pixel (5,5) center (5.5, 5.5) offset (+0.5, +0.5) -> rotated (-0.5, +0.5) around (6,5) -> center (5.5, 5.5) => pixel (5,5).
    // Source pixel (6,5) center (6.5, 5.5) offset (+1.5, +0.5) -> rotated (-0.5, +1.5) around (6,5) -> center (5.5, 6.5) => pixel (5,6).
    // Source pixel (7,5) center (7.5, 5.5) offset (+2.5, +0.5) -> rotated (-0.5, +2.5) around (6,5) -> center (5.5, 7.5) => pixel (5,7).
    expect(pixelAt(doc, "hero", 1, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(doc, "hero", 1, 5, 6)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(doc, "hero", 1, 5, 7)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(doc, "hero", 1, 7, 5)).toEqual([0, 0, 0, 0]);

    // Frame 2: torso shifted up 1 -> (5,4) red, (6,4) red; arm rotated 90 deg around (6,4):
    // arm pixel (6,5) offset (+0.5, +0.5) from (6,5) -> (-0.5, +0.5) from (6,4) -> (5.5, 4.5) => pixel (5,4) blue!
    // arm pixel (7,5) offset (+1.5, +0.5) from (6,5) -> (-0.5, +1.5) from (6,4) -> (5.5, 5.5) => pixel (5,5) green!
    expect(pixelAt(doc, "hero", 2, 5, 4)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(doc, "hero", 2, 6, 4)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(doc, "hero", 2, 5, 5)).toEqual([0, 255, 0, 255]);

    // spriteFrameDoc remaps poses[frame] to frame 0
    for (const f of [0, 1, 2]) {
      const fd = spriteFrameDoc(doc, f);
      expect([...spriteRaster(fd, "hero", 0).data]).toEqual([...spriteRaster(doc, "hero", f).data]);
    }

    // frameComposer matches spriteRaster on every pixel of every frame
    for (const f of [0, 1, 2]) {
      const comp = frameComposer(doc, "hero", f);
      const out = new Uint8Array(comp.width * comp.height * 4);
      for (let y = 0; y < comp.height; y++) {
        for (let x = 0; x < comp.width; x++) comp.pixel(x, y, "torso", null, out);
      }
      expect([...out]).toEqual([...spriteRaster(doc, "hero", f).data]);
    }
  });

  it("invalidates spriteRasterInputs when rig poses change", () => {
    const doc = makeRiggedDoc();
    const before = spriteRasterInputs(doc, "hero");
    const next = applyOps(doc, [
      {
        op: "update",
        id: "hero",
        props: {
          rig: {
            ...(doc.nodes.hero as SpriteNode).rig!,
            poses: { "0": { root: { dx: 2 } } },
          },
        },
      },
    ]).doc;
    const after = spriteRasterInputs(next, "hero");
    expect(sameInputs(before, after)).toBe(false);
  });
});

describe("sprite_frames re-keys rig poses with exact undo/redo", () => {
  it("handles insert, duplicate, move and delete", () => {
    const doc = makeRiggedDoc();
    const actions = [
      [{ op: "sprite_frames", id: "hero", action: "insert", at: 1, count: 2 }],
      [{ op: "sprite_frames", id: "hero", action: "duplicate", at: 1, count: 1 }],
      [{ op: "sprite_frames", id: "hero", action: "move", at: 2, count: 1, to: 0 }],
      [{ op: "sprite_frames", id: "hero", action: "delete", at: 1, count: 1 }],
      [{ op: "sprite_frames", id: "hero", action: "delete", at: 0, count: 1 }],
    ];
    for (const ops of actions) {
      const r = applyOps(doc, ops);
      const back = applyOps(r.doc, r.inverse);
      expect(back.doc.nodes).toEqual(doc.nodes);
      const redo = applyOps(back.doc, back.inverse);
      expect(redo.doc.nodes).toEqual(r.doc.nodes);
    }

    // Check exact pose keys after duplicate at 1 (copies frame 1's pose to frame 2, shifts frame 2's pose to frame 3)
    const dup = applyOps(doc, [{ op: "sprite_frames", id: "hero", action: "duplicate", at: 1, count: 1 }]).doc;
    const rig = (dup.nodes.hero as SpriteNode).rig!;
    expect(Object.keys(rig.poses)).toEqual(["1", "2", "3"]);
    expect(rig.poses["2"]).toEqual(rig.poses["1"]);
    expect(rig.poses["3"]).toEqual((doc.nodes.hero as SpriteNode).rig!.poses["2"]);
  });
});

describe("bakeRigOps", () => {
  it("bakes all frames pixel-for-pixel identically to live spriteRaster, clears rig, and undoes cleanly", () => {
    const doc = makeRiggedDoc();
    const expected = [0, 1, 2].map((f) => [...spriteRaster(doc, "hero", f).data]);

    const plan = bakeRigOps(doc, "hero");
    expect(plan.rigCleared).toBe(true);
    expect(plan.bakedFrames).toEqual([0, 1, 2]);
    expect(plan.bakedLayers).toEqual(["torso", "arm-layer"]);

    const res = applyOps(doc, plan.ops);
    const baked = res.doc;
    expect((baked.nodes.hero as SpriteNode).rig).toBeUndefined();
    expect((baked.nodes.torso as { boneId?: string }).boneId).toBeUndefined();

    for (const f of [0, 1, 2]) {
      expect([...spriteRaster(baked, "hero", f).data]).toEqual(expected[f]);
    }

    const undone = applyOps(baked, res.inverse);
    expect(undone.doc.nodes).toEqual(doc.nodes);
  });

  it("bakes a subset of frames while keeping rig and preserving linked cels on unbaked frames", () => {
    // Frame 0 has a pose, Frame 1 links to Frame 0 with identity pose!
    const doc = applyOps(createDocument("Partial", "p1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "s",
          gridWidth: 8,
          gridHeight: 8,
          palette: [{ color: "#00000000" }, { color: "#ff0000" }],
          frames: [{ duration: 100 }, { duration: 100 }],
          rig: {
            bones: [{ id: "b", name: "B", parentId: null, x: 2, y: 2, rotation: 0, length: 2 }],
            poses: { "0": { b: { dx: 3, dy: 0 } } },
          },
          children: [
            {
              type: "sprite_layer",
              id: "l",
              boneId: "b",
              cels: { "0": cel(1, 2, 2, 1, [1, 1]), "1": { link: 0 } },
            },
          ],
        },
      },
    ]).doc;

    const before0 = [...spriteRaster(doc, "s", 0).data];
    const before1 = [...spriteRaster(doc, "s", 1).data];

    const plan = bakeRigOps(doc, "s", { frames: [0] });
    expect(plan.rigCleared).toBe(false);
    const res = applyOps(doc, plan.ops);
    const after = res.doc;

    expect((after.nodes.s as SpriteNode).rig?.poses["0"]).toBeUndefined();
    expect([...spriteRaster(after, "s", 0).data]).toEqual(before0);
    expect([...spriteRaster(after, "s", 1).data]).toEqual(before1);

    const undone = applyOps(after, res.inverse);
    expect(undone.doc.nodes).toEqual(doc.nodes);
  });
});
