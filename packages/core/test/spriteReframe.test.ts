import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  encodeCel,
  reframeSpriteOps,
  rigWorldBones,
  spriteRaster,
} from "../src/index.js";

function makeRiggedSpriteDoc() {
  const cel = (x: number, y: number, w: number, h: number, px: number[]) => ({
    x,
    y,
    w,
    h,
    data: encodeCel(Uint8Array.from(px), 1),
  });
  return applyOps(createDocument("Reframe", "ref1"), [
    {
      op: "create",
      node: {
        type: "sprite",
        id: "hero",
        name: "Hero",
        x: 100,
        y: 80,
        width: 32,
        height: 48,
        gridWidth: 4,
        gridHeight: 6,
        palette: [
          { color: "#00000000" },
          { color: "#ff0000" },
          { color: "#00ff00" },
          { color: "#0000ff" },
        ],
        frames: [{ duration: 100 }, { duration: 100 }],
        rig: {
          bones: [
            { id: "root", name: "Root", parentId: null, x: 2, y: 4, rotation: 0, length: 2 },
            { id: "arm", name: "Arm", parentId: "root", x: 1, y: -2, rotation: 0, length: 2 },
          ],
          poses: {
            "1": { root: { dx: 1, dy: -1 }, arm: { rotation: 90 } },
          },
        },
        children: [
          {
            type: "sprite_layer",
            id: "body",
            name: "Body",
            boneId: "root",
            cels: {
              // 2x2 red block at (1,2)..(2,3)
              "0": cel(1, 2, 2, 2, [1, 1, 1, 1]),
              "1": { link: 0 },
            },
          },
          {
            type: "sprite_layer",
            id: "weapon",
            name: "Weapon",
            boneId: "arm",
            cels: {
              // 1x1 green pixel at (3,2)
              "0": cel(3, 2, 1, 1, [2]),
            },
          },
        ],
      } as never,
    },
  ]).doc;
}

describe("reframeSpriteOps", () => {
  it("expands with scale + anchor, preserves pixelScale and page position, and shifts FK root bones", () => {
    const doc = makeRiggedSpriteDoc();
    // old grid 4x6 (pixelScale 8x8 -> 32x48 at x=100, y=80); scale 1.5 square -> 9x9
    // anchor "bottom" -> dx = 5 (offsetX = 2), dy = 3 (offsetY = 3)
    const plan = reframeSpriteOps(doc, "hero", { scale: 1.5, anchor: "bottom" });
    expect(plan.oldWidth).toBe(4);
    expect(plan.oldHeight).toBe(6);
    expect(plan.newWidth).toBe(9);
    expect(plan.newHeight).toBe(9);
    expect(plan.offsetX).toBe(2);
    expect(plan.offsetY).toBe(3);
    expect(plan.shiftedLayers).toEqual(["body", "weapon"]);
    expect(plan.shiftedRootBones).toEqual(["root"]);
    expect(plan.croppedPixels).toBe(0);

    const applied = applyOps(doc, plan.ops as never);
    const next = applied.doc.nodes["hero"]!;
    expect(next.type).toBe("sprite");
    if (next.type !== "sprite") return;
    expect(next.gridWidth).toBe(9);
    expect(next.gridHeight).toBe(9);
    // pixelScale stayed 8 px per grid pixel: 9*8=72; x = 100 - 2*8 = 84; y = 80 - 3*8 = 56
    expect(next.width).toBe(72);
    expect(next.height).toBe(72);
    expect(next.x).toBe(84);
    expect(next.y).toBe(56);

    // Root bone shifted by (+2, +3), child bone stayed parent-local so world pose shifted by exact (+2, +3)
    const oldBones = rigWorldBones(doc.nodes["hero"]!.type === "sprite" ? doc.nodes["hero"]!.rig! : undefined!, 1);
    const newBones = rigWorldBones(next.rig!, 1);
    expect(newBones[0]!.x).toBe(oldBones[0]!.x + 2);
    expect(newBones[0]!.y).toBe(oldBones[0]!.y + 3);
    expect(newBones[1]!.x).toBe(oldBones[1]!.x + 2);
    expect(newBones[1]!.y).toBe(oldBones[1]!.y + 3);

    // Every pixel from old frame 0 and posed frame 1 appears shifted by (+2, +3) in the new raster
    for (const f of [0, 1]) {
      const before = spriteRaster(doc, "hero", f);
      const after = spriteRaster(applied.doc, "hero", f);
      for (let y = 0; y < before.height; y++) {
        for (let x = 0; x < before.width; x++) {
          const bo = (y * before.width + x) * 4;
          const ao = ((y + 3) * after.width + (x + 2)) * 4;
          expect([...after.data.slice(ao, ao + 4)]).toEqual([...before.data.slice(bo, bo + 4)]);
        }
      }
    }

    // Undo restores exact original document
    const undone = applyOps(applied.doc, applied.inverse);
    expect(undone.doc.nodes).toEqual(doc.nodes);
  });

  it("refuses cropping opaque pixels unless allowCrop=true, and trims cleanly when allowed", () => {
    const doc = makeRiggedSpriteDoc();
    // Shrink to 2x2 anchored top-left: body is at (1..2, 2..3), weapon at (3,2) -> all 5 pixels cropped!
    expect(() =>
      reframeSpriteOps(doc, "hero", { gridWidth: 2, gridHeight: 2, anchor: "top-left" }),
    ).toThrow(/would crop 5 opaque pixel\(s\).*allowCrop: true/);

    // Shrink to 3x4 anchored top-left: weapon at (3,2) is cropped (1 pixel), body (1..2, 2..3) survives
    const plan = reframeSpriteOps(doc, "hero", {
      gridWidth: 3,
      gridHeight: 4,
      anchor: "top-left",
      allowCrop: true,
    });
    expect(plan.croppedPixels).toBe(1);
    const applied = applyOps(doc, plan.ops as never);
    const weapon = applied.doc.nodes["weapon"]!;
    expect(weapon.type === "sprite_layer" && Object.keys(weapon.cels)).toEqual([]);
    const r0 = spriteRaster(applied.doc, "hero", 0);
    expect(r0.width).toBe(3);
    expect(r0.height).toBe(4);
    // Red body pixel at (1,2) still intact
    expect([...r0.data.slice((2 * 3 + 1) * 4, (2 * 3 + 1) * 4 + 4)]).toEqual([255, 0, 0, 255]);
  });

  it("supports solid color fill and edge-extend fill on the target layer", () => {
    const cel = (x: number, y: number, w: number, h: number, px: number[]) => ({
      x,
      y,
      w,
      h,
      data: encodeCel(Uint8Array.from(px), 1),
    });
    const doc = applyOps(createDocument("Fill", "f1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "tile",
          width: 16,
          height: 16,
          gridWidth: 2,
          gridHeight: 2,
          palette: [{ color: "#00000000" }, { color: "#ff0000" }, { color: "#00ff00" }, { color: "#0000ff" }],
          frames: [{ duration: 100 }, { duration: 100 }],
          children: [
            {
              type: "sprite_layer",
              id: "bg",
              cels: {
                "0": cel(0, 0, 2, 2, [1, 2, 2, 1]),
                // frame 1 is empty
              },
            },
          ],
        } as never,
      },
    ]).doc;

    // Color fill with index 3 (#0000ff) into 4x4 centered (offset 1,1)
    const colorPlan = reframeSpriteOps(doc, "tile", {
      gridWidth: 4,
      gridHeight: 4,
      anchor: "center",
      fill: { kind: "color", value: [3] },
    });
    const colorDoc = applyOps(doc, colorPlan.ops as never).doc;
    const rc0 = spriteRaster(colorDoc, "tile", 0);
    // Corner (0,0) is blue (#0000ff), interior (1,1) is red (#ff0000)
    expect([...rc0.data.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    expect([...rc0.data.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual([255, 0, 0, 255]);
    // Empty frame 1 also receives the border fill, leaving interior transparent
    const rc1 = spriteRaster(colorDoc, "tile", 1);
    expect([...rc1.data.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    expect([...rc1.data.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual([0, 0, 0, 0]);

    // Edge-extend into 4x4 centered: corner (0,0) clamps to old (0,0)=red, (3,0) clamps to old (1,0)=green
    const extPlan = reframeSpriteOps(doc, "tile", {
      gridWidth: 4,
      gridHeight: 4,
      anchor: "center",
      fill: { kind: "edge-extend" },
    });
    const extDoc = applyOps(doc, extPlan.ops as never).doc;
    const re0 = spriteRaster(extDoc, "tile", 0);
    expect([...re0.data.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...re0.data.slice(3 * 4, 3 * 4 + 4)]).toEqual([0, 255, 0, 255]);
  });

  it("returns empty ops on no-op and validates inputs cleanly", () => {
    const doc = makeRiggedSpriteDoc();
    const noop = reframeSpriteOps(doc, "hero", { gridWidth: 4, gridHeight: 6 });
    expect(noop.ops).toEqual([]);
    expect(() => reframeSpriteOps(doc, "hero", {})).toThrow("pass scale or gridWidth/gridHeight");
    expect(() => reframeSpriteOps(doc, "hero", { scale: 1.5, gridWidth: 8 })).toThrow("not both");
    expect(() => reframeSpriteOps(doc, "hero", { scale: 4 })).toThrow("scale must be");
    expect(() => reframeSpriteOps(doc, "body", { scale: 1.5 })).toThrow("is not a sprite");
  });
});
