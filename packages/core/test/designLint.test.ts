import { describe, expect, it } from "vitest";
import { applyOps, createDocument, lintDocument, type Document, type LintIssue, type Op } from "../src/index.js";

function build(rules: unknown[], extra: Op[] = []): Document {
  return applyOps(createDocument("DS", "d1"), [
    { op: "set_tokens", tokens: { red: "#ee4a35", ink: "#1d1a1f" }, collection: "color" },
    { op: "set_tokens", tokens: { "space.4": 4, "space.8": 8, "space.16": 16 }, collection: "space" },
    { op: "set_tokens", tokens: { "font.sans": "Inter", "font.mono": "JetBrains Mono" }, type: "fontFamily" },
    { op: "create", node: { id: "btn", type: "frame", name: "Button", width: 100, height: 32, component: true, fill: "$red" } },
    ...extra,
    { op: "set_design_system", designSystem: { rules } },
  ] as Op[]).doc;
}

const design = (doc: Document, opts = {}) => lintDocument(doc, opts).filter((i) => i.rule === "design-rule");

describe("design-rule lint (PAP-A-144)", () => {
  it("token-only: a literal color is a finding with the closest token, a $token or transparent is not", () => {
    const doc = build([{ id: "r2", text: "Colors come from tokens.", check: { kind: "token-only", props: ["fill"] } }], [
      { op: "create", node: { id: "card", type: "frame", name: "Card", width: 10, height: 10, fill: "#EE4A35" } },
      { op: "create", node: { id: "ok", type: "frame", name: "Ok", width: 10, height: 10, fill: "$ink" } },
      { op: "create", node: { id: "clear", type: "frame", name: "Clear", width: 10, height: 10, fill: "transparent" } },
    ]);
    const found = design(doc);
    expect(found).toEqual<LintIssue[]>([
      {
        rule: "design-rule",
        severity: "warning",
        nodeId: "card",
        message: 'rule r2 (token-only): fill "#EE4A35" is not a token; use $red',
        ruleId: "r2",
        check: "token-only",
        prop: "fill",
        value: "#EE4A35",
        source: "local",
        text: "Colors come from tokens.",
        suggest: "$red",
      },
    ]);
  });

  it("scale: a value on the scale passes (as a token or its value), one off it names the nearest step", () => {
    const doc = build([{ id: "r3", text: "Spacing follows space.*", check: { kind: "scale", props: ["gap", "padding"], collection: "space" } }], [
      { op: "create", node: { id: "a", type: "frame", name: "A", width: 10, height: 10, layout: { mode: "row", gap: 8, padding: "$space.16" } } },
      { op: "create", node: { id: "b", type: "frame", name: "B", width: 10, height: 10, layout: { mode: "row", gap: 7, padding: 0 } } },
      { op: "create", node: { id: "c", type: "frame", name: "C", width: 10, height: 10, layout: { mode: "none", gap: 13 } } },
    ]);
    expect(design(doc).map((i) => [i.nodeId, i.prop, i.value, i.suggest, i.message])).toEqual([["b", "gap", 7, "$space.8", "rule r3 (scale): gap 7 is off the space.* scale; use $space.8"]]);
  });

  it("font: a family of the font tokens passes, another names the first font token", () => {
    const doc = build([{ id: "r4", text: "Inter and JetBrains Mono only.", check: { kind: "font", tokens: ["font.sans", "font.mono"] } }], [
      { op: "create", node: { id: "t1", type: "text", text: "Hi", fontFamily: "Inter, system-ui, sans-serif" } },
      { op: "create", node: { id: "t2", type: "text", text: "Hi", fontFamily: "$font.mono" } },
      { op: "create", node: { id: "t3", type: "text", text: "Hi", fontFamily: "Comic Sans MS" } },
    ]);
    expect(design(doc).map((i) => [i.nodeId, i.value, i.suggest])).toEqual([["t3", "Comic Sans MS", "$font.sans"]]);
  });

  it("prefer-component: a frame named like the match is a finding; the component, its instances and their insides are not", () => {
    const doc = build([{ id: "r1", text: "Buttons use Button.", check: { kind: "prefer-component", component: "btn", match: "button" } }], [
      { op: "create", node: { id: "hand", type: "frame", name: "Save button", width: 10, height: 10 } },
      { op: "create", parentId: "btn", node: { id: "inner", type: "frame", name: "button label box", width: 10, height: 10 } },
    ]);
    expect(design(doc).map((i) => [i.nodeId, i.suggest, i.message])).toEqual([["hand", "btn", 'rule r1 (prefer-component): "Save button" looks like Button; use an instance of it']]);
  });

  it("inherited rules come first with their library as the source, lintIgnore and minSeverity apply", () => {
    const doc = build([], [{ op: "create", node: { id: "card", type: "frame", name: "Card", width: 10, height: 10, fill: "#123456", lintIgnore: [] } }]);
    const inherited = [{ libraryId: "brand", version: 3, designSystem: { rules: [{ id: "r2", text: "Colors from tokens.", check: { kind: "token-only" as const, props: ["fill" as const] } }] } }];
    const [f] = design(doc, { inherited });
    expect(f).toMatchObject({ nodeId: "card", ruleId: "r2", source: { libraryId: "brand", version: 3 }, suggest: "$ink" });
    expect(design(doc, { inherited, minSeverity: "error" })).toEqual([]);
    const ignored = applyOps(doc, [{ op: "update", id: "card", props: { lintIgnore: ["design-rule"] } }]).doc;
    expect(design(ignored, { inherited })).toEqual([]);
  });

  it("a workspace without rules has no design-rule findings", () => {
    expect(design(build([]))).toEqual([]);
  });
});
