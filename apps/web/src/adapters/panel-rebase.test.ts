import type { Document, Node, Op } from "@paprika/core";
import { describe, expect, it } from "vitest";
import { rebasePanelOps, rememberWrites, sameValue, toPatchKeys, type OwnWrites } from "./panel-rebase";

const frame = (props: Record<string, unknown> = {}) =>
  ({ id: "f", type: "frame", parentId: "p", x: 0, y: 0, width: 100, height: 100, name: "F", children: [], clip: false, ...props }) as unknown as Node;

const docWith = (node: Node): Document => ({ id: "d", name: "D", rootIds: ["p"], nodes: { f: node } }) as unknown as Document;

const update = (props: Record<string, unknown>): Op => ({ op: "update", id: "f", props }) as Op;

describe("sameValue", () => {
  it("compares JSON values deeply and takes a missing key for undefined", () => {
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameValue([1, { x: 2 }], [1, { x: 2 }])).toBe(true);
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false);
    expect(sameValue(null, undefined)).toBe(false);
  });
});

describe("rebasePanelOps", () => {
  it("passes the ops through when the panel shows the live document", () => {
    const doc = docWith(frame());
    const ops = [update({ x: 4 })];
    expect(rebasePanelOps(ops, doc, doc).ops).toEqual(ops);
  });

  it("alignment: a stale layout keeps the justify an agent set and takes the align the person picked", () => {
    const shown = docWith(frame({ layout: { mode: "row", justify: "start", align: "start", padding: 0 } }));
    const live = docWith(frame({ layout: { mode: "row", justify: "center", align: "start", padding: 0 } }));
    const mine = { mode: "row", justify: "start", align: "end", padding: 0 };
    const result = rebasePanelOps([update({ layout: mine })], shown, live);
    expect(result.conflicts).toEqual([]);
    expect(result.ops).toEqual([update({ layout: { mode: "row", justify: "center", align: "end", padding: 0 } })]);
  });

  it("auto layout: the gap the person typed does not put back the padding an agent just changed", () => {
    const shown = docWith(frame({ layout: { mode: "column", gap: 4, padding: 8 } }));
    const live = docWith(frame({ layout: { mode: "column", gap: 4, padding: 24 } }));
    const result = rebasePanelOps([update({ layout: { mode: "column", gap: 12, padding: 8 } })], shown, live);
    expect(result.ops).toEqual([update({ layout: { mode: "column", gap: 12, padding: 24 } })]);
  });

  it("stroke: a new style keeps the width and colour an agent set", () => {
    const shown = docWith(frame({ stroke: { color: "#000000", width: 1, style: "solid", position: "inside" } }));
    const live = docWith(frame({ stroke: { color: "#ff0000", width: 3, style: "solid", position: "inside" } }));
    const result = rebasePanelOps([update({ stroke: { color: "#000000", width: 1, style: "dashed", position: "inside" } })], shown, live);
    expect(result.ops).toEqual([update({ stroke: { color: "#ff0000", width: 3, style: "dashed", position: "inside" } })]);
  });

  it("radius: one corner the person edits merges with another corner an agent edited", () => {
    const shown = docWith(frame({ radius: [4, 4, 4, 4] }));
    const live = docWith(frame({ radius: [4, 4, 16, 4] }));
    const result = rebasePanelOps([update({ radius: [8, 4, 4, 4] })], shown, live);
    expect(result.ops).toEqual([update({ radius: [8, 4, 16, 4] })]);
  });

  it("shape type: the same field changed by both keeps the newer value, reports it and offers the person's", () => {
    const node = (shape: string) => ({ id: "f", type: "shape", parentId: "p", x: 0, y: 0, width: 10, height: 10, shape }) as unknown as Node;
    const result = rebasePanelOps([update({ shape: "triangle" })], docWith(node("rect")), docWith(node("diamond")));
    expect(result.ops).toEqual([]);
    expect(result.conflicts).toEqual([{ id: "f", path: ["shape"] }]);
    expect(result.forced).toEqual([update({ shape: "triangle" })]);
  });

  it("a conflict inside a compound value keeps the rest of the person's change and forces only that leaf", () => {
    const shown = docWith(frame({ layout: { mode: "row", justify: "start", align: "start" } }));
    const live = docWith(frame({ layout: { mode: "row", justify: "end", align: "start" } }));
    const result = rebasePanelOps([update({ layout: { mode: "column", justify: "center", align: "start" } })], shown, live);
    expect(result.ops).toEqual([update({ layout: { mode: "column", justify: "end", align: "start" } })]);
    expect(result.conflicts).toEqual([{ id: "f", path: ["layout", "justify"] }]);
    expect(result.forced).toEqual([update({ layout: { mode: "column", justify: "center", align: "start" } })]);
  });

  it("the echo of the panel's own write is not a conflict (two quick edits before the panel shows the first)", () => {
    const shown = docWith(frame({ x: 0 }));
    const own: OwnWrites = new Map();
    rememberWrites(own, [update({ x: 10 })]);
    const live = docWith(frame({ x: 10 }));
    const result = rebasePanelOps([update({ x: 11 })], shown, live, own);
    expect(result.conflicts).toEqual([]);
    expect(result.ops).toEqual([update({ x: 11 })]);
  });

  it("a second stroke edit before the first one shows keeps the first (own echo inside a compound value)", () => {
    const shown = docWith(frame({ stroke: { color: "#000000", width: 1, style: "solid" } }));
    const own: OwnWrites = new Map();
    rememberWrites(own, [update({ stroke: { color: "#000000", width: 3, style: "solid" } })]);
    const live = docWith(frame({ stroke: { color: "#000000", width: 3, style: "solid" } }));
    const result = rebasePanelOps([update({ stroke: { color: "#000000", width: 1, style: "dotted" } })], shown, live, own);
    expect(result.ops).toEqual([update({ stroke: { color: "#000000", width: 3, style: "dotted" } })]);
  });

  it("drops a prop the person did not change and an op left with nothing to write", () => {
    const shown = docWith(frame({ x: 0, y: 0 }));
    const live = docWith(frame({ x: 50, y: 0 }));
    expect(rebasePanelOps([update({ x: 0, y: 5 })], shown, live).ops).toEqual([update({ y: 5 })]);
    expect(rebasePanelOps([update({ x: 0 })], shown, live).ops).toEqual([]);
  });

  it("clearing a value the agent did not touch still clears it", () => {
    const shown = docWith(frame({ stroke: { color: "#000000", width: 1 }, x: 0 }));
    const live = docWith(frame({ stroke: { color: "#000000", width: 1 }, x: 9 }));
    expect(rebasePanelOps([update({ stroke: null })], shown, live).ops).toEqual([update({ stroke: null })]);
  });

  it("leaves other ops and nodes missing from either document alone", () => {
    const shown = docWith(frame());
    const live = docWith(frame({ x: 1 }));
    const group = { op: "group", ids: ["f"] } as unknown as Op;
    const other = { op: "update", id: "gone", props: { x: 1 } } as Op;
    expect(rebasePanelOps([group, other], shown, live).ops).toEqual([group, other]);
  });
});

describe("toPatchKeys (PAP-A-117)", () => {
  const live = { layout: { mode: "row", justify: "center", align: "start", padding: 0 }, stroke: { color: "#000000", width: 1 }, x: 0 };

  it("sends only the keys of an object field that differ from the live node", () => {
    const op = update({ layout: { mode: "row", justify: "center", align: "end", padding: 0 }, x: 4 });
    expect(toPatchKeys(op, live)).toEqual(update({ "layout.align": "end", x: 4 }));
  });

  it("sends a removed key as null and keeps a field that is not an object live as a whole value", () => {
    expect(toPatchKeys(update({ stroke: { color: "#000000" } }), live)).toEqual(update({ "stroke.width": null }));
    expect(toPatchKeys(update({ outline: { color: "#ff0000", width: 2 } }), live)).toEqual(update({ outline: { color: "#ff0000", width: 2 } }));
  });

  it("leaves an update with nothing changed empty and other ops as they are", () => {
    expect(toPatchKeys(update({ layout: live.layout }), live)).toEqual(update({}));
    const move = { op: "move", id: "f", parentId: "p", index: 0 } as Op;
    expect(toPatchKeys(move, live)).toBe(move);
  });

  it("remembers a patch key as the panel's own write inside the field", () => {
    const own: OwnWrites = new Map();
    rememberWrites(own, [update({ "layout.align": "end" }), update({ "layout.gap": 8 })]);
    expect(own.get("f")).toEqual({ layout: { align: "end", gap: 8 } });
  });
});
