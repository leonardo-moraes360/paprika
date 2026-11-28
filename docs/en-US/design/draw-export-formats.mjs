#!/usr/bin/env node
// Prancha "PAP-A-093 · Exportar": o diálogo de exportar com todos os formatos do servidor, em escuro e claro,
// montado só com instâncias dos componentes do guia "Interface · marca (nov/2026)" (página 07 Componentes):
// Exportar imagem, Exportar código, Menu dropdown, Item de lista, Campo numérico, Checkbox e Botão de ícone.
// As abas Imagem/Código são a única peça nova (o guia não tem abas).
//
// O workspace de destino precisa ter a página Componentes do guia (ids p7d-* e p7l-*): por exemplo, uma cópia do
// export do guia importada com outro id (`paprika import`).
//
// Uso (--guide e --out dentro da pasta atual ou da pasta temporária do sistema):
//   node docs/en-US/design/draw-export-formats.mjs --url http://127.0.0.1:4777/mcp --workspace <id> \
//     --guide <export do guia .paprika.json> [--out <pasta dos PNGs>]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i];
  const v = process.argv[i + 1];
  if (!k.startsWith("--") || v === undefined || v.startsWith("--")) {
    console.error(`argumento inválido: ${k}`);
    process.exit(2);
  }
  args[k.slice(2)] = v;
}
if (!args.url || !args.workspace || !args.guide) {
  console.error("uso: draw-export-formats.mjs --url <http://host:porta/mcp> --workspace <id> --guide <export do guia> [--out <pasta>]");
  process.exit(2);
}

// Arquivos só dentro da pasta atual ou da pasta temporária do sistema (recusa caminhos que saem delas).
function insideAllowed(p, what) {
  const full = resolve(p);
  const ok = [process.cwd(), tmpdir()].map((b) => resolve(b)).some((b) => full === b || full.startsWith(b + sep));
  if (!ok) {
    console.error(`recusado: ${what} precisa ficar dentro da pasta atual ou de ${tmpdir()}`);
    process.exit(2);
  }
  return full;
}
const guidePath = insideAllowed(args.guide, "--guide");
if (!basename(guidePath).endsWith(".paprika.json")) {
  console.error("recusado: --guide precisa ser um export .paprika.json");
  process.exit(2);
}
const outDir = args.out ? insideAllowed(args.out, "--out") : null;

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const sdkPkg = join(root, "packages/e2e/node_modules/@modelcontextprotocol/sdk/package.json");
if (!existsSync(sdkPkg)) throw new Error("MCP SDK não instalado (pnpm install em packages/e2e)");
const require = createRequire(sdkPkg);
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

const client = new Client({ name: "export-formats", version: "0" });
await client.connect(new StreamableHTTPClientTransport(new URL(args.url)));
const WS = args.workspace;
const textOf = (r) => (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = async (name, a = {}) => {
  const r = await client.callTool({ name, arguments: { workspaceId: WS, ...a } });
  if (r.isError) throw new Error(`${name}: ${textOf(r).slice(0, 800)}`);
  return r;
};

// Partes do claro: mesma posição na árvore do componente escuro (o guia desenha os dois temas com a mesma estrutura).
const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
const lightPart = new Map();
const pair = (d, l) => {
  lightPart.set(d, l);
  const a = guide[d]?.children ?? [];
  const b = guide[l]?.children ?? [];
  a.forEach((x, i) => b[i] && pair(x, b[i]));
};
for (const key of ["io-imagem", "io-codigo", "select", "item", "numero", "checkbox", "botao-icone"]) pair(`p7d-${key}`, `p7l-${key}`);

const THEMES = {
  dark: { suffix: "escuro", bg: "#141827", tile: "#1E2336", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", sel: "#4CC7D8", shadow: "rgba(0,0,0,0.45)", novo: "#FFC233" },
  light: { suffix: "claro", bg: "#FBF4E6", tile: "#FFFFFF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", sel: "#177A87", shadow: "rgba(42,26,20,0.16)", novo: "#926907" },
};

const T = (name, text, o = {}) => ({ type: "text", name, text, fontFamily: "Inter", fontSize: 13, ...o });
const col = (name, o, children) => ({ type: "frame", name, width: o.w ?? "hug", height: o.h ?? "hug", ...rest(o), layout: { mode: "column", gap: o.gap ?? 0, padding: o.pad ?? 0, align: o.align ?? "start", justify: "start", wrap: false }, children });
const row = (name, o, children) => ({ type: "frame", name, width: o.w ?? "hug", height: o.h ?? "hug", ...rest(o), layout: { mode: "row", gap: o.gap ?? 0, padding: o.pad ?? 0, align: o.align ?? "center", justify: "start", wrap: false }, children });
function rest(o) {
  const out = {};
  for (const k of ["fill", "stroke", "radius", "shadow", "clip"]) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

function inst(c, key, name, { props, overrides } = {}) {
  const light = c.suffix === "claro";
  const n = { type: "frame", name, instanceOf: `${light ? "p7l" : "p7d"}-${key}` };
  if (props) n.propValues = props;
  if (overrides) n.overrides = Object.fromEntries(Object.entries(overrides).map(([k, v]) => [light ? lightPart.get(k) ?? k : k, v]));
  return n;
}

const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 600, color: c.muted });
function tabs(c, active) {
  const tab = (text, on) => col(`Abas · ${text}`, { gap: 6 }, [
    T(`Abas · ${text} · rótulo`, text, { fontSize: 13, fontWeight: on ? 700 : 500, color: on ? c.ink : c.muted }),
    { type: "rect", name: `Abas · ${text} · marca`, width: "fill", height: 2, radius: 1, fill: on ? c.sel : "transparent" },
  ]);
  return col("Abas (novo: o guia não tem abas)", { w: "fill", gap: 0 }, [
    row("Abas · lista", { gap: 20 }, [tab("Imagem", active === "image"), tab("Código", active === "code")]),
    { type: "rect", name: "Abas · linha", width: "fill", height: 1, fill: c.line },
  ]);
}
// O Botão de ícone do guia só traz o ícone "mais" e a instância não aceita trocar o traço (override de d): o X do
// diálogo é desenhado no mesmo tamanho e raio (novo).
const closeButton = (c, name) => ({
  type: "frame", name: `${name} (novo: ícone X)`, width: 32, height: 32, radius: 8,
  layout: { mode: "row", gap: 0, padding: 7, align: "center", justify: "center", wrap: false },
  children: [{ type: "path", name: `${name} · X`, width: 18, height: 18, viewBox: [0, 0, 24, 24], d: "M18 6 L6 18 M6 6 L18 18", stroke: { color: c.muted, width: 2 } }],
});
function dialog(c, name, active, body) {
  // Conteúdo com 280 de largura: a largura dos componentes do guia (uma instância não muda a largura da raiz).
  return col(name, { w: 320, gap: 14, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, [
    row(`${name} · topo`, { w: "fill", gap: 8 }, [
      T(`${name} · título`, "Exportar", { fontSize: 16, fontWeight: 700, color: c.ink, width: "fill" }),
      closeButton(c, `${name} · Fechar`),
    ]),
    tabs(c, active),
    ...body,
  ]);
}
const field = (c, name, text, value) => col(name, { w: "fill", gap: 6 }, [label(c, `${name} · rótulo`, text), inst(c, "select", `${name} · campo`, { props: { valor: value } })]);
const note = (c, name, text) => T(name, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted });

// Linhas da prévia de código do guia (variant react: 7 linhas; html: 3 linhas).
const REACT_LINES = ["w6xm5asscb", "41b940iwnk", "jkkx5lv2bp", "r6yyju4cem", "1g8oqo9esa", "s6gser4jx5", "huh1a8lk2p"];
const HTML_LINES = ["r3z6p41r78", "2nz67wpkjd", "wgmvx33ajp"];
const lines = (ids, texts) => Object.fromEntries(ids.map((id, i) => [id, { text: texts[i] ?? "" }]));
// Esconde o campo Formato do componente quando o diálogo mostra Formato + Arquivo como dois Menus dropdown.
const HIDE_FORMAT = { sh1ui2x0n9: { visible: false }, d6vdkpbll4: { visible: false } };

const CODE_FORMATS = ["React", "HTML", "SVG", "Tailwind", "Tailwind HTML", "CSS Modules", "Angular", "Svelte"];

function scenarios(c) {
  return [
    {
      title: "1 · Imagem raster (JPEG, WebP, AVIF)",
      text: "Os seis formatos do servidor no seletor do guia. PNG, JPEG, WebP e AVIF têm escala (e o tamanho em px, que não muda); o nome do arquivo segue a escala.",
      node: dialog(c, "Diálogo · JPEG", "image", [
        field(c, "O quê", "O quê", "Seleção · Home"),
        inst(c, "io-imagem", "Exportar imagem · JPEG", { props: { formato: "jpeg", tipo: "raster", escala: "2x", arquivo: "Home@2x.jpg", medida: "1040 × 680" } }),
      ]),
    },
    {
      title: "2 · PDF (vetorial)",
      text: "PDF e SVG são vetoriais: sem escala e sem tamanho. O PDF sai do servidor; o SVG continua feito no app.",
      node: dialog(c, "Diálogo · PDF", "image", [
        field(c, "O quê", "O quê", "Página · Capa"),
        inst(c, "io-imagem", "Exportar imagem · PDF", { props: { formato: "pdf", tipo: "vetor", arquivo: "Capa.pdf", medida: "" } }),
      ]),
    },
    {
      title: "3 · Código: os oito formatos",
      text: "A lista do Menu dropdown com os oito formatos do export_code. A prévia, copiar e baixar seguem o formato escolhido.",
      node: (() => {
        const d = dialog(c, "Diálogo · formatos de código", "code", [
          inst(c, "io-codigo", "Exportar código · Tailwind", {
            props: { linguagem: "react", formato: "Tailwind", tokens: true, baixar: "Baixar .tsx" },
            overrides: lines(REACT_LINES, ["export function Home() {", "  return (", '    <section className="flex flex-col gap-6">', '      <h1 className="text-5xl">Paprika</h1>', "    </section>", "  );", "}"]),
          }),
        ]);
        const list = col("Lista de formatos (aberta)", { w: 280, gap: 2, pad: 4, fill: c.tile, radius: 8, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 8, blur: 24, color: c.shadow } },
          CODE_FORMATS.map((f) => inst(c, "item", `Formato · ${f}`, { props: { rotulo: f, marcado: f === "Tailwind" } })));
        return { type: "frame", name: "Diálogo e lista", width: 320, height: 540, children: [d, { ...list, x: 20, y: 172 }] };
      })(),
    },
    {
      title: "4 · Código com mais de um arquivo",
      text: "CSS Modules (2 arquivos) e Angular (3) ganham o campo Arquivo, outro Menu dropdown do guia. A prévia, copiar e baixar valem para o arquivo escolhido.",
      node: dialog(c, "Diálogo · Angular", "code", [
        field(c, "Formato", "Formato", "Angular"),
        field(c, "Arquivo", "Arquivo", "home.component.html"),
        inst(c, "io-codigo", "Exportar código · Angular", {
          props: { linguagem: "html", formato: "Angular", tokens: true, baixar: "Baixar .html" },
          overrides: { ...HIDE_FORMAT, ...lines(HTML_LINES, ['<section class="home">', "  <h1>Paprika</h1>", "</section>"]) },
        }),
      ]),
    },
  ];
}

function board(c) {
  return col(`PAP-A-093 · Exportar · ${c.suffix}`, { w: "hug", gap: 28, pad: 48, fill: c.bg }, [
    col("Cabeçalho", { w: 1400, gap: 8 }, [
      T("Cabeçalho · rótulo", `PAP-A-093 · ${c.suffix}`, { fontSize: 12, fontWeight: 700, color: c.sel, letterSpacing: 1 }),
      T("Cabeçalho · título", "Exportar com todos os formatos do servidor", { fontSize: 28, fontWeight: 700, color: c.ink }),
      note(c, "Cabeçalho · texto", "Imagem: PNG, JPEG, WebP, AVIF, PDF e SVG. Código: React, HTML, SVG, Tailwind, Tailwind HTML, CSS Modules, Angular e Svelte. Tudo com componentes do guia (p.07); a peça nova são as abas."),
    ]),
    row("Cenários", { gap: 40, align: "start" }, scenarios(c).map((s, i) => col(`Cenário ${i + 1}`, { w: 320, gap: 12 }, [
      T(`Cenário ${i + 1} · título`, s.title, { fontSize: 14, fontWeight: 700, color: c.ink, width: "fill" }),
      note(c, `Cenário ${i + 1} · texto`, s.text),
      s.node,
    ]))),
  ]);
}

// Recria a página da prancha.
const outline = textOf(await call("get_document_outline", {}));
const old = [...outline.matchAll(/^page#([a-z0-9-]+) "PAP-A-093 · Exportar"/gm)].map((m) => m[1]);
for (const id of old) await call("delete_nodes", { ids: [id] });
const page = (await call("create_page", { name: "PAP-A-093 · Exportar" })).structuredContent;
const pageId = page?.page;
if (!pageId) throw new Error(`create_page sem id: ${JSON.stringify(page)}`);

const roots = [];
let y = 0;
for (const key of ["dark", "light"]) {
  const c = THEMES[key];
  const tree = board(c);
  const r = await call("create_nodes", { parentId: pageId, nodes: [{ ...tree, x: 0, y }], place: "none", label: `PAP-A-093 ${c.suffix}` });
  const first = r.structuredContent?.created?.[0];
  const id = typeof first === "string" ? first : first?.id;
  roots.push({ id, suffix: c.suffix });
  const b = (await call("get_bounds", { ids: [id] })).structuredContent.boxes[id];
  y += b.height + 120;
}

const lint = textOf(await call("lint_design", { rootId: roots[0].id }));
console.log(lint.slice(0, 1500));
if (outDir) {
  await mkdir(outDir, { recursive: true });
  for (const r of roots) {
    const shot = await call("render_screenshot", { rootId: r.id, scale: 1 });
    const img = shot.content.find((x) => x.type === "image");
    const file = join(outDir, `pap-a-093-exportar-${r.suffix}.png`);
    await writeFile(file, Buffer.from(img.data, "base64"));
    console.log(file, textOf(shot).slice(0, 120));
  }
}
console.log(JSON.stringify({ pageId, roots }));
await client.close();
