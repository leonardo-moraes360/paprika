import { describe, expect, it } from "vitest";
import {
  applyOps,
  bakeRigOps,
  createDocument,
  encodeCel,
  frameComposer,
  interpolateRigOps,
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

describe("interpolateRigOps", () => {
  function makeCycleDoc(): Document {
    return applyOps(createDocument("Cycle", "cyc1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "hero",
          gridWidth: 16,
          gridHeight: 16,
          palette: [{ color: "#00000000" }, { color: "#ff0000" }, { color: "#00ff00" }],
          frames: Array.from({ length: 8 }, () => ({ duration: 100 })),
          tags: [
            { name: "walk", from: 0, to: 5, direction: "forward" },
            { name: "attack", from: 6, to: 7, direction: "forward" },
          ],
          rig: {
            bones: [
              { id: "torso", name: "Torso", parentId: null, x: 8, y: 10, rotation: 0, length: 4 },
              { id: "head", name: "Head", parentId: "torso", x: 0, y: -4, rotation: 0, length: 3 },
              { id: "arm", name: "Arm", parentId: "torso", x: 2, y: -2, rotation: 0, length: 3 },
            ],
            poses: {
              "7": { arm: { rotation: 90 } },
            },
          },
          children: [
            {
              type: "sprite_layer",
              id: "torso-layer",
              boneId: "torso",
              cels: { "0": cel(7, 8, 2, 3, [1, 1, 1, 1, 1, 1]) },
            },
            {
              type: "sprite_layer",
              id: "head-layer",
              boneId: "head",
              cels: { "0": cel(7, 4, 2, 2, [2, 2, 2, 2]) },
            },
          ],
        } as never,
      },
    ]).doc;
  }

  it("interpolates sparse keyframes with shortest-angle, loop wrap, lockBones (fixed-head), and linkCelsFrom", () => {
    const doc = makeCycleDoc();
    const plan = interpolateRigOps(doc, "hero", {
      tag: "walk",
      keyframes: {
        "0": { torso: { dy: 0, rotation: 0 }, arm: { rotation: 350 } },
        "3": { torso: { dy: -3, rotation: 30 }, arm: { rotation: 10 } },
      },
      easing: "linear",
      loop: true,
      lockBones: ["head"],
      linkCelsFrom: 0,
    });
    expect(plan.keyframeIndices).toEqual([0, 3]);
    expect(plan.interpolatedFrames).toEqual([1, 2, 4, 5]);
    expect(plan.touchedFrames).toEqual([0, 1, 2, 3, 4, 5]);
    expect(plan.linkedCels).toBe(10); // 2 bound layers × 5 frames (1..5)

    const applied = applyOps(doc, plan.ops as never);
    const hero = applied.doc.nodes.hero as SpriteNode;
    const rig = hero.rig!;

    // Frame 1: t=1/3 -> torso dy=-1, rot=10; arm shortest-angle 350 -> 10 (+20° delta) -> 356.6667
    expect(rig.poses["1"]?.torso).toEqual({ dy: -1, rotation: 10 });
    expect(rig.poses["1"]?.arm?.rotation).toBe(356.6667);
    // Frame 4: loop wrap 3 -> 6 (0) at t=1/3 -> torso dy=-2, rot=20
    expect(rig.poses["4"]?.torso).toEqual({ dy: -2, rotation: 20 });
    // Frame 5: t=2/3 back to 0 -> torso dy=-1, rot=10
    expect(rig.poses["5"]?.torso).toEqual({ dy: -1, rotation: 10 });
    // Untouched attack frame 7 preserved!
    expect(rig.poses["7"]).toEqual({ arm: { rotation: 90 } });

    // lockBones=["head"]: world rotation of head stays exactly 0° across all frames 0..5 even while torso tilts 0..30°!
    for (let f = 0; f <= 5; f++) {
      const world = rigWorldBones(rig, f);
      const head = world.find((b) => b.id === "head")!;
      expect(head.rotation).toBe(0);
    }

    // Undo restores exact original document
    const undone = applyOps(applied.doc, applied.inverse);
    expect(undone.doc.nodes).toEqual(doc.nodes);
  });

  it("supports easing curves (ease-in, ease-out, ease-in-out, overshoot)", () => {
    const doc = makeCycleDoc();
    const run = (easing: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "overshoot") => {
      const plan = interpolateRigOps(doc, "hero", {
        from: 0,
        to: 4,
        keyframes: { "0": {}, "4": { torso: { dy: -10 } } },
        easing,
      });
      const after = applyOps(doc, plan.ops as never).doc.nodes.hero as SpriteNode;
      return [1, 2, 3].map((f) => after.rig!.poses[String(f)]?.torso?.dy ?? 0);
    };
    expect(run("linear")).toEqual([-2.5, -5, -7.5]);
    expect(run("ease-in")).toEqual([-0.625, -2.5, -5.625]);
    expect(run("ease-out")).toEqual([-4.375, -7.5, -9.375]);
    expect(run("ease-in-out")).toEqual([-1.25, -5, -8.75]);
    // Overshoot exceeds -10 before settling at -10 on frame 4
    const over = run("overshoot");
    expect(over[2]!).toBeLessThan(-10);
  });

  it("reads existing poses when keyframes is omitted (with implicit rest at from when only 1 pose exists)", () => {
    const base = makeCycleDoc();
    const withOne = applyOps(base, [
      {
        op: "update",
        id: "hero",
        props: {
          rig: {
            bones: (base.nodes.hero as SpriteNode).rig!.bones,
            poses: { "2": { torso: { dy: -4 } } },
          },
        },
      },
    ]).doc;
    const plan = interpolateRigOps(withOne, "hero", { from: 0, to: 3, loop: true });
    expect(plan.keyframeIndices).toEqual([0, 2]);
    expect(plan.interpolatedFrames).toEqual([1, 3]);
    const after = applyOps(withOne, plan.ops as never).doc.nodes.hero as SpriteNode;
    expect(after.rig!.poses["1"]?.torso?.dy).toBe(-2);
    expect(after.rig!.poses["3"]?.torso?.dy).toBe(-2);
  });

  it("validates errors cleanly", () => {
    const doc = makeCycleDoc();
    expect(() => interpolateRigOps(doc, "torso-layer")).toThrow("is not a sprite");
    expect(() => interpolateRigOps(doc, "hero", { tag: "walk", from: 0 })).toThrow("not both");
    expect(() => interpolateRigOps(doc, "hero", { tag: "missing" })).toThrow('no tag "missing"');
    expect(() => interpolateRigOps(doc, "hero", { from: 0, to: 3, lockBones: ["ghost"] })).toThrow('unknown bone "ghost"');
    expect(() => interpolateRigOps(doc, "hero", { from: 0, to: 3 })).toThrow("at least 2 keyframes");
  });
});

describe("RotSprite rotation filter and post-bake cleanup (ADR 0024)", () => {
  function makeSwordDoc(rotationFilter?: "nearest" | "rotsprite"): Document {
    // 4x6 blade + 4x4 torso overlapping at shoulder so postOutline has an internal joint seam to avoid
    const bladePx = new Array(2 * 6).fill(1);
    const torsoPx = new Array(4 * 4).fill(2);
    return applyOps(createDocument("Sword", "sw1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "knight",
          gridWidth: 20,
          gridHeight: 20,
          palette: [
            { color: "#00000000" },
            { color: "#ff0000" }, // 1 blade
            { color: "#00ff00" }, // 2 torso
            { color: "#111111" }, // 3 outline
            { color: "#ffffff" }, // 4 smear
          ],
          frames: [{ duration: 100 }, { duration: 100 }],
          rig: {
            bones: [
              { id: "torso", name: "Torso", parentId: null, x: 10, y: 10, rotation: 0, length: 4 },
              { id: "sword", name: "Sword", parentId: "torso", x: 1, y: -1, rotation: -90, length: 6 },
            ],
            poses: {
              "0": { sword: { rotation: 0 } },
              "1": { sword: { rotation: 45 } },
            },
            ...(rotationFilter ? { rotationFilter } : {}),
          },
          children: [
            {
              type: "sprite_layer",
              id: "torso-l",
              name: "Torso",
              boneId: "torso",
              cels: { "0": cel(8, 8, 4, 4, torsoPx), "1": { link: 0 } },
            },
            {
              type: "sprite_layer",
              id: "sword-l",
              name: "Sword",
              boneId: "sword",
              cels: { "0": cel(10, 4, 2, 6, bladePx), "1": { link: 0 } },
            },
          ],
        } as never,
      },
    ]).doc;
  }

  it("preserves exact live-equals-baked parity when rig.rotationFilter is rotsprite", () => {
    const doc = makeSwordDoc("rotsprite");
    const live0 = [...spriteRaster(doc, "knight", 0).data];
    const live1 = [...spriteRaster(doc, "knight", 1).data];
    // frameComposer matches spriteRaster on rotated rotsprite frame
    const comp1 = frameComposer(doc, "knight", 1);
    expect([...comp1.data]).toEqual(live1);

    const plan = bakeRigOps(doc, "knight");
    expect(plan.orphansRemoved).toBe(0);
    expect(plan.outlineLayerId).toBeNull();
    expect(plan.smearLayerId).toBeNull();
    const res = applyOps(doc, plan.ops as never);
    expect([...spriteRaster(res.doc, "knight", 0).data]).toEqual(live0);
    expect([...spriteRaster(res.doc, "knight", 1).data]).toEqual(live1);

    const undone = applyOps(res.doc, res.inverse);
    expect(undone.doc.nodes).toEqual(doc.nodes);
  });

  it("creates non-destructive Outline and Smear layers and cleans up orphan specks in one undo step", () => {
    // Add an isolated 1px speck to sword layer at (5,6) so it lands as a single isolated pixel after +45° rotation
    const base = makeSwordDoc("rotsprite");
    const withSpeck = applyOps(base, [
      { op: "paint", id: "sword-l", frame: 0, runs: [{ x: 5, y: 6, values: [1] }] },
    ]).doc;

    const plan = bakeRigOps(withSpeck, "knight", {
      cleanupOrphans: true,
      postOutline: { color: [3], connectivity: 4 },
      smear: [{ boneId: "sword", color: [4], thickness: 1 }],
    });
    expect(plan.orphansRemoved).toBeGreaterThanOrEqual(1);
    expect(plan.outlineLayerId).toBe("knight-outline");
    expect(plan.smearLayerId).toBe("knight-smear");

    const res = applyOps(withSpeck, plan.ops as never);
    const knight = res.doc.nodes.knight as SpriteNode;
    // Original torso-l and sword-l layers are kept intact; Outline is at bottom (index 0), Smear at top (last)
    expect(knight.children[0]).toBe("knight-outline");
    expect(knight.children[knight.children.length - 1]).toBe("knight-smear");
    expect(knight.children).toContain("torso-l");
    expect(knight.children).toContain("sword-l");

    // Outline pixel at (7,8) (exterior left of torso at x=8..11, y=8..11) is #111111; interior torso pixel (9,9) stays #00ff00
    expect(pixelAt(res.doc, "knight", 1, 7, 8)).toEqual([0x11, 0x11, 0x11, 255]);
    expect(pixelAt(res.doc, "knight", 1, 9, 9)).toEqual([0, 255, 0, 255]);

    // Smear layer has pixels on frame 1 (none on frame 0)
    const smearNode = res.doc.nodes["knight-smear"]!;
    expect(smearNode.type === "sprite_layer" && smearNode.cels["0"]).toBeUndefined();
    expect(smearNode.type === "sprite_layer" && smearNode.cels["1"]).toBeDefined();

    // Single undo removes Outline + Smear layers and restores rig + original cels
    const undone = applyOps(res.doc, res.inverse);
    expect(undone.doc.nodes).toEqual(withSpeck.nodes);
  });
});
