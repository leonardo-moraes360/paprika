import { describe, expect, it } from "vitest";
import { applyOps, createDocument, layout, type Op } from "../src/index.js";

// Positions measured in Chromium on the HTML export of this document: an inside stroke is a CSS border, which moves the content.
describe("layout with an inside stroke (CSS border)", () => {
  const doc = applyOps(createDocument("T", "t"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "a",
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        stroke: { color: "#111", width: 4 },
        layout: { mode: "column", gap: 8, padding: 8 },
        children: [
          { type: "rect", id: "a1", width: 20, height: 20 },
          { type: "rect", id: "a2", width: 20, height: 20 },
          {
            type: "rect",
            id: "a3",
            layoutPositioning: "absolute",
            x: 50,
            y: 6,
            width: 10,
            height: 10,
          },
        ],
      },
    },
    {
      op: "create",
      node: {
        type: "frame",
        id: "n",
        x: 200,
        y: 0,
        width: 120,
        height: 120,
        stroke: { color: "#111", width: 5 },
        children: [
          { type: "rect", id: "n1", x: 10, y: 10, width: 20, height: 20 },
          {
            type: "frame",
            id: "nn",
            x: 40,
            y: 40,
            width: 60,
            height: 60,
            stroke: { color: "#222", width: 3, position: "outside" },
            children: [
              { type: "rect", id: "nn1", x: 2, y: 2, width: 5, height: 5 },
            ],
          },
        ],
      },
    },
  ] as Op[]).doc;
  const at = (id: string) => [layout(doc)[id]!.x, layout(doc)[id]!.y];

  it("adds the border to the padding of a flow frame", () => {
    expect(at("a1")).toEqual([12, 12]);
    expect(at("a2")).toEqual([12, 40]);
  });

  it("places absolute children from the padding box, inside the border", () => {
    expect(at("a3")).toEqual([54, 10]);
    expect(at("n1")).toEqual([215, 15]);
  });

  it("an outside or center stroke does not move the content", () => {
    expect(at("nn")).toEqual([245, 45]);
    expect(at("nn1")).toEqual([247, 47]);
  });
});
