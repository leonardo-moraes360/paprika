import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  encodeCel,
  spriteAuditAnimation,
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

  it("omits current frame pixels when includeCurrent=false", () => {
    const doc = makeAnimDoc();
    const r = spriteOnionRaster(doc, "hero", 1, {
      before: 1,
      after: 1,
      opacity: 0.5,
      tint: true,
      includeCurrent: false,
    });
    const px = (x: number) => [...r.data.slice(x * 4, x * 4 + 4)];
    // x=0 (before) and x=2 (after) keep ghosts; x=1 (current) stays transparent
    expect(px(0)[3]).toBe(128);
    expect(px(1)).toEqual([0, 0, 0, 0]);
    expect(px(2)[3]).toBe(128);
    expect(px(3)).toEqual([0, 0, 0, 0]);

    // When no ghosts are drawn (before=0, after=0), includeCurrent=false returns blank transparent raster
    const blank = spriteOnionRaster(doc, "hero", 1, { before: 0, after: 0, includeCurrent: false });
    expect(blank.data.every((b) => b === 0)).toBe(true);
  });

  it("validates options with clear errors", () => {
    const doc = makeAnimDoc();
    expect(() => spriteOnionRaster(doc, "hero", 0, { before: 9 })).toThrow("onion.before");
    expect(() => spriteOnionRaster(doc, "hero", 0, { after: -1 })).toThrow("onion.after");
    expect(() => spriteOnionRaster(doc, "hero", 0, { opacity: 0.01 })).toThrow("onion.opacity");
    expect(() => spriteOnionRaster(doc, "hero", 0, { beforeColor: "red" })).toThrow("onion.beforeColor");
  });
});

describe("spriteAuditAnimation", () => {
  function makeAuditDoc() {
    const cel = (x: number, y: number, w: number, h: number, px: number[]) => ({
      x,
      y,
      w,
      h,
      data: encodeCel(Uint8Array.from(px), 1),
    });
    return applyOps(createDocument("Audit", "aud1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "hero",
          name: "Hero",
          width: 32,
          height: 32,
          gridWidth: 4,
          gridHeight: 4,
          palette: [
            { color: "#00000000" },
            { color: "#ff0000" },
            { color: "#00ff00" },
            { color: "#0000ff" },
          ],
          frames: [
            { duration: 100 },
            { duration: 100 },
            { duration: 100 },
            { duration: 100 },
          ],
          tags: [
            { name: "cycle", from: 0, to: 2, direction: "forward" },
            { name: "ping", from: 0, to: 2, direction: "pingpong" },
            { name: "oneshot", from: 0, to: 2, direction: "forward", repeat: 1 },
          ],
          children: [
            {
              type: "sprite_layer",
              id: "base",
              cels: {
                // frame 0: (1,1)=red, (1,2)=red (area 2, height 2, baseY 2, interior)
                "0": cel(1, 1, 1, 2, [1, 1]),
                // frame 1: (1,1)=green (flickers A->B->A at (1,1)), (1,2)=red, (3,3)=blue (touches right+bottom, single-frame color, baseY 3, area 3, height 3)
                "1": cel(1, 1, 3, 3, [2, 0, 0, 1, 0, 0, 0, 0, 3]),
                // frame 2: identical to frame 0 except shifted? Keep (1,1)=red, (1,2)=red so (1,1) oscillates red->green->red
                "2": cel(1, 1, 1, 2, [1, 1]),
                // frame 3: empty
              },
            },
          ],
        } as never,
      },
    ]).doc;
  }

  it("reports clippedEdges, pivotDrift, areaStability, paletteFlicker, and loopSeam", () => {
    const doc = makeAuditDoc();
    const audit = spriteAuditAnimation(doc, "hero", { tag: "cycle" });
    expect(audit.frames).toEqual([0, 1, 2]);
    expect(audit.staticTransitions).toEqual([]);
    expect(audit.clippedEdges).toEqual([{ frame: 1, edges: ["right", "bottom"] }]);
    expect(audit.pivotDrift.baseYMin).toBe(2);
    expect(audit.pivotDrift.baseYMax).toBe(3);
    expect(audit.pivotDrift.baseYRange).toBe(1);
    expect(audit.pivotDrift.maxCenterStep).toBeGreaterThan(0);
    expect(audit.pivotDrift.maxCenterStepIndex).toBe(1);
    expect(audit.areaStability).toEqual({
      emptyFrames: [],
      minArea: 2,
      maxArea: 3,
      areaRatio: 0.6667,
      minHeight: 2,
      maxHeight: 3,
      heightRatio: 0.6667,
    });
    // (1,1) oscillated red -> green -> red across distinct frames 0 -> 1 -> 2
    expect(audit.paletteFlicker.oscillatingPixels).toBe(1);
    expect(audit.paletteFlicker.singleFrameColorCount).toBe(2);
    expect(audit.paletteFlicker.singleFrameColors).toEqual(["#0000ff", "#00ff00"]);
    // cycle loops 2 -> 0, and frames 2 and 0 are identical -> perfect loop seam!
    expect(audit.loopSeam).toEqual({
      fromFrame: 2,
      toFrame: 0,
      changedPixels: 0,
      changedRatio: 0,
      baseYDelta: 0,
      centerDelta: 0,
    });
  });

  it("omits loopSeam for non-looping tags and tracks emptyFrames", () => {
    const doc = makeAuditDoc();
    const oneshot = spriteAuditAnimation(doc, "hero", { tag: "oneshot" });
    expect(oneshot.loopSeam).toBeNull();

    const full = spriteAuditAnimation(doc, "hero");
    expect(full.areaStability.emptyFrames).toEqual([3]);
    expect(full.loopSeam).toEqual({
      fromFrame: 3,
      toFrame: 0,
      changedPixels: 2,
      changedRatio: 1,
      baseYDelta: 0,
      centerDelta: 0,
    });
  });

  it("does not flag pingpong turnarounds as palette flicker", () => {
    const cel = (idx: number) => ({
      x: 1,
      y: 1,
      w: 1,
      h: 1,
      data: encodeCel(Uint8Array.of(idx), 1),
    });
    const doc = applyOps(createDocument("Ping", "p1"), [
      {
        op: "create",
        node: {
          type: "sprite",
          id: "s",
          width: 16,
          height: 16,
          gridWidth: 4,
          gridHeight: 4,
          palette: [{ color: "#00000000" }, { color: "#ff0000" }, { color: "#00ff00" }, { color: "#0000ff" }],
          frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
          tags: [{ name: "ping", from: 0, to: 2, direction: "pingpong" }],
          children: [
            {
              type: "sprite_layer",
              id: "l",
              // 0=red, 1=green, 2=blue; pingpong plays [0,1,2,1] -> 1->2->1 is reversal, NOT flicker
              cels: { "0": cel(1), "1": cel(2), "2": cel(3) },
            },
          ],
        } as never,
      },
    ]).doc;
    const audit = spriteAuditAnimation(doc, "s", { tag: "ping" });
    expect(audit.frames).toEqual([0, 1, 2, 1]);
    expect(audit.paletteFlicker.oscillatingPixels).toBe(0);
    // loopSeam checks 1 -> 0 (green -> red)
    expect(audit.loopSeam).toEqual({
      fromFrame: 1,
      toFrame: 0,
      changedPixels: 1,
      changedRatio: 1,
      baseYDelta: 0,
      centerDelta: 0,
    });
  });
});
