import { describe, expect, it } from "vitest";
import { applyOps, createDocument, MAX_NESTING, type Document } from "../src/index.js";

type Chain = { type: "frame"; id: string; children?: Chain[] };
const chain = (prefix: string, n: number): Chain => {
  let node: Chain = { type: "frame", id: `${prefix}${n}` };
  for (let i = n - 1; i >= 1; i--) node = { type: "frame", id: `${prefix}${i}`, children: [node] };
  return node;
};

describe("nesting limit", () => {
  it("accepts 64 levels and refuses the 65th with an actionable message", () => {
    expect(MAX_NESTING).toBe(64);
    const ok = applyOps(createDocument(), [{ op: "create", node: chain("d", 64) }]).doc;
    expect(ok.nodes.d64?.parentId).toBe("d63");
    expect(() => applyOps(ok, [{ op: "create", parentId: "d64", node: { type: "rect", id: "r" } }])).toThrow(
      /"r" would be nested 65 levels deep; the limit is 64 levels .*Ungroup/,
    );
  });

  it("counts the whole subtree when a node moves", () => {
    let doc = applyOps(createDocument(), [
      { op: "create", node: chain("a", 40) },
      { op: "create", node: chain("b", 25) },
    ]).doc;
    expect(() => applyOps(doc, [{ op: "move", id: "b1", parentId: "a40", index: 0 }])).toThrow(/"b25" would be nested 65/);
    doc = applyOps(doc, [{ op: "move", id: "b2", parentId: "a40", index: 0 }]).doc;
    expect(doc.nodes.b2?.parentId).toBe("a40");
  });

  it("does not block writes on a document that was already deeper", () => {
    const doc: Document = applyOps(createDocument(), [{ op: "create", node: chain("d", 64) }]).doc;
    const legacy = structuredClone(doc);
    legacy.nodes.d65 = { ...structuredClone(legacy.nodes.d64!), id: "d65", parentId: "d64", children: [] } as Document["nodes"][string];
    (legacy.nodes.d64 as { children: string[] }).children = ["d65"];
    expect(() => applyOps(legacy, [{ op: "update", id: "d65", props: { name: "old" } }])).not.toThrow();
    expect(() => applyOps(legacy, [{ op: "create", parentId: "d65", node: { type: "rect", id: "r" } }])).toThrow(/limit is 64/);
  });
});
