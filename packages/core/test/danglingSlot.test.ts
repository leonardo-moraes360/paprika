import { describe, expect, it } from "vitest";
import { applyOps, copyId, createDocument, lintDocument, type Document, type FrameNode } from "../src/index.js";

function seed(): Document {
  return applyOps(createDocument("T", "d"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "btn",
        component: true,
        width: 120,
        height: 40,
        children: [{ type: "frame", id: "icon", slot: "icon", width: 16, height: 16 }],
      },
    },
    { op: "create", node: { type: "frame", id: "box", x: 300, width: 40, height: 40, children: [{ type: "rect", id: "dot", width: 4, height: 4 }] } },
    { op: "create", node: { type: "frame", id: "i1", instanceOf: "btn", x: 0, y: 100, slots: { icon: ["box"] } } },
    { op: "create", node: { type: "frame", id: "i2", instanceOf: "btn", x: 0, y: 200 } },
  ] as never).doc;
}

/** The slot content vanished outside any op, as the move to a library left it (PAP-A-203). */
function dangling(): Document {
  const doc = structuredClone(seed());
  delete doc.nodes.box;
  delete doc.nodes.dot;
  doc.rootIds = doc.rootIds.filter((id) => id !== "box");
  return doc;
}

describe("dangling slot references (PAP-A-203)", () => {
  it("an old one does not block unrelated writes and renders as an empty slot", () => {
    const next = applyOps(dangling(), [{ op: "create", node: { type: "rect", id: "r1", x: 500, width: 10, height: 10 } }] as never).doc;
    expect((next.nodes[copyId("i1", "icon")] as FrameNode).children).toEqual([]);
    expect(() => applyOps(next, [{ op: "update", id: "i1", props: { x: 10 } }])).not.toThrow();
  });

  it("lint lists it", () => {
    const issues = lintDocument(dangling()).filter((i) => i.rule === "dangling-slot");
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ nodeId: "i1", severity: "warning" });
    expect(issues[0]!.message).toContain('"box"');
  });

  it("a write that creates one is still refused", () => {
    const doc = seed();
    expect(() => applyOps(doc, [{ op: "delete", id: "box" }])).toThrow('slot "icon" node "box" does not exist');
    expect(() => applyOps(doc, [{ op: "update", id: "i2", props: { slots: { icon: ["ghost"] } } }] as never)).toThrow('"ghost" does not exist');
  });

  it("undo brings back an instance that held an old one", () => {
    const r = applyOps(dangling(), [{ op: "delete", id: "i1" }]);
    expect(() => applyOps(r.doc, r.inverse)).not.toThrow();
  });
});
