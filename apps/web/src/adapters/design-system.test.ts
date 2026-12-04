import { applyOps, createDocument, type Document } from "@paprika/core";
import { describe, expect, it } from "vitest";
import { deleteRuleOp, designSystemData, hasDesignSystem, nextRuleId, ruleFindingCounts, saveRuleOp } from "./design-system";

function build(): Document {
  const base = createDocument("DS", "d1");
  return applyOps(base, [
    { op: "set_tokens", tokens: { "color.brand": "#e5484d", "space.2": 8 }, collection: "core" },
    { op: "set_tokens", tokens: { "font.body": "Inter" }, type: "fontFamily" },
    { op: "create", node: { id: "btn", type: "frame", name: "Button", width: 120, height: 32, component: true, fill: "#e5484d" } },
    { op: "set_design_system", designSystem: { groups: [{ name: "Actions", components: ["btn"] }], rules: [{ id: "r1", text: "Use tokens for color", check: { kind: "token-only", props: ["fill"] } }] } },
  ]).doc;
}

describe("design system adapter", () => {
  it("knows whether a workspace has a design system", () => {
    const empty = createDocument("Empty", "d0");
    expect(hasDesignSystem(null)).toBe(false);
    expect(hasDesignSystem(empty)).toBe(false);
    const withComponent = applyOps(empty, [{ op: "create", node: { id: "c", type: "frame", name: "Card", width: 10, height: 10, component: true } }]).doc;
    expect(hasDesignSystem(withComponent)).toBe(true);
    expect(hasDesignSystem(build())).toBe(true);
  });

  it("groups tokens by collection and kind, components by group, and lists local rules as editable", () => {
    const data = designSystemData(build(), [], false);
    expect(data.counts).toEqual({ tokens: 3, components: 1, rules: 1, localRules: 1 });
    const local = data.sections[0]!;
    expect(local.key).toBe("local");
    const groups = local.tokenGroups.map((g) => [g.title, g.kind, g.tokens.map((t) => t.name)]);
    expect(groups).toEqual(
      expect.arrayContaining([
        ["core", "color", ["color.brand"]],
        ["core", "scale", ["space.2"]],
        ["Tokens", "type", ["font.body"]],
      ]),
    );
    expect(local.tokenGroups.find((g) => g.kind === "scale")?.tokens[0]?.length).toBe(8);
    expect(local.componentGroups).toEqual([{ title: "Actions", components: [{ id: "btn", name: "Button", props: [], slots: [], size: "120 × 32" }] }]);
    expect(local.rules).toEqual([{ id: "r1", text: "Use tokens for color", editable: true, check: { kind: "token-only", props: ["fill"] } }]);
    expect(data.ruleOptions).toMatchObject({ collections: ["core"], fontTokens: ["font.body"], components: [{ id: "btn", name: "Button" }] });
  });

  it("writes, replaces and removes local rules with one op each, dropping an empty design system", () => {
    let doc = build();
    expect(nextRuleId(doc)).toBe("r2");
    doc = applyOps(doc, [saveRuleOp(doc, { id: "r2", text: "Spacing from the scale" }, null)]).doc;
    expect(doc.designSystem?.rules?.map((r) => r.id)).toEqual(["r1", "r2"]);
    doc = applyOps(doc, [saveRuleOp(doc, { id: "r1", text: "Colors only from tokens" }, "r1")]).doc;
    expect(doc.designSystem?.rules?.[0]).toEqual({ id: "r1", text: "Colors only from tokens" });
    expect(doc.designSystem?.groups).toHaveLength(1);
    doc = applyOps(doc, [deleteRuleOp(doc, "r1"), deleteRuleOp({ ...doc, designSystem: { ...doc.designSystem, rules: [{ id: "r2", text: "x" }] } }, "r2")]).doc;
    expect(doc.designSystem?.rules).toBeUndefined();
    const bare = applyOps(createDocument("x", "d2"), [{ op: "set_design_system", designSystem: { rules: [{ id: "r1", text: "only" }] } }]).doc;
    expect(deleteRuleOp(bare, "r1")).toEqual({ op: "set_design_system", designSystem: null });
  });

  it("counts the findings of each local rule with a check", () => {
    const doc = applyOps(build(), [{ op: "create", node: { id: "raw", type: "frame", name: "Raw", width: 10, height: 10, fill: "#123456" } }]).doc;
    expect(ruleFindingCounts(doc)).toEqual({ r1: 2 });
    expect(ruleFindingCounts(createDocument("x", "d3"))).toEqual({});
  });
});
