import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SITE } from "./root";
import { cssToString, escapeHtml, nodeStyle, pathAttrs, safeHref } from "@paprika/core";

function checkedHref(href: string): string {
  if (!safeHref(href)) throw new Error(`unsafe link href in landing document: ${JSON.stringify(href)}`);
  return escapeHtml(href);
}

const doc = JSON.parse(readFileSync(join(SITE, "design/landing.paprika.json"), "utf8"));
const LINK = /^link:(.+)$/;
const ANCHOR = /^anchor:(.+)$/;
const COPY = /^copy:(.+)$/;
const HEADING = /^h[1-3]$/;
const POSTER = /^poster:(.+)$/;
const DATA_URL = /^data:(image\/[\w.+-]+);base64,(.+)$/;
const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg" };
const BREAKPOINT = "(max-width: 760px)";

/** Document assets (`$name` as an image src) become files under `media/`: one download per image, loaded lazily. */
export function landingMedia(): { file: string; type: string; bytes: Buffer }[] {
  return Object.entries((doc.assets ?? {}) as Record<string, string>).flatMap(([name, src]) => {
    const m = DATA_URL.exec(src);
    if (!m || !EXT[m[1]]) return [];
    return [{ file: `${name}.${EXT[m[1]]}`, type: m[1], bytes: Buffer.from(m[2], "base64") }];
  });
}

function mediaSrc(src: string, base: string): string {
  if (!src.startsWith("$")) return src;
  const name = src.slice(1);
  const m = DATA_URL.exec(doc.assets?.[name] ?? "");
  if (!m || !EXT[m[1]]) throw new Error(`landing asset ${name} is missing or is not a data URL image`);
  return `${base}media/${name}.${EXT[m[1]]}`;
}

type Node = { id: string; type: string; name?: string; text?: string; src?: string; alt?: string; decorative?: boolean; visible?: boolean; children?: string[] };
type Css = Record<string, string | number | undefined>;
type Side = "both" | "desktop" | "mobile";

const kids = (n: Node | null): Node[] => (n ? (n.children ?? []).map((c) => doc.nodes[c]).filter(Boolean) : []);
const attrList = (o: Record<string, unknown>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k === "viewBox" ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${escapeHtml(String(v))}"`)
    .join("");

/**
 * Writes the desktop and the mobile frame of a language as one page. The two trees are walked side by side: a node
 * present in both (same type, name, text, image, path and child count) is written once, with the desktop style in its
 * class and the mobile differences in a media query. Where the trees differ, each side is written on its own and
 * hidden at the other width, so the copy is not repeated for readers and crawlers (one h1, one of each heading).
 */
class Page {
  private rules: string[] = [];
  private mobileRules: string[] = [];
  private classes = new Map<string, string>();
  constructor(private base: string) {}

  private style(node: Node, asRoot: boolean): Css {
    const css = nodeStyle(doc, node as never, { asRoot }) as Css;
    if (asRoot) {
      css.position = "relative";
      css.width = "100%";
      delete css.height;
      delete css.left;
      delete css.top;
      css.minHeight = "100vh";
    }
    return css;
  }

  /** A class with the desktop style and, in the media query, what changes on mobile (properties it drops are reset). */
  private klass(desktop: Css, mobile: Css): string {
    const diff: Css = {};
    for (const [k, v] of Object.entries(mobile)) if (desktop[k] !== v) diff[k] = v;
    for (const k of Object.keys(desktop)) if (!(k in mobile)) diff[k] = k === "display" ? "revert" : "initial";
    const base = cssToString(desktop as never);
    const small = Object.keys(diff).length ? cssToString(diff as never) : "";
    const key = `${base}|${small}`;
    let cls = this.classes.get(key);
    if (cls) return cls;
    cls = `p${this.classes.size.toString(36)}`;
    this.classes.set(key, cls);
    this.rules.push(`.${cls}{${base}}`);
    if (small) this.mobileRules.push(`.${cls}{${small}}`);
    return cls;
  }

  private same(d: Node, m: Node, asRoot: boolean): boolean {
    if (d.type !== m.type || (!asRoot && (d.name ?? "") !== (m.name ?? "")) || (d.text ?? "") !== (m.text ?? "") || (d.src ?? "") !== (m.src ?? "")) return false;
    if (kids(d).length !== kids(m).length) return false;
    return d.type !== "path" || JSON.stringify(pathAttrs(doc, d as never)) === JSON.stringify(pathAttrs(doc, m as never));
  }

  /** `side` says which frames `d` and `m` come from; `edge` is true for the first node of a one-sided subtree. */
  render(d: Node | null, m: Node | null, side: Side, asRoot = false, edge = false): string {
    if (side === "both" && d && m && !this.same(d, m, asRoot)) return this.render(d, null, "desktop", asRoot, true) + this.render(null, m, "mobile", asRoot, true);
    if (side === "both" && !(d && m)) return this.render(d, m, d ? "desktop" : "mobile", asRoot, true);
    const n = (d ?? m)!;
    const hidden: Css = { display: "none" };
    let cls: string;
    if (side === "both") cls = this.klass(this.style(d!, asRoot), this.style(m!, asRoot));
    else if (side === "desktop") cls = this.klass(this.style(n, asRoot), edge ? hidden : this.style(n, asRoot));
    else cls = edge ? this.klass(hidden, this.style(n, asRoot)) : this.klass(this.style(n, asRoot), this.style(n, asRoot));

    const name = n.name ?? "";
    const link = LINK.exec(name);
    const anchor = ANCHOR.exec(name);
    const copy = COPY.exec(name);
    const poster = POSTER.exec(name);
    const id = anchor && side !== "mobile" ? ` id="${escapeHtml(anchor[1])}"` : "";
    const attrs = `class="${cls}"${id}`;
    let inner = "";
    switch (n.type) {
      case "frame": {
        const dk = kids(d);
        const mk = kids(m);
        for (let i = 0; i < Math.max(dk.length, mk.length); i++) inner += this.render(dk[i] ?? null, mk[i] ?? null, side);
        break;
      }
      case "text":
        inner = escapeHtml(n.text ?? "");
        break;
      case "image": {
        const alt = n.decorative ? "" : escapeHtml(n.alt ?? "");
        const src = n.src ?? "";
        const lazy = src.startsWith("$") ? ' loading="lazy" decoding="async"' : "";
        const img = `<img ${attrs} src="${escapeHtml(mediaSrc(src, this.base))}" alt="${alt}"${lazy}${n.decorative ? ' aria-hidden="true"' : ""}>`;
        if (poster) return `<picture style="display:contents"><source media="(prefers-reduced-motion: reduce)" srcset="${escapeHtml(mediaSrc(`$${poster[1]}`, this.base))}">${img}</picture>`;
        if (!link) return img;
        return `<a href="${checkedHref(link[1])}"${/^https?:/.test(link[1]) ? ' rel="noopener noreferrer"' : ""} style="display:inline-flex">${img}</a>`;
      }
      case "path": {
        const a = pathAttrs(doc, n as never);
        return `<svg ${attrs} aria-hidden="true" xmlns="http://www.w3.org/2000/svg"${attrList(a.svg)}><path${attrList(a.path)}/></svg>`;
      }
    }
    if (link) return `<a ${attrs} href="${checkedHref(link[1])}"${/^https?:/.test(link[1]) ? ' rel="noopener noreferrer"' : ""}>${inner}</a>`;
    if (copy) return `<button type="button" ${attrs} data-copy="${escapeHtml(copy[1])}">${inner}</button>`;
    if (n.type === "text" && HEADING.test(name)) return `<${name} ${attrs}>${inner}</${name}>`;
    return `<div ${attrs}>${inner}</div>`;
  }
  css(): string {
    return this.rules.join("") + `@media ${BREAKPOINT}{${this.mobileRules.join("")}}`;
  }
}

/** The landing page of a language for both widths: `html` is the body markup and `css` its stylesheet. */
export function landingFrames(lang: "en" | "pt-BR"): { html: string; css: string } {
  const desktop = doc.nodes[`lp-desktop-${lang}`];
  const mobile = doc.nodes[`lp-mobile-${lang}`];
  if (!desktop || !mobile) throw new Error(`landing frames for ${lang} are missing; run scripts/draw-landing.mjs`);
  const page = new Page(lang === "pt-BR" ? "../" : "");
  const html = page.render(desktop, mobile, "both", true);
  return { html, css: page.css() };
}

export function landingText(lang: "en" | "pt-BR", id: string): string | undefined {
  const root = doc.nodes[`lp-desktop-${lang}`];
  const walk = (n: Node): string | undefined => {
    if (n.name === id && n.type === "text") return n.text;
    for (const c of n.children ?? []) {
      const r = walk(doc.nodes[c]);
      if (r) return r;
    }
  };
  return root ? walk(root) : undefined;
}

const README = { en: "README.md", "pt-BR": "docs/pt-BR/README.md" } as const;

export function setupPrompt(lang: "en" | "pt-BR"): string {
  const md = readFileSync(join(ROOT, README[lang]), "utf8");
  const m = /```text\n([\s\S]*?)\n```/.exec(md);
  if (!m) throw new Error(`setup prompt not found in ${README[lang]}`);
  return m[1];
}
