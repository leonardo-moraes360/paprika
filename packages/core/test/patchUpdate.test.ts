import { describe, expect, it } from "vitest";
import { applyOps, createDocument } from "../src/index.js";

const start = () =>
  applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "f",
        width: 200,
        height: 100,
        layout: { mode: "row", gap: 8, align: "start" },
        stroke: { color: "#000000", width: 1 },
        filter: { blur: 2, saturate: 1.5 },
      },
    },
  ]).doc;

describe("update with field.key patch keys", () => {
  it("changes one key of an object field and keeps its siblings", () => {
    const agent = applyOps(start(), [
      {
        op: "update",
        id: "f",
        props: { layout: { mode: "row", gap: 24, align: "start" } },
      },
    ]).doc;
    const { doc } = applyOps(agent, [
      { op: "update", id: "f", props: { "layout.align": "center" } },
    ]);
    expect(doc.nodes.f).toMatchObject({
      layout: { mode: "row", gap: 24, align: "center" },
    });
  });

  it("undoes only the patched keys", () => {
    const { doc, inverse } = applyOps(start(), [
      {
        op: "update",
        id: "f",
        props: { "layout.align": "center", "stroke.width": 2 },
      },
    ]);
    expect(inverse).toEqual([
      {
        op: "update",
        id: "f",
        props: { "layout.align": "start", "stroke.width": 1 },
      },
    ]);
    const agent = applyOps(doc, [
      { op: "update", id: "f", props: { "layout.gap": 40 } },
    ]).doc;
    const undone = applyOps(agent, inverse).doc;
    expect(undone.nodes.f).toMatchObject({
      layout: { mode: "row", gap: 40, align: "start" },
      stroke: { width: 1 },
    });
  });

  it("deletes a key with null and restores it on undo", () => {
    const { doc, inverse } = applyOps(start(), [
      { op: "update", id: "f", props: { "filter.saturate": null } },
    ]);
    expect((doc.nodes.f as { filter: Record<string, unknown> }).filter).toEqual(
      { blur: 2 },
    );
    expect(applyOps(doc, inverse).doc.nodes.f).toMatchObject({
      filter: { blur: 2, saturate: 1.5 },
    });
  });

  it("creates the field when it is missing, and undo removes it", () => {
    const { doc, inverse } = applyOps(start(), [
      {
        op: "update",
        id: "f",
        props: { "outline.color": "#ff0000", "outline.width": 2 },
      },
    ]);
    expect(doc.nodes.f).toMatchObject({
      outline: { color: "#ff0000", width: 2 },
    });
    expect(inverse).toEqual([
      { op: "update", id: "f", props: { outline: null } },
    ]);
  });

  it("refuses deeper paths, a field that is not an object, and mixing a field with its keys", () => {
    expect(() =>
      applyOps(start(), [
        { op: "update", id: "f", props: { "layout.padding.top": 4 } },
      ]),
    ).toThrow(/one level deep/);
    expect(() =>
      applyOps(start(), [{ op: "update", id: "f", props: { "width.x": 4 } }]),
    ).toThrow(/not an object/);
    expect(() =>
      applyOps(start(), [
        {
          op: "update",
          id: "f",
          props: { layout: { mode: "column" }, "layout.gap": 4 },
        },
      ]),
    ).toThrow(/same update/);
    expect(() =>
      applyOps(start(), [{ op: "update", id: "f", props: { "nope.x": 4 } }]),
    ).toThrow(/unknown field/);
  });

  it("validates the merged value", () => {
    expect(() =>
      applyOps(start(), [
        { op: "update", id: "f", props: { "layout.mode": "diagonal" } },
      ]),
    ).toThrow(/invalid update/);
  });
});
