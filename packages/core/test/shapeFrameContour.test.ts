import { describe, expect, it } from "vitest";
import { applyOps as applyRaw, createDocument, nodeStyle, type Document, type FrameNode, type Op } from "../src/index.js";

const applyOps = (doc: Document, ops: Op[]) => applyRaw(doc, ops).doc;
const STAR = "M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z";

function board(node: Record<string, unknown>): Document {
  return applyOps(createDocument("T", "d"), [
    { op: "create", node: { type: "frame", id: "board", x: 0, y: 0, width: 600, height: 400, children: [] } },
    { op: "create", parentId: "board", node: { id: "s", x: 40, y: 30, ...node } as never },
    { op: "create", parentId: "board", node: { type: "text", id: "t", text: "Oi", x: 60, y: 50 } },
  ]);
}

const asFrame = (doc: Document, id: string) => doc.nodes[id] as FrameNode;

function roundTrip(doc: Document, ops: Op[]) {
  const res = applyRaw(doc, ops);
  const back = applyRaw(res.doc, res.inverse);
  expect(back.doc).toEqual(doc);
  expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
  expect(applyRaw(back.doc, back.inverse).doc).toEqual(res.doc);
  return res.doc;
}

describe("convert_to_frame on a path", () => {
  it("moves d, viewBox, fill rule and stroke ends into contourPath", () => {
    const doc = board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 140, height: 140, fill: "#f0c000", fillRule: "evenodd", strokeJoin: "bevel" });
    const out = applyOps(doc, [{ op: "convert_to_frame", id: "s" }]);
    const f = asFrame(out, "s");
    expect(f).toMatchObject({ type: "frame", contour: "path", clip: true, children: [], width: 140, height: 140, fill: "#f0c000" });
    expect(f.contourPath).toEqual({ d: STAR, viewBox: [0, 0, 100, 100], fillRule: "evenodd", strokeCap: "round", strokeJoin: "bevel" });
    expect(f).not.toHaveProperty("d");
    expect(f).not.toHaveProperty("viewBox");
  });

  it("uses the box as viewBox when the path has none", () => {
    const doc = board({ type: "path", d: "M0 0L80 0L40 60Z", width: 80, height: 60, fill: "#000000" });
    expect(asFrame(applyOps(doc, [{ op: "convert_to_frame", id: "s" }]), "s").contourPath?.viewBox).toEqual([0, 0, 80, 60]);
  });

  it("widens the viewBox so a centered path keeps its place when the box proportions differ", () => {
    const doc = board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 200, height: 100 });
    expect(asFrame(applyOps(doc, [{ op: "convert_to_frame", id: "s" }]), "s").contourPath?.viewBox).toEqual([-50, 0, 200, 100]);
  });

  it("keeps the drawn stroke: scaled to px, centered unless it was outside a filled path", () => {
    const scaled = board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 200, height: 200, stroke: { color: "#111111", width: 3 } });
    expect(asFrame(applyOps(scaled, [{ op: "convert_to_frame", id: "s" }]), "s").stroke).toMatchObject({ width: 6, position: "center" });
    const outside = board({ type: "path", d: STAR, width: 100, height: 100, fill: "#ffffff", stroke: { color: "#111111", width: 2, position: "outside" } });
    expect(asFrame(applyOps(outside, [{ op: "convert_to_frame", id: "s" }]), "s").stroke).toMatchObject({ width: 2, position: "outside" });
    const hollow = board({ type: "path", d: STAR, width: 100, height: 100, stroke: { color: "#111111", width: 2, position: "outside" } });
    expect(asFrame(applyOps(hollow, [{ op: "convert_to_frame", id: "s" }]), "s").stroke).toMatchObject({ position: "center" });
  });

  it("refuses a token stroke width the viewBox would scale, and a shadow", () => {
    const tok = applyOps(board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 200, height: 200 }), [
      { op: "set_tokens", tokens: { line: 2 } } as Op,
      { op: "update", id: "s", props: { stroke: { color: "#111111", width: "$line" } } },
    ]);
    expect(() => applyRaw(tok, [{ op: "convert_to_frame", id: "s" }])).toThrow(/stroke width \$line.*set the width as a number/);
    const shadow = board({ type: "path", d: STAR, width: 100, height: 100, shadow: { x: 0, y: 2, blur: 4, color: "#00000040" } });
    expect(() => applyRaw(shadow, [{ op: "convert_to_frame", id: "s" }])).toThrow(/shadow is not supported/);
  });

  it("paints the same path as a frame background", () => {
    const doc = board({ type: "path", d: STAR, width: 100, height: 100, fill: "#f0c000" });
    const out = applyOps(doc, [{ op: "convert_to_frame", id: "s" }]);
    expect(decodeURIComponent(String(nodeStyle(out, out.nodes.s!).backgroundImage))).toContain(`<path d="${STAR}" fill="#f0c000"`);
  });

  it("undoes and redoes exactly, with and without viewBox, stroke and adoption", () => {
    roundTrip(board({ type: "path", d: STAR, width: 100, height: 100, fill: "#f0c000" }), [{ op: "convert_to_frame", id: "s", adopt: ["t"] }]);
    roundTrip(board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 300, height: 150, stroke: { color: "#111111", width: 1.5 } }), [
      { op: "convert_to_frame", id: "s" },
    ]);
    roundTrip(board({ type: "ellipse", width: 160, height: 90, radius: 4 }), [{ op: "convert_to_frame", id: "s", adopt: ["t"] }]);
  });

  it("adopts content without an inside stroke offset, since a path contour has no border", () => {
    const doc = board({ type: "path", d: STAR, width: 100, height: 100, fill: "#f0c000", stroke: { color: "#111111", width: 4, position: "outside" } });
    expect(applyOps(doc, [{ op: "convert_to_frame", id: "s", adopt: ["t"] }]).nodes.t).toMatchObject({ parentId: "s", x: 20, y: 20 });
  });
});

describe("convert_to_shape back to a path", () => {
  it("restores the path from contourPath and refuses a mismatch", () => {
    const doc = board({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], width: 200, height: 200, stroke: { color: "#111111", width: 3 } });
    const framed = applyOps(doc, [{ op: "convert_to_frame", id: "s" }]);
    const back = applyOps(framed, [{ op: "convert_to_shape", id: "s", shape: "path" }]).nodes.s;
    expect(back).toMatchObject({ type: "path", d: STAR, viewBox: [0, 0, 100, 100], stroke: { width: 3, position: "center" } });
    expect(() => applyRaw(framed, [{ op: "convert_to_shape", id: "s", shape: "rect" }])).toThrow(/contour "path", so it converts back to a path/);
    const wide = applyOps(framed, [{ op: "update", id: "s", props: { width: 300 } }]);
    expect(() => applyRaw(wide, [{ op: "convert_to_shape", id: "s", shape: "path" }])).toThrow(/same proportions/);
    const inside = applyOps(framed, [{ op: "update", id: "s", props: { stroke: { color: "#111111", width: 3, position: "inside" } } }]);
    expect(() => applyRaw(inside, [{ op: "convert_to_shape", id: "s", shape: "path" }])).toThrow(/inside stroke/);
    expect(() => applyRaw(framed, [{ op: "convert_to_shape", id: "s", shape: "path", props: { layout: { mode: "row" } } }])).toThrow(/props cannot set layout/);
  });
});

describe("create with children on a shape", () => {
  it("creates a frame with the matching contour and the children inside", () => {
    const doc = createDocument("T", "d");
    const res = applyRaw(doc, [
      {
        op: "create",
        node: {
          type: "ellipse",
          id: "badge",
          width: 160,
          height: 80,
          fill: "#224488",
          children: [{ type: "text", id: "label", text: "Novo", x: 40, y: 30 }],
        },
      },
      { op: "create", node: { type: "rect", id: "card", width: 200, height: 100, radius: 12, children: [] } },
      { op: "create", node: { type: "path", id: "star", d: STAR, children: [{ type: "text", id: "n", text: "1" }] } },
    ]);
    expect(res.created).toEqual(["badge", "label", "card", "star", "n"]);
    expect(asFrame(res.doc, "badge")).toMatchObject({ type: "frame", contour: "ellipse", children: ["label"], clip: true });
    expect(asFrame(res.doc, "card")).toMatchObject({ type: "frame", radius: 12, children: [] });
    expect(asFrame(res.doc, "card").contour).toBeUndefined();
    expect(asFrame(res.doc, "star")).toMatchObject({ type: "frame", contour: "path", contourPath: { viewBox: [0, 0, 96, 91] }, children: ["n"], x: 2 });
    expect(res.doc.nodes.label!.parentId).toBe("badge");
  });

  it("still refuses children on other node types", () => {
    expect(() => applyRaw(createDocument("T", "d"), [{ op: "create", node: { type: "text", text: "x", children: [] } }])).toThrow(
      /only frame, group, page and sprite take children, and a rect, ellipse or path/,
    );
  });
});
