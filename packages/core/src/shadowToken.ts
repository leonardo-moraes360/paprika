import type { Document, ShadowSpec } from "./schema.js";

export type ShadowParse = { shadows: ShadowSpec[] } | { error: string };

const TOKEN_REF = /^\$[\w.-]+$/;
const LENGTH = /^(-?(?:\d+(?:\.\d*)?|\.\d+))(px)?$/;
const COLOR_FN = /^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX = /^#[0-9a-f]{3,8}$/i;
const NAMED = /^[a-z]+$/i;

function splitTop(s: string, sep: "," | " "): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    const hit = depth === 0 && (sep === "," ? ch === "," : /\s/.test(ch));
    if (hit) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function refKind(
  doc: Document | undefined,
  ref: string,
): "length" | "color" | undefined {
  if (!doc) return;
  const name = ref.slice(1);
  const type = doc.tokenMeta?.[name]?.type;
  if (type) return type === "color" ? "color" : "length";
  const v = Object.hasOwn(doc.tokens, name)
    ? doc.tokens[name]
    : Object.values(doc.modes ?? {}).find((m) => Object.hasOwn(m, name))?.[
        name
      ];
  if (typeof v === "number") return "length";
  if (typeof v === "string" && !v.startsWith("$")) return "color";
  return;
}

function layer(doc: Document | undefined, text: string): ShadowSpec | string {
  const parts = splitTop(text, " ");
  let inner = false;
  let color: string | undefined;
  const lengths: (number | string)[] = [];
  let lengthsDone = false;
  let lastUnknown = false;
  for (const p of parts) {
    lastUnknown = false;
    if (p.toLowerCase() === "inset") {
      if (inner) return `"inset" appears twice in "${text}"`;
      inner = true;
      if (lengths.length) lengthsDone = true;
      continue;
    }
    const m = LENGTH.exec(p);
    const kind = TOKEN_REF.test(p) ? refKind(doc, p) : undefined;
    if (
      m ||
      (TOKEN_REF.test(p) &&
        kind !== "color" &&
        !(kind === undefined && lengthsDone && color === undefined))
    ) {
      if (lengthsDone) return `lengths must be together in "${text}"`;
      lengths.push(m ? Number(m[1]) : p);
      lastUnknown = !m && kind === undefined;
      continue;
    }
    if (TOKEN_REF.test(p) || HEX.test(p) || COLOR_FN.test(p) || NAMED.test(p)) {
      if (color !== undefined) return `two colors in "${text}"`;
      if (/[;{}<>]/.test(p)) return `bad color "${p}"`;
      color = p;
      if (lengths.length) lengthsDone = true;
      continue;
    }
    return `cannot read "${p}" in "${text}"`;
  }
  if (color === undefined && lastUnknown) color = String(lengths.pop());
  if (lengths.length < 2 || lengths.length > 4)
    return `a shadow needs 2 to 4 lengths (x y [blur [spread]]) in "${text}"`;
  if (color === undefined) return `a shadow needs a color in "${text}"`;
  const [x, y, blur = 0, spread = 0] = lengths;
  if (typeof blur === "number" && blur < 0)
    return `blur cannot be negative in "${text}"`;
  const s: ShadowSpec = { x: x!, y: y!, blur, spread, color };
  if (inner) s.inner = true;
  return s;
}

export function parseShadowToken(text: string, doc?: Document): ShadowParse {
  const layers = splitTop(text, ",");
  if (!layers.length) return { error: "a shadow token cannot be empty" };
  if (layers.length > 8)
    return { error: "a shadow token holds at most 8 shadows" };
  const shadows: ShadowSpec[] = [];
  for (const l of layers) {
    const r = layer(doc, l);
    if (typeof r === "string") return { error: r };
    shadows.push(r);
  }
  return { shadows };
}
