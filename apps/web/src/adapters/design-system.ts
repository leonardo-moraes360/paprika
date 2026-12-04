import { describeDesignSystem, designLint, renderHTML, tokenValue, type DesignRule, type DesignSource, type DesignSystemView, type Document, type Op } from "@paprika/core";
import type { DsComponent, DsComponentGroup, DsLibrary, DsRule, DsSection, DsToken, DsTokenGroup, DsTokenKind, DsRuleOptions } from "@/components/frontends/design-system";

const sourceKey = (source: DesignSource) => (source === "local" ? "local" : `${source.libraryId}@${source.version}`);

const colorLike = (v: unknown) => typeof v === "string" && /^(#|rgb|hsl|oklch|oklab|color\()/i.test(v.trim());

function kindOf(type: string | undefined, value: unknown): DsTokenKind {
  if (type === "color") return "color";
  if (type === "length" || type === "letterSpacing" || type === "lineHeight") return "scale";
  if (type === "fontFamily" || type === "fontSize" || type === "fontWeight") return "type";
  if (type) return "other";
  if (colorLike(value)) return "color";
  if (typeof value === "number") return "scale";
  return "other";
}

function shown(doc: Document, name: string, mode?: string): string {
  const v = tokenValue(doc, name, mode);
  return v === undefined ? "" : String(v);
}

/** Whether the workspace shows a Design system entry in the page list (ADR 0019: when it has tokens, components or a design system). */
export function hasDesignSystem(doc: Document | null): boolean {
  if (!doc) return false;
  if (doc.designSystem || Object.keys(doc.tokens).length > 0) return true;
  const known = componentScan.get(doc.nodes);
  if (known !== undefined) return known;
  let found = false;
  for (const id in doc.nodes) {
    const n = doc.nodes[id] as { type: string; component?: boolean; sourceId?: string };
    if (n.type === "frame" && n.component === true && n.sourceId === undefined) {
      found = true;
      break;
    }
  }
  componentScan.set(doc.nodes, found);
  return found;
}

const componentScan = new WeakMap<object, boolean>();

/** A small preview of a component: the HTML export of its subtree, drawn in a sandboxed frame by the page. */
export function componentPreview(doc: Document, id: string): DsComponent["preview"] {
  try {
    const { html, bounds } = renderHTML(doc, { rootId: id, background: "transparent" });
    if (!(bounds.width > 0 && bounds.height > 0)) return undefined;
    return { html, width: bounds.width, height: bounds.height };
  } catch {
    return undefined;
  }
}

export type DesignSystemData = {
  view: DesignSystemView;
  sections: DsSection[];
  modes: string[];
  counts: { tokens: number; components: number; rules: number; localRules: number };
  ruleOptions: DsRuleOptions;
};

/**
 * Everything the Design system page shows, from the document alone: what `get_design_system` returns, grouped for the page.
 * `libraries` names the libraries the workspace loaded (none until the libraries work lands), so inherited items get a heading.
 */
export function designSystemData(doc: Document, libraries: readonly DsLibrary[] = [], previews = true, fallbackGroup = "Components", fallbackTokens = "Tokens"): DesignSystemData {
  const view = describeDesignSystem(doc);
  const modes = Object.keys(doc.modes ?? {});
  const sections = new Map<string, DsSection>();
  const section = (source: DesignSource): DsSection => {
    const key = sourceKey(source);
    let s = sections.get(key);
    if (!s) {
      const library = source === "local" ? undefined : (libraries.find((l) => l.id === source.libraryId && l.version === source.version) ?? { id: source.libraryId, name: source.libraryId, version: source.version });
      s = { key, ...(library ? { library } : {}), tokenGroups: [], componentGroups: [], rules: [] };
      sections.set(key, s);
    }
    return s;
  };
  section("local");

  for (const t of view.tokens) {
    const s = section(t.source);
    const kind = kindOf(t.type, t.value);
    const title = t.collection ?? fallbackTokens;
    let group: DsTokenGroup | undefined = s.tokenGroups.find((g) => g.title === title && g.kind === kind);
    if (!group) {
      group = { title, kind, tokens: [] };
      s.tokenGroups.push(group);
    }
    const token: DsToken = { name: t.name, value: shown(doc, t.name) };
    if (kind === "color") token.modes = modes.map((m) => shown(doc, t.name, m));
    if (kind === "scale") {
      const n = Number(tokenValue(doc, t.name));
      if (Number.isFinite(n)) token.length = n;
    }
    if (t.type) token.type = t.type;
    group.tokens.push(token);
  }

  for (const c of view.components) {
    const s = section(c.source);
    const title = c.group ?? fallbackGroup;
    let group: DsComponentGroup | undefined = s.componentGroups.find((g) => g.title === title);
    if (!group) {
      group = { title, components: [] };
      s.componentGroups.push(group);
    }
    const item: DsComponent = {
      id: c.id,
      name: c.name || c.id,
      props: (c.props as { name: string; type: string; options?: string[] }[]).map((p) => (p.type === "variant" && p.options ? `${p.name}: ${p.options.join(" | ")}` : `${p.name}: ${p.type}`)),
      slots: c.slots,
    };
    if (typeof c.width === "number" && typeof c.height === "number") item.size = `${Math.round(c.width)} × ${Math.round(c.height)}`;
    if (previews) {
      const preview = componentPreview(doc, c.id);
      if (preview) item.preview = preview;
    }
    group.components.push(item);
  }

  for (const r of view.rules) {
    const rule: DsRule = { id: r.id, text: r.text, editable: r.source === "local" };
    if (r.check) rule.check = r.check;
    section(r.source).rules.push(rule);
  }

  const ordered = [...sections.values()].sort((a, b) => (a.key === "local" ? 1 : 0) - (b.key === "local" ? 1 : 0));
  const collections = [...new Set(view.tokens.flatMap((t) => (t.collection ? [t.collection] : [])))];
  const fontTokens = view.tokens.filter((t) => t.type === "fontFamily" || (!t.type && typeof t.value === "string" && !colorLike(t.value) && !String(t.value).startsWith("$"))).map((t) => t.name);
  return {
    view,
    sections: ordered,
    modes,
    counts: { tokens: view.tokens.length, components: view.components.length, rules: view.rules.length, localRules: view.rules.filter((r) => r.source === "local").length },
    ruleOptions: { collections, fontTokens, tokens: view.tokens.map((t) => t.name), components: view.components.map((c) => ({ id: c.id, name: c.name || c.id })) },
  };
}

/** A rule id not used yet: r1, r2, ... */
export function nextRuleId(doc: Document): string {
  const used = new Set((doc.designSystem?.rules ?? []).map((r) => r.id));
  let i = used.size + 1;
  while (used.has(`r${i}`)) i++;
  return `r${i}`;
}

/** The op that writes one local rule (new, or in place of `previousId`), keeping the rest of the design system. */
export function saveRuleOp(doc: Document, rule: DesignRule, previousId: string | null): Op {
  const ds = structuredClone(doc.designSystem ?? {});
  const rules = [...(ds.rules ?? [])];
  const at = previousId === null ? -1 : rules.findIndex((r) => r.id === previousId);
  if (at >= 0) rules[at] = rule;
  else rules.push(rule);
  ds.rules = rules;
  return { op: "set_design_system", designSystem: ds };
}

/** The op that removes one local rule; an empty design system is removed whole. */
export function deleteRuleOp(doc: Document, id: string): Op {
  const ds = structuredClone(doc.designSystem ?? {});
  const rules = (ds.rules ?? []).filter((r) => r.id !== id);
  if (rules.length > 0) ds.rules = rules;
  else delete ds.rules;
  return { op: "set_design_system", designSystem: ds.pages || ds.groups || ds.rules ? ds : null };
}

/** How many design-rule findings each local rule has now (PAP-A-144), for the counts on the Design system page. */
export function ruleFindingCounts(doc: Document): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!doc.designSystem?.rules?.some((r) => r.check)) return counts;
  for (const r of doc.designSystem.rules) if (r.check) counts[r.id] = 0;
  for (const f of designLint(doc, Object.keys(doc.nodes))) {
    if (f.source === "local") counts[f.ruleId] = (counts[f.ruleId] ?? 0) + 1;
  }
  return counts;
}
