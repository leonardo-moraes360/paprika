#!/usr/bin/env node
// Prancha "PAP-A-071 · página carregando": o estado da página que ainda não veio do servidor (ADR 0008),
// na lista de páginas e no canvas, nos temas escuro e claro.
//
// Uso (--url e --workspace são obrigatórios):
//   node docs/en-US/design/draw-page-loading.mjs --url http://127.0.0.1:4777/mcp \
//     --workspace "PAP-A-071 · página carregando" [--out <pasta dos PNGs>]
//
// Escreve só no workspace nomeado (criado se não existir); nunca troca o workspace ativo.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (!argv[i].startsWith("--") || argv[i + 1] === undefined) {
    console.error(`argumento inválido: ${argv[i]}`);
    process.exit(2);
  }
  args[argv[i].slice(2)] = argv[i + 1];
}
if (!args.url || !args.workspace) {
  console.error('uso: draw-page-loading.mjs --url <http://host:porta/mcp> --workspace "<nome>" [--out <pasta>]');
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const sdkPkg = join(root, "packages/e2e/node_modules/@modelcontextprotocol/sdk/package.json");
if (!existsSync(sdkPkg)) throw new Error("MCP SDK não instalado (packages/e2e)");
const require = createRequire(sdkPkg);
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

const client = new Client({ name: "page-loading", version: "0" });
await client.connect(new StreamableHTTPClientTransport(new URL(args.url)));
const textOf = (r) => (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = async (name, a = {}, { soft = false } = {}) => {
  const r = await client.callTool({ name, arguments: a });
  if (r.isError && !soft) throw new Error(`${name}: ${textOf(r).slice(0, 600)}`);
  return r;
};

// Paletas de apps/web/src/styles.css (light-dark).
const THEMES = {
  escuro: { bg: "#141827", panel: "#1E2336", surface: "#272D45", line: "#2C3350", fg: "#EEF0F7", muted: "#9AA3BF", select: "#4CC7D8", red: "#EE4A35", canvas: "#0F1220", frame: "#1E2336" },
  claro: { bg: "#FBF4E6", panel: "#FFFFFF", surface: "#F6EEDF", line: "#EADFC9", fg: "#2A1A14", muted: "#6B5A50", select: "#1C91A1", red: "#E23B2E", canvas: "#F1E8D5", frame: "#FFFFFF" },
};
const FONT = "Inter";
const PAGES = ["Capa", "1 · Tokens", "2 · Editor", "3 · Overview e estados", "4 · Colaboração"];
const LOADING = 2;

function build(key) {
  const T = THEMES[key];
  let n = 0;
  const id = (s) => `pl-${key}-${s}-${++n}`;
  const text = (x, y, w, s, color, size, o = {}) => ({
    type: "text", id: o.id ?? id("t"), name: o.name, x, y, width: o.hug ? "hug" : w, text: s, color, fontSize: size, fontFamily: FONT,
    fontWeight: o.weight ?? 400, lineHeight: o.lh ?? 1.4, textAlign: o.align ?? "left",
  });
  const box = (x, y, w, h, fill, o = {}) => ({
    type: "frame", id: o.id ?? id("f"), name: o.name, x, y, width: w, height: h, fill, radius: o.radius ?? 0,
    ...(o.stroke ? { stroke: o.stroke } : {}), ...(o.shadow ? { shadow: o.shadow } : {}), clip: o.clip ?? false, children: o.children ?? [],
  });
  const rect = (x, y, w, h, fill, o = {}) => ({ type: "rect", id: id("r"), name: o.name, x, y, width: w, height: h, fill, ...(o.radius ? { radius: o.radius } : {}) });
  // Spinner do app (components/ui/spinner.tsx): anel na cor de seleção com um quarto aberto.
  const spinner = (x, y, size, name = "spinner") => ({
    type: "path", id: id("sp"), name, x, y, width: size, height: size, fill: "transparent",
    d: `M ${size / 2} 1 A ${size / 2 - 1} ${size / 2 - 1} 0 1 1 1 ${size / 2}`,
    stroke: { color: T.select, width: size > 15 ? 2.5 : 2 },
  });
  const fileIcon = (x, y, color) => ({
    type: "path", id: id("ic"), name: "ícone de página", x, y, width: 14, height: 14, fill: "transparent",
    d: "M 3 1 L 9 1 L 12 4 L 12 13 L 3 13 Z M 9 1 L 9 4 L 12 4", stroke: { color, width: 1.5 },
  });
  // Linha da lista de páginas (components/ui/page-item.tsx): 28 px, ativo com fundo surface, barra vermelha e nome em semibold.
  const pageRow = (x, y, w, name, state) => {
    const active = state !== "idle";
    const kids = [fileIcon(12, 7, active ? T.fg : T.muted), text(32, 5, w - 64, name, T.fg, 13, { weight: active ? 600 : 400, lh: 1.4 })];
    if (active) kids.push(rect(0, 6, 3, 16, T.red, { radius: 1, name: "marca da página ativa" }));
    if (state === "loading") kids.push(spinner(w - 22, 7, 14, "spinner da página (role=status, “Carregando página”)"));
    return box(x, y, w, 28, active ? T.surface : "transparent", { radius: 6, name: `linha · ${name}${state === "loading" ? " · carregando" : ""}`, children: kids });
  };

  const W = 1280;
  const H = 760;
  const side = 264;
  const kids = [];
  // Cabeçalho
  kids.push(box(0, 0, W, 48, T.bg, {
    name: "cabeçalho",
    children: [rect(0, 47, W, 1, T.line), text(20, 13, 400, "App · nova interface (nov/2026)", T.fg, 14, { weight: 600 }), text(W - 220, 15, 200, "2 · Editor", T.muted, 13, { align: "right" })],
  }));
  // Barra lateral: Páginas + Camadas
  const sideKids = [rect(side - 1, 0, 1, H - 48, T.line), text(16, 14, 200, "Páginas", T.fg, 13, { weight: 700 })];
  PAGES.forEach((p, i) => sideKids.push(pageRow(8, 40 + i * 30, side - 24, p, i === LOADING ? "loading" : "idle")));
  const layersY = 40 + PAGES.length * 30 + 16;
  sideKids.push(rect(0, layersY - 8, side - 1, 1, T.line));
  sideKids.push(text(16, layersY + 6, 200, "Camadas", T.fg, 13, { weight: 700 }));
  sideKids.push(text(16, layersY + 36, side - 40, "As camadas aparecem quando a página chegar.", T.muted, 13, { lh: 1.45, name: "camadas · vazio enquanto carrega" }));
  kids.push(box(0, 48, side, H - 48, T.bg, { name: "barra lateral", children: sideKids }));
  // Canvas: só o fundo e o aviso; nada da página antiga fica desenhado.
  const cw = W - side - 280;
  const canvasKids = [];
  const bandW = 520;
  canvasKids.push(box((cw - bandW) / 2, 24, bandW, 44, T.bg, {
    radius: 8, stroke: { color: T.line, width: 1 }, name: "aviso · página carregando (NoticeCard band neutral, role=status)",
    children: [spinner(14, 13, 18, "spinner"), text(44, 12, 250, "Carregando “2 · Editor”…", T.fg, 13, { weight: 700 }), text(276, 13, 230, "Só esta página vem do servidor.", T.muted, 13, { align: "right" })],
  }));
  // Barra de ferramentas e zoom, como no app, desabilitadas visualmente não: continuam lá.
  canvasKids.push(box((cw - 380) / 2, H - 48 - 64, 380, 44, T.panel, { radius: 10, stroke: { color: T.line, width: 1 }, name: "barra de ferramentas", children: [text(0, 12, 380, "Ferramentas (inalteradas)", T.muted, 13, { align: "center" })] }));
  canvasKids.push(box(cw - 172, H - 48 - 52, 160, 36, T.panel, { radius: 8, stroke: { color: T.line, width: 1 }, name: "zoom", children: [text(0, 9, 160, "100%", T.muted, 13, { align: "center" })] }));
  kids.push(box(side, 48, cw, H - 48, T.canvas, { name: "canvas", clip: true, children: canvasKids }));
  // Painel de propriedades vazio
  kids.push(box(W - 280, 48, 280, H - 48, T.bg, { name: "propriedades", children: [rect(0, 0, 1, H - 48, T.line), text(16, 14, 240, "Propriedades", T.fg, 13, { weight: 700 }), text(16, 44, 240, "Nada selecionado.", T.muted, 13)] }));

  const editor = box(0, 0, W, H, T.bg, { id: `pl-${key}-editor`, name: `Editor · página carregando (${key})`, clip: true, children: kids });

  // Estados da linha
  const states = box(0, H + 48, 420, 260, T.panel, {
    id: `pl-${key}-linha`, name: `Linha da página · estados (${key})`, radius: 12, stroke: { color: T.line, width: 1 },
    children: [
      text(20, 16, 380, "Linha da lista de páginas", T.fg, 15, { weight: 700 }),
      text(20, 52, 380, "Outra página, ainda não carregada: igual a hoje (sem indicador).", T.muted, 12, { lh: 1.4 }),
      pageRow(20, 74, 380, "3 · Overview e estados", "idle"),
      text(20, 116, 380, "Aberta e chegando do servidor: spinner no lugar dos agentes.", T.muted, 12, { lh: 1.4 }),
      pageRow(20, 138, 380, "2 · Editor", "loading"),
      text(20, 180, 380, "Chegou: o spinner some e o canvas desenha a página.", T.muted, 12, { lh: 1.4 }),
      pageRow(20, 202, 380, "2 · Editor", "active"),
    ],
  });
  return [editor, states];
}

const ws = JSON.parse(textOf(await call("list_workspaces", {})));
let wsId = (ws.workspaces ?? ws).find((w) => w.name === args.workspace)?.id;
if (!wsId) wsId = JSON.parse(textOf(await call("create_workspace", { name: args.workspace }))).workspace.id;
const roots = ["escuro", "claro"].flatMap((k) => [`pl-${k}-editor`, `pl-${k}-linha`]);
await call("delete_nodes", { workspaceId: wsId, ids: roots }, { soft: true });
for (const [i, key] of ["escuro", "claro"].entries()) {
  const pageId = JSON.parse(textOf(await call("create_page", { workspaceId: wsId, name: `Página carregando · ${key}`, ensure: true }))).page;
  const nodes = build(key).map((nd) => ({ ...nd, x: nd.x + i * 0 }));
  await call("create_nodes", { workspaceId: wsId, parentId: pageId, place: "none", label: `PAP-A-071 · ${key}`, nodes });
}
const lint = await call("lint_design", { workspaceId: wsId, rootIds: roots, minSeverity: "warning", maxIds: 6 }, { soft: true });
console.log(textOf(lint).slice(0, 2000));
if (args.out) {
  await mkdir(args.out, { recursive: true });
  for (const r of roots) {
    const shot = await call("render_screenshot", { workspaceId: wsId, rootId: r, scale: 2 });
    const img = (shot.content ?? []).find((c) => c.type === "image");
    if (!img) throw new Error(`sem imagem para ${r}: ${textOf(shot).slice(0, 300)}`);
    const file = join(args.out, `${r.replace(/^pl-/, "")}.png`);
    await writeFile(file, Buffer.from(img.data, "base64"));
    console.log("gravado", file);
  }
}
console.log("workspace", wsId);
await client.close();
