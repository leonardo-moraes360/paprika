import { elements, type MarkupElement } from "./markup.js";
import { round4 } from "./num.js";

const CSS_MAX_CHARS = 512_000;
const CSS_MAX_RULES = 4_000;
const CSS_MAX_SELECTORS = 64;
const CSS_MAX_DECLS = 256;
const CSS_MAX_VAR_DEPTH = 8;
const CSS_MAX_VAL_LEN = 512;

interface Decl {
  name: string;
  value: string;
  important: boolean;
}

interface AttrMatch {
  name: string;
  op: "" | "=" | "~=" | "|=" | "^=" | "$=" | "*=";
  value: string;
  ci: boolean;
}

interface Compound {
  tag: string; // "" | "*" | lowercase tag
  id: string;
  classes: string[];
  attrs: AttrMatch[];
  pseudos: Pseudo[];
  never: boolean;
}

type Pseudo =
  | { kind: "root" | "first-child" | "last-child" | "only-child" | "empty" }
  | { kind: "not"; arg: Compound };

type Combinator = " " | ">" | "+" | "~";

interface Selector {
  parts: Compound[];
  combinators: Combinator[];
  a: number;
  b: number;
  c: number;
}

interface Rule {
  selector: Selector;
  decls: Decl[];
  order: number;
}

interface DomNode {
  el: MarkupElement;
  parent: DomNode | null;
  siblings: DomNode[];
  index: number;
  children: DomNode[];
}

interface Winner {
  value: string;
  important: boolean;
  inline: boolean;
  a: number;
  b: number;
  c: number;
  order: number;
}

function asciiLower(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[i];
  }
  return out;
}

function isWS(c: string | undefined): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
}

function isIdentChar(c: string | undefined): boolean {
  if (!c) return false;
  const code = c.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    c === "-" ||
    c === "_" ||
    code >= 128
  );
}

function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const q = c;
      out += c;
      i++;
      while (i < src.length) {
        const ch = src[i];
        out += ch;
        i++;
        if (ch === "\\" && i < src.length) {
          out += src[i];
          i++;
        } else if (ch === q) {
          break;
        }
      }
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      out += " ";
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function skipString(s: string, i: number): number {
  const q = s[i];
  i++;
  while (i < s.length) {
    if (s[i] === "\\" && i + 1 < s.length) {
      i += 2;
      continue;
    }
    if (s[i] === q) return i + 1;
    i++;
  }
  return i;
}

function findMatching(s: string, start: number, open: string, close: string): number {
  let depth = 0;
  let i = start;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") {
      i = skipString(s, i);
      continue;
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return s.length;
}

function parseDeclarations(body: string): Decl[] {
  const out: Decl[] = [];
  let i = 0;
  let start = 0;
  let paren = 0;
  let bracket = 0;
  const flush = (end: number) => {
    if (out.length >= CSS_MAX_DECLS) return;
    const raw = body.slice(start, end).trim();
    if (!raw) return;
    const colon = raw.indexOf(":");
    if (colon <= 0) return;
    const rawName = raw.slice(0, colon).trim();
    if (!rawName) return;
    const name = rawName.startsWith("--") ? rawName : asciiLower(rawName);
    let val = raw.slice(colon + 1).trim();
    let important = false;
    if (val.length >= 10) {
      const bang = val.lastIndexOf("!");
      if (bang >= 0 && asciiLower(val.slice(bang + 1).trim()) === "important") {
        important = true;
        val = val.slice(0, bang).trim();
      }
    }
    if (!val || val.length > CSS_MAX_VAL_LEN) return;
    out.push({ name, value: val, important });
  };
  while (i < body.length) {
    const c = body[i];
    if (c === '"' || c === "'") {
      i = skipString(body, i);
      continue;
    }
    if (c === "(") paren++;
    else if (c === ")" && paren > 0) paren--;
    else if (c === "[") bracket++;
    else if (c === "]" && bracket > 0) bracket--;
    else if (c === ";" && paren === 0 && bracket === 0) {
      flush(i);
      start = i + 1;
    }
    i++;
  }
  flush(body.length);
  return out;
}

function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = [];
  let i = 0;
  let start = 0;
  let paren = 0;
  let bracket = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") {
      i = skipString(s, i);
      continue;
    }
    if (c === "(") paren++;
    else if (c === ")" && paren > 0) paren--;
    else if (c === "[") bracket++;
    else if (c === "]" && bracket > 0) bracket--;
    else if (c === sep && paren === 0 && bracket === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  out.push(s.slice(start));
  return out;
}

function parseCompound(s: string, i: number, allowNot: boolean): { comp: Compound; next: number } | null {
  const comp: Compound = { tag: "", id: "", classes: [], attrs: [], pseudos: [], never: false };
  const start = i;
  if (s[i] === "*") {
    comp.tag = "*";
    i++;
  } else if (isIdentChar(s[i])) {
    const t0 = i;
    while (i < s.length && isIdentChar(s[i])) i++;
    comp.tag = asciiLower(s.slice(t0, i));
  }
  while (i < s.length) {
    const c = s[i];
    if (isWS(c) || c === ">" || c === "+" || c === "~") break;
    if (c === "#") {
      i++;
      const t0 = i;
      while (i < s.length && isIdentChar(s[i])) i++;
      if (i === t0) return null;
      const id = s.slice(t0, i);
      if (comp.id && comp.id !== id) comp.never = true;
      comp.id = id;
    } else if (c === ".") {
      i++;
      const t0 = i;
      while (i < s.length && isIdentChar(s[i])) i++;
      if (i === t0) return null;
      comp.classes.push(s.slice(t0, i));
    } else if (c === "[") {
      const close = findMatching(s, i, "[", "]");
      if (close >= s.length) return null;
      const inner = s.slice(i + 1, close).trim();
      const m = parseAttrMatch(inner);
      if (!m) return null;
      comp.attrs.push(m);
      i = close + 1;
    } else if (c === ":") {
      if (s[i + 1] === ":") {
        // Pseudo-element (::before, ::after, etc.) — skip rule safely.
        i += 2;
        while (i < s.length && isIdentChar(s[i])) i++;
        if (s[i] === "(") i = findMatching(s, i, "(", ")") + 1;
        comp.never = true;
        continue;
      }
      i++;
      const t0 = i;
      while (i < s.length && isIdentChar(s[i])) i++;
      if (i === t0) return null;
      const pname = asciiLower(s.slice(t0, i));
      if (s[i] === "(") {
        const close = findMatching(s, i, "(", ")");
        if (close >= s.length) return null;
        const argRaw = s.slice(i + 1, close).trim();
        i = close + 1;
        if (pname === "not" && allowNot) {
          const parsed = parseCompound(argRaw, 0, false);
          if (!parsed || parsed.next !== argRaw.length) {
            comp.never = true;
          } else {
            comp.pseudos.push({ kind: "not", arg: parsed.comp });
          }
        } else {
          comp.never = true;
        }
      } else if (
        pname === "root" ||
        pname === "first-child" ||
        pname === "last-child" ||
        pname === "only-child" ||
        pname === "empty"
      ) {
        comp.pseudos.push({ kind: pname });
      } else {
        // :hover, :focus, :active, :before, :after, etc.
        comp.never = true;
      }
    } else {
      return null;
    }
  }
  if (i === start) return null;
  return { comp, next: i };
}

function parseAttrMatch(inner: string): AttrMatch | null {
  let i = 0;
  while (i < inner.length && isWS(inner[i])) i++;
  const n0 = i;
  while (i < inner.length && isIdentChar(inner[i])) i++;
  if (i === n0) return null;
  const name = asciiLower(inner.slice(n0, i));
  while (i < inner.length && isWS(inner[i])) i++;
  if (i >= inner.length) return { name, op: "", value: "", ci: false };
  let op: AttrMatch["op"] = "";
  if (inner[i] === "=") {
    op = "=";
    i++;
  } else if (
    (inner[i] === "~" || inner[i] === "|" || inner[i] === "^" || inner[i] === "$" || inner[i] === "*") &&
    inner[i + 1] === "="
  ) {
    op = (inner[i] + "=") as AttrMatch["op"];
    i += 2;
  } else {
    return null;
  }
  while (i < inner.length && isWS(inner[i])) i++;
  if (i >= inner.length) return null;
  let value = "";
  if (inner[i] === '"' || inner[i] === "'") {
    const q = inner[i];
    i++;
    while (i < inner.length && inner[i] !== q) {
      if (inner[i] === "\\" && i + 1 < inner.length) {
        i++;
      }
      value += inner[i];
      i++;
    }
    if (i < inner.length) i++;
  } else {
    const v0 = i;
    while (i < inner.length && !isWS(inner[i])) i++;
    value = inner.slice(v0, i);
  }
  while (i < inner.length && isWS(inner[i])) i++;
  let ci = false;
  if (i < inner.length && (inner[i] === "i" || inner[i] === "I")) {
    ci = true;
    i++;
  }
  while (i < inner.length && isWS(inner[i])) i++;
  if (i < inner.length) return null;
  return { name, op, value, ci };
}

function compoundSpecificity(c: Compound): [number, number, number] {
  let a = c.id ? 1 : 0;
  let b = c.classes.length + c.attrs.length;
  let t = c.tag && c.tag !== "*" ? 1 : 0;
  for (const p of c.pseudos) {
    if (p.kind === "not") {
      const [na, nb, nt] = compoundSpecificity(p.arg);
      a += na;
      b += nb;
      t += nt;
    } else {
      b += 1;
    }
  }
  return [a, b, t];
}

function parseSelector(raw: string): Selector | null {
  const s = raw.trim();
  if (!s) return null;
  const parts: Compound[] = [];
  const combinators: Combinator[] = [];
  let i = 0;
  while (i < s.length) {
    const parsed = parseCompound(s, i, true);
    if (!parsed) return null;
    if (parsed.comp.never) return null;
    parts.push(parsed.comp);
    i = parsed.next;
    let sawSpace = false;
    while (i < s.length && isWS(s[i])) {
      sawSpace = true;
      i++;
    }
    if (i >= s.length) break;
    let comb: Combinator | "" = "";
    if (s[i] === ">" || s[i] === "+" || s[i] === "~") {
      comb = s[i] as Combinator;
      i++;
      while (i < s.length && isWS(s[i])) i++;
    } else if (sawSpace) {
      comb = " ";
    } else {
      return null;
    }
    if (i >= s.length) return null;
    combinators.push(comb);
  }
  if (!parts.length) return null;
  let a = 0;
  let b = 0;
  let c = 0;
  for (const p of parts) {
    const [pa, pb, pc] = compoundSpecificity(p);
    a += pa;
    b += pb;
    c += pc;
  }
  return { parts, combinators, a, b, c };
}

function parseStylesheet(css: string, rules: Rule[], warn: (w: string) => void): void {
  const clean = stripComments(css);
  parseBlock(clean, rules, warn);
}

function parseBlock(src: string, rules: Rule[], warn: (w: string) => void): void {
  let i = 0;
  while (i < src.length && rules.length < CSS_MAX_RULES) {
    while (i < src.length && (isWS(src[i]) || src[i] === ";")) i++;
    if (i >= src.length) break;
    if (src[i] === "@") {
      const start = i;
      i++;
      const n0 = i;
      while (i < src.length && isIdentChar(src[i])) i++;
      const atName = asciiLower(src.slice(n0, i));
      let j = i;
      while (j < src.length && src[j] !== "{" && src[j] !== ";") {
        if (src[j] === '"' || src[j] === "'") j = skipString(src, j);
        else j++;
      }
      if (j >= src.length) break;
      const prelude = src.slice(i, j).trim();
      if (src[j] === ";") {
        if (atName === "import") warn("@import rules are not fetched");
        i = j + 1;
        continue;
      }
      const close = findMatching(src, j, "{", "}");
      const inner = src.slice(j + 1, close);
      i = close < src.length ? close + 1 : src.length;
      if (atName === "media") {
        const cond = asciiLower(prelude).replace(/\s+/g, " ").trim();
        if (cond === "" || cond === "all" || cond === "screen") {
          parseBlock(inner, rules, warn);
        } else {
          warn("@media queries are not evaluated");
        }
      } else if (atName === "layer") {
        parseBlock(inner, rules, warn);
      } else if (atName === "import") {
        warn("@import rules are not fetched");
      }
      void start;
      continue;
    }
    const open = findPreludeEnd(src, i);
    if (open >= src.length) break;
    if (src[open] === ";") {
      i = open + 1;
      continue;
    }
    const prelude = src.slice(i, open).trim();
    const close = findMatching(src, open, "{", "}");
    const body = src.slice(open + 1, close);
    i = close < src.length ? close + 1 : src.length;
    if (!prelude) continue;
    const decls = parseDeclarations(body);
    if (!decls.length) continue;
    const sels = splitTopLevel(prelude, ",");
    const limit = Math.min(sels.length, CSS_MAX_SELECTORS);
    for (let s = 0; s < limit && rules.length < CSS_MAX_RULES; s++) {
      const sel = parseSelector(sels[s]!);
      if (sel) {
        rules.push({ selector: sel, decls, order: rules.length });
      }
    }
  }
}

function findPreludeEnd(src: string, i: number): number {
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      i = skipString(src, i);
      continue;
    }
    if (c === "{" || c === ";") return i;
    i++;
  }
  return src.length;
}

function matchesAttr(el: MarkupElement, m: AttrMatch): boolean {
  const raw = el.attrs.get(m.name);
  if (raw === undefined) return false;
  if (m.op === "") return true;
  const hay = m.ci ? asciiLower(raw) : raw;
  const needle = m.ci ? asciiLower(m.value) : m.value;
  switch (m.op) {
    case "=":
      return hay === needle;
    case "~=":
      return needle.length > 0 && hay.trim().split(/\s+/).includes(needle);
    case "|=":
      return hay === needle || hay.startsWith(needle + "-");
    case "^=":
      return needle.length > 0 && hay.startsWith(needle);
    case "$=":
      return needle.length > 0 && hay.endsWith(needle);
    case "*=":
      return needle.length > 0 && hay.includes(needle);
  }
}

function matchesCompound(node: DomNode, c: Compound): boolean {
  if (c.never) return false;
  const el = node.el;
  if (c.tag && c.tag !== "*" && el.tag !== c.tag) return false;
  if (c.id && el.attrs.get("id") !== c.id) return false;
  if (c.classes.length) {
    const cls = (el.attrs.get("class") ?? "").trim();
    if (!cls) return false;
    const parts = cls.split(/\s+/);
    for (const want of c.classes) {
      if (!parts.includes(want)) return false;
    }
  }
  for (const a of c.attrs) {
    if (!matchesAttr(el, a)) return false;
  }
  for (const p of c.pseudos) {
    switch (p.kind) {
      case "root":
        if (node.parent !== null) return false;
        break;
      case "first-child":
        if (node.index !== 0) return false;
        break;
      case "last-child":
        if (node.index !== node.siblings.length - 1) return false;
        break;
      case "only-child":
        if (node.siblings.length !== 1) return false;
        break;
      case "empty":
        if (el.children.some((ch) => typeof ch !== "string" || ch.length > 0)) return false;
        break;
      case "not":
        if (matchesCompound(node, p.arg)) return false;
        break;
    }
  }
  return true;
}

function matchesAt(node: DomNode, sel: Selector, idx: number): boolean {
  if (!matchesCompound(node, sel.parts[idx]!)) return false;
  if (idx === 0) return true;
  const comb = sel.combinators[idx - 1]!;
  switch (comb) {
    case ">":
      return node.parent !== null && matchesAt(node.parent, sel, idx - 1);
    case " ": {
      let cur = node.parent;
      while (cur) {
        if (matchesAt(cur, sel, idx - 1)) return true;
        cur = cur.parent;
      }
      return false;
    }
    case "+":
      return node.index > 0 && matchesAt(node.siblings[node.index - 1]!, sel, idx - 1);
    case "~": {
      for (let j = node.index - 1; j >= 0; j--) {
        if (matchesAt(node.siblings[j]!, sel, idx - 1)) return true;
      }
      return false;
    }
  }
}

function matchesSelector(node: DomNode, sel: Selector): boolean {
  return matchesAt(node, sel, sel.parts.length - 1);
}

function winsOver(cand: Winner, cur: Winner | undefined): boolean {
  if (!cur) return true;
  if (cand.important !== cur.important) return cand.important;
  if (cand.inline !== cur.inline) return cand.inline;
  if (cand.a !== cur.a) return cand.a > cur.a;
  if (cand.b !== cur.b) return cand.b > cur.b;
  if (cand.c !== cur.c) return cand.c > cur.c;
  return cand.order >= cur.order;
}

function resolveVars(val: string, vars: ReadonlyMap<string, string>, depth: number): string {
  if (depth >= CSS_MAX_VAR_DEPTH || !val.includes("var(")) return val;
  let out = "";
  let i = 0;
  while (i < val.length) {
    const idx = val.indexOf("var(", i);
    if (idx < 0) {
      out += val.slice(i);
      break;
    }
    out += val.slice(i, idx);
    const close = findMatching(val, idx + 3, "(", ")");
    if (close >= val.length) {
      out += val.slice(idx);
      break;
    }
    const inner = val.slice(idx + 4, close);
    let comma = -1;
    let paren = 0;
    for (let k = 0; k < inner.length; k++) {
      const ch = inner[k];
      if (ch === '"' || ch === "'") {
        k = skipString(inner, k) - 1;
        continue;
      }
      if (ch === "(") paren++;
      else if (ch === ")" && paren > 0) paren--;
      else if (ch === "," && paren === 0) {
        comma = k;
        break;
      }
    }
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma < 0 ? "" : inner.slice(comma + 1).trim();
    const raw = name.startsWith("--") ? vars.get(name) : undefined;
    const replacement = raw !== undefined ? resolveVars(raw, vars, depth + 1) : fallback ? resolveVars(fallback, vars, depth + 1) : "";
    if (out.length + replacement.length > CSS_MAX_VAL_LEN) return val.slice(0, CSS_MAX_VAL_LEN);
    out += replacement;
    i = close + 1;
  }
  return out.trim();
}

const LENGTH_PROPS = new Set([
  "font-size",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "gap",
  "row-gap",
  "column-gap",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-radius",
  "border-width",
  "letter-spacing",
  "line-height",
  "left",
  "top",
  "outline-offset",
]);

function fmtPx(n: number): string {
  const r = round4(n);
  return `${r === 0 ? 0 : r}px`;
}

const CSS_NUM = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function resolveUnitToken(tok: string, emBase: number, remBase: number): string {
  const lower = asciiLower(tok);
  if (lower.endsWith("rem")) {
    const raw = lower.slice(0, -3);
    if (CSS_NUM.test(raw)) {
      const num = Number(raw);
      if (Number.isFinite(num)) return fmtPx(num * remBase);
    }
  } else if (lower.endsWith("em")) {
    const raw = lower.slice(0, -2);
    if (CSS_NUM.test(raw)) {
      const num = Number(raw);
      if (Number.isFinite(num)) return fmtPx(num * emBase);
    }
  }
  return tok;
}

function normalizeLengths(prop: string, val: string, emBase: number, remBase: number): string {
  if (!LENGTH_PROPS.has(prop)) return val;
  const parts = val.trim().split(/\s+/);
  let changed = false;
  for (let i = 0; i < parts.length; i++) {
    const next = resolveUnitToken(parts[i]!, emBase, remBase);
    if (next !== parts[i]) {
      parts[i] = next;
      changed = true;
    }
  }
  return changed ? parts.join(" ") : val;
}

function parsePxNum(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const s = asciiLower(val.trim());
  if (!s.endsWith("px")) return undefined;
  const raw = s.slice(0, -2);
  if (!CSS_NUM.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseBox4(val: string | undefined): [string, string, string, string] | null {
  if (!val) return null;
  const p = val.trim().split(/\s+/);
  if (p.length === 1) return [p[0]!, p[0]!, p[0]!, p[0]!];
  if (p.length === 2) return [p[0]!, p[1]!, p[0]!, p[1]!];
  if (p.length === 3) return [p[0]!, p[1]!, p[2]!, p[1]!];
  if (p.length === 4) return [p[0]!, p[1]!, p[2]!, p[3]!];
  return null;
}

function synthesizeShorthands(props: Map<string, string>): void {
  const pt = props.get("padding-top");
  const pr = props.get("padding-right");
  const pb = props.get("padding-bottom");
  const pl = props.get("padding-left");
  if (pt !== undefined || pr !== undefined || pb !== undefined || pl !== undefined) {
    const base = parseBox4(props.get("padding")) ?? ["0px", "0px", "0px", "0px"];
    const t = pt ?? base[0];
    const r = pr ?? base[1];
    const b = pb ?? base[2];
    const l = pl ?? base[3];
    props.set("padding", `${t} ${r} ${b} ${l}`);
  }
  if (!props.has("border")) {
    const bw = props.get("border-width");
    const bs = props.get("border-style");
    const bc = props.get("border-color");
    if (bw && bs && bs !== "none" && bc) {
      props.set("border", `${bw} ${bs} ${bc}`);
    }
  }
  if (!props.has("gap")) {
    const dir = props.get("flex-direction") ?? "";
    const isCol = dir.startsWith("column");
    const primary = isCol ? props.get("row-gap") : props.get("column-gap");
    const fallback = isCol ? props.get("column-gap") : props.get("row-gap");
    const g = primary ?? fallback;
    if (g) props.set("gap", g);
  }
}

function buildDom(el: MarkupElement, parent: DomNode | null): DomNode[] {
  const kids = elements(el);
  const out: DomNode[] = [];
  for (let i = 0; i < kids.length; i++) {
    const node: DomNode = { el: kids[i]!, parent, siblings: out, index: i, children: [] };
    out.push(node);
  }
  for (const node of out) {
    node.children = buildDom(node.el, node);
  }
  return out;
}

export function inlineStyles(root: MarkupElement, warn: (w: string) => void): void {
  let cssTotal = 0;
  const sheets: string[] = [];
  const collect = (el: MarkupElement) => {
    for (const c of elements(el)) {
      if (c.tag === "style") {
        for (const ch of c.children) {
          if (typeof ch === "string" && ch.length) {
            const room = CSS_MAX_CHARS - cssTotal;
            if (room <= 0) {
              warn("stylesheets exceeded size limit and were truncated");
              break;
            }
            sheets.push(ch.length > room ? ch.slice(0, room) : ch);
            cssTotal += Math.min(ch.length, room);
          }
        }
        continue;
      }
      if (c.tag === "link" && asciiLower(c.attrs.get("rel") ?? "") === "stylesheet") {
        warn("external stylesheets (<link>) are not fetched");
        continue;
      }
      collect(c);
    }
  };
  collect(root);

  const rules: Rule[] = [];
  for (const s of sheets) {
    parseStylesheet(s, rules, warn);
  }

  const tops = buildDom(root, null);
  const walk = (node: DomNode, parentVars: ReadonlyMap<string, string>, parentFont: number, rootFont: number) => {
    const winners = new Map<string, Winner>();
    for (const r of rules) {
      if (!matchesSelector(node, r.selector)) continue;
      for (const d of r.decls) {
        const cand: Winner = {
          value: d.value,
          important: d.important,
          inline: false,
          a: r.selector.a,
          b: r.selector.b,
          c: r.selector.c,
          order: r.order,
        };
        if (winsOver(cand, winners.get(d.name))) {
          winners.set(d.name, cand);
        }
      }
    }
    const inlineRaw = node.el.attrs.get("style");
    if (inlineRaw) {
      const inlineDecls = parseDeclarations(inlineRaw);
      for (let idx = 0; idx < inlineDecls.length; idx++) {
        const d = inlineDecls[idx]!;
        const cand: Winner = {
          value: d.value,
          important: d.important,
          inline: true,
          a: 0,
          b: 0,
          c: 0,
          order: rules.length + idx,
        };
        if (winsOver(cand, winners.get(d.name))) {
          winners.set(d.name, cand);
        }
      }
    }

    const vars = new Map(parentVars);
    for (const [k, w] of winners) {
      if (k.startsWith("--")) {
        vars.set(k, w.value);
      }
    }
    for (const [k, w] of winners) {
      if (k.startsWith("--") && w.value.includes("var(")) {
        const resolved = resolveVars(w.value, vars, 0);
        if (resolved) vars.set(k, resolved);
      }
    }

    const resolved = new Map<string, string>();
    for (const [k, w] of winners) {
      if (k.startsWith("--")) continue;
      const v = resolveVars(w.value, vars, 0);
      if (v) resolved.set(k, v);
    }

    let myFont = parentFont;
    let nextRootFont = rootFont;
    const rawFS = resolved.get("font-size");
    if (rawFS !== undefined) {
      const normFS = normalizeLengths("font-size", rawFS, parentFont, rootFont);
      resolved.set("font-size", normFS);
      const pxFS = parsePxNum(normFS);
      if (pxFS !== undefined && pxFS >= 1) {
        myFont = Math.min(1000, pxFS);
        if (node.parent === null) nextRootFont = myFont;
      }
    }
    for (const [k, v] of resolved) {
      if (k === "font-size") continue;
      const norm = normalizeLengths(k, v, myFont, nextRootFont);
      if (norm !== v) resolved.set(k, norm);
    }
    synthesizeShorthands(resolved);

    if (resolved.size > 0) {
      const keys = [...resolved.keys()].sort();
      const parts: string[] = [];
      for (const k of keys) {
        const v = resolved.get(k)!;
        if (!v || v.includes(";")) continue;
        parts.push(`${k}:${v}`);
      }
      if (parts.length > 0) {
        node.el.attrs.set("style", parts.join(";"));
      }
    }

    for (const child of node.children) {
      walk(child, vars, myFont, nextRootFont);
    }
  };

  for (const top of tops) {
    walk(top, new Map(), 16, 16);
  }
}
