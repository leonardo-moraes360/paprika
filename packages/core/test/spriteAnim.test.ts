import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  encodeCel,
  spriteOnionFrameDoc,
  spriteOnionRaster,
  spritePlayOrder,
  spritePlaySequence,
  spriteRaster,
} from "../src/index.js";

function makeAnimDoc() {
  const cel = (x: number, colorIdx: number) => ({
    x,
    y: 0,
    w: 1,
    h: 1,
    data: encodeCel(Uint8Array.of(colorIdx), 1),
  });
  return applyOps(createDocument("Anim", "anim1"), [
    {
      op: "create",
      node: {
        type: "sprite",
        id: "hero",
        name: "Hero",
        width: 32,
        height: 8,
        gridWidth: 4,
        gridHeight: 1,
        palette: [
          { color: "#00000000" },
          { color: "#ffffff" },
          { color: "#00ff00" },
        ],
        frames: [
          { duration: 100 },
          { duration: 50 },
          { duration: 150 },
          { duration: 100 },
        ],
        tags: [
          { name: "walk", from: 0, to: 2, direction: "pingpong" },
          { name: "attack", from: 1, to: 3, direction: "reverse", repeat: 1 },
          { name: "bounce", from: 0, to: 2, direction: "pingpong_reverse", repeat: 3 },
        ],
        children: [
          {
            type: "sprite_layer",
            id: "base",
            cels: {
              "0": cel(0, 1),
              "1": cel(1, 1),
              "2": cel(2, 1),
              "3": cel(3, 2),
            },
          },
        ],
      } as never,
    },
  ]).doc;
}

describe("spritePlaySequence", () => {
  it("expands forward, reverse, pingpong, and pingpong_reverse orders", () => {
    expect(spritePlayOrder([0, 1, 2, 3], "forward")).toEqual([0, 1, 2, 3]);
    expect(spritePlayOrder([0, 1, 2, 3], "reverse")).toEqual([3, 2, 1, 0]);
    expect(spritePlayOrder([0, 1, 2, 3], "pingpong")).toEqual([0, 1, 2, 3, 2, 1]);
    expect(spritePlayOrder([0, 1, 2, 3], "pingpong_reverse")).toEqual([3, 2, 1, 0, 1, 2]);
    expect(spritePlayOrder([0, 1], "pingpong")).toEqual([0, 1]);
  });

  it("computes duration, fps, loop, and repeat for full sprite and tags", () => {
    const doc = makeAnimDoc();
    expect(spritePlaySequence(doc, "hero")).toEqual({
      frames: [0, 1, 2, 3],
      totalDurationMs: 400,
      fps: 10,
      loop: true,
      repeat: null,
    });
    const walk = spritePlaySequence(doc, "hero", "walk");
    expect(walk.frames).toEqual([0, 1, 2, 1]);
    expect(walk.totalDurationMs).toBe(350);
    expect(walk.fps).toBe(11.4286);
    expect(walk.loop).toBe(true);
    expect(walk.repeat).toBeNull();

    const attack = spritePlaySequence(doc, "hero", "attack");
    expect(attack.frames).toEqual([3, 2, 1]);
    expect(attack.totalDurationMs).toBe(300);
    expect(attack.fps).toBe(10);
    expect(attack.loop).toBe(false);
    expect(attack.repeat).toBe(1);

    const bounce = spritePlaySequence(doc, "hero", "bounce");
    expect(bounce.frames).toEqual([2, 1, 0, 1]);
    expect(bounce.loop).toBe(true);
    expect(bounce.repeat).toBe(3);
  });

  it("rejects missing tag or non-sprite id", () => {
    const doc = makeAnimDoc();
    expect(() => spritePlaySequence(doc, "base")).toThrow('"base" is not a sprite');
    expect(() => spritePlaySequence(doc, "hero", "idle")).toThrow('has no tag "idle"');
  });
});

describe("spriteOnionRaster & spriteOnionFrameDoc", () => {
  it("composites tinted before/after ghosts behind the active frame", () => {
    const doc = makeAnimDoc();
    const r = spriteOnionRaster(doc, "hero", 1, { before: 1, after: 1, opacity: 0.5, tint: true });
    expect(r.width).toBe(4);
    expect(r.height).toBe(1);
    const px = (x: number) => [...r.data.slice(x * 4, x * 4 + 4)];
    // x=0 comes from frame 0 (before): warm red tint (#e11d48) over white, alpha ~ 128
    expect(px(0)[0]).toBeGreaterThan(px(0)[2]!);
    expect(px(0)[3]).toBe(128);
    // x=1 comes from frame 1 (current): full opaque white
    expect(px(1)).toEqual([255, 255, 255, 255]);
    // x=2 comes from frame 2 (after): cool blue tint (#2563eb) over white, alpha ~ 128
    expect(px(2)[2]).toBeGreaterThan(px(2)[0]!);
    expect(px(2)[3]).toBe(128);
    // x=3 is frame 3 (distance 2, excluded)
    expect(px(3)).toEqual([0, 0, 0, 0]);
  });

  it("applies monotonic opacity falloff for multi-frame ranges and respects tint=false", () => {
    const doc = makeAnimDoc();
    const r = spriteOnionRaster(doc, "hero", 2, { before: 2, after: 0, opacity: 0.6, tint: false });
    const aDist2 = r.data[0 * 4 + 3]!;
    const aDist1 = r.data[1 * 4 + 3]!;
    const aCur = r.data[2 * 4 + 3]!;
    expect(aDist2).toBeGreaterThan(0);
    expect(aDist1).toBeGreaterThan(aDist2);
    expect(aCur).toBe(255);
    // untinted white pixels keep equal RGB
    expect(r.data[0]).toBe(255);
    expect(r.data[1]).toBe(255);
    expect(r.data[2]).toBe(255);
  });

  it("wraps neighbors inside tag bounds when loop=true", () => {
    const doc = makeAnimDoc();
    const r = spriteOnionRaster(doc, "hero", 0, { before: 1, after: 1, tag: "walk", loop: true });
    // walk is frames 0..2, so before frame 0 wraps to frame 2 (x=2), after is frame 1 (x=1), frame 3 (x=3) untouched
    expect(r.data[2 * 4 + 3]).toBeGreaterThan(0);
    expect(r.data[1 * 4 + 3]).toBeGreaterThan(0);
    expect(r.data[3 * 4 + 3]).toBe(0);
  });

  it("renders posed FK rig ghosts and keeps spriteOnionFrameDoc byte-identical", () => {
    const doc = applyOps(createDocument("RigAnim", "ra1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "bot",
          width: 32,
          height: 32,
          gridWidth: 8,
          gridHeight: 8,
          palette: [{ color: "#00000000" }, { color: "#ffffff" }],
          frames: [{ duration: 100 }, { duration: 100 }],
          rig: {
            bones: [{ id: "root", name: "Root", parentId: null, x: 2, y: 2, rotation: 0, length: 4 }],
            poses: {
              "0": {},
              "1": { root: { dx: 3, dy: 0 } },
            },
          },
          children: [
            {
              type: "sprite_layer",
              id: "arm",
              boneId: "root",
              cels: {
                "0": { x: 2, y: 2, w: 1, h: 1, data: encodeCel(Uint8Array.of(1), 1) },
                "1": { link: 0 },
              },
            },
          ],
        } as never,
      },
    ]).doc;
    const direct = spriteOnionRaster(doc, "bot", 1, { before: 1, after: 0, opacity: 0.4, tint: true });
    // Frame 0 pixel at (2,2) appears as red ghost; frame 1 posed pixel at (5,2) appears opaque white
    const ghostIdx = (2 * 8 + 2) * 4;
    const curIdx = (2 * 8 + 5) * 4;
    expect(direct.data[ghostIdx + 3]).toBeGreaterThan(0);
    expect(direct.data[ghostIdx]!).toBeGreaterThan(direct.data[ghostIdx + 2]!);
    expect([...direct.data.slice(curIdx, curIdx + 4)]).toEqual([255, 255, 255, 255]);

    const frameDoc = spriteOnionFrameDoc(doc, 1, { before: 1, after: 0, opacity: 0.4, tint: true });
    const viaDoc = spriteRaster(frameDoc, "bot", 0);
    expect(viaDoc.data).toEqual(direct.data);
  });

  it("validates options with clear errors", () => {
    const doc = makeAnimDoc();
    expect(() => spriteOnionRaster(doc, "hero", 0, { before: 9 })).toThrow("onion.before");
    expect(() => spriteOnionRaster(doc, "hero", 0, { after: -1 })).toThrow("onion.after");
    expect(() => spriteOnionRaster(doc, "hero", 0, { opacity: 0.01 })).toThrow("onion.opacity");
    expect(() => spriteOnionRaster(doc, "hero", 0, { beforeColor: "red" })).toThrow("onion.beforeColor");
  });
});
