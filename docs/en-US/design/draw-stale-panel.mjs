#!/usr/bin/env node
// Prancha "PAP-A-108 · painel atrasado": o que o painel de propriedades faz quando um agente grava no nó selecionado
// logo antes do clique da pessoa, em escuro e claro. Os controles são instâncias dos componentes do guia
// "Interface · marca (nov/2026)" (página 07 Componentes): Menu dropdown e Campo numérico. O aviso (toast com ação)
// é a única peça nova: o guia não tem aviso.
//
// O workspace de destino precisa ter a página Componentes do guia (ids p7d-* e p7l-*), por exemplo o export
// importado com `paprika import`.
//
// Uso (com --png sim, os PNGs vão para docs/en-US/assets/boards/PAP-A-108/):
//   node docs/en-US/design/draw-stale-panel.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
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
if (!args.url || !args.workspace) {
  console.error("uso: draw-stale-panel.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const sdkPkg = join(root, "packages/e2e/node_modules/@modelcontextprotocol/sdk/package.json");
if (!existsSync(sdkPkg)) throw new Error("MCP SDK não instalado (pnpm install em packages/e2e)");
const require = createRequire(sdkPkg);
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

const client = new Client({ name: "stale-panel", version: "0" });
await client.connect(new StreamableHTTPClientTransport(new URL(args.url)));
const WS = args.workspace;
const textOf = (r) => (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = async (name, a = {}) => {
  const r = await client.callTool({ name, arguments: { workspaceId: WS, ...a } });
  if (r.isError) throw new Error(`${name}: ${textOf(r).slice(0, 800)}`);
  return r;
};

// Paletas de apps/web/src/styles.css (light-dark): popover, linha, texto, aviso (warn) e superfície do botão secundário.
const THEMES = {
  dark: { suffix: "escuro", key: "p7d", bg: "#141827", tile: "#1E2336", popover: "#1E2336", surface: "#272D45", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", warn: "#FFC233", agent: "#4CC7D8", shadow: "rgba(0,0,0,0.45)" },
  light: { suffix: "claro", key: "p7l", bg: "#FBF4E6", tile: "#FFFFFF", popover: "#FFFFFF", surface: "#F6EEDF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", warn: "#926907", agent: "#177A87", shadow: "rgba(42,26,20,0.16)" },
};

const T = (name, text, o = {}) => ({ type: "text", name, text, fontFamily: "Inter", fontSize: 13, ...o });
const rest = (o) => Object.fromEntries(["fill", "stroke", "radius", "shadow", "clip"].filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const col = (name, o, children) => ({ type: "frame", name, width: o.w ?? "hug", height: o.h ?? "hug", ...rest(o), layout: { mode: "column", gap: o.gap ?? 0, padding: o.pad ?? 0, align: o.align ?? "start", justify: "start", wrap: false }, children });
const row = (name, o, children) => ({ type: "frame", name, width: o.w ?? "hug", height: o.h ?? "hug", ...rest(o), layout: { mode: "row", gap: o.gap ?? 0, padding: o.pad ?? 0, align: o.align ?? "center", justify: "start", wrap: false }, children });
const inst = (c, key, name, props) => ({ type: "frame", name, instanceOf: `${c.key}-${key}`, ...(props ? { propValues: props } : {}) });
const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 600, color: c.muted });
const note = (c, name, text) => T(name, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted });
const field = (c, name, text, node) => col(name, { w: "fill", gap: 6 }, [label(c, `${name} · rótulo`, text), node]);
const agentTag = (c, name, text) =>
  row(name, { gap: 6, pad: [3, 8, 3, 8], radius: 999, fill: c.surface }, [
    { type: "ellipse", name: `${name} · ponto`, width: 8, height: 8, fill: c.agent },
    T(`${name} · texto`, text, { fontSize: 12, fontWeight: 600, color: c.ink }),
  ]);

// Aviso com ação (novo): o StatusToast do app no tom de aviso, com título, descrição, um botão secundário e o X.
function toast(c, name) {
  return row(name, { w: 360, gap: 12, pad: [12, 8, 12, 12], align: "start", fill: c.popover, radius: 10, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, [
    { type: "path", name: `${name} · ícone de aviso`, width: 18, height: 18, viewBox: [0, 0, 24, 24], d: "M12 3 L22 20 L2 20 Z M12 10 L12 14 M12 17 L12 17.5", stroke: { color: c.warn, width: 2 } },
    col(`${name} · texto`, { w: "fill", gap: 2 }, [
      T(`${name} · título`, "Um agente mudou isto agora há pouco", { width: "fill", fontSize: 14, fontWeight: 600, lineHeight: 1.45, color: c.ink }),
      T(`${name} · descrição`, "O painel ainda mostrava o valor antigo, então o mais novo foi mantido.", { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted }),
      row(`${name} · ações`, { gap: 8, pad: [8, 0, 0, 0] }, [
        row(`${name} · Aplicar o meu mesmo assim`, { gap: 0, pad: [6, 10, 6, 10], radius: 6, fill: c.surface, stroke: { color: c.line, width: 1 } }, [
          T(`${name} · Aplicar · rótulo`, "Aplicar o meu mesmo assim", { fontSize: 13, fontWeight: 600, color: c.ink }),
        ]),
      ]),
    ]),
    row(`${name} · Fechar`, { w: 32, h: 32, radius: 8, pad: 7, align: "center" }, [
      { type: "path", name: `${name} · X`, width: 18, height: 18, viewBox: [0, 0, 24, 24], d: "M18 6 L6 18 M6 6 L18 18", stroke: { color: c.muted, width: 2 } },
    ]),
  ]);
}

function scenario(c, i, title, text, body) {
  return col(`Cenário ${i}`, { w: 400, gap: 12, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`Cenário ${i} · título`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
    note(c, `Cenário ${i} · texto`, text),
    ...body,
  ]);
}

function board(c) {
  return col(`PAP-A-108 · painel atrasado · ${c.suffix}`, { gap: 24, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "PAP-A-108 · o painel nunca grava por cima de uma mudança mais nova", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T("Cabeçalho · texto", "O painel mostra o documento no máximo a cada 100 ms. Antes do clique, da tecla ou do foco ele mostra o mais recente; ao gravar, manda só o que a pessoa mudou.", { width: 820, fontSize: 13, lineHeight: 1.45, color: c.muted }),
    ]),
    row("Cenários", { gap: 24, align: "start" }, [
      scenario(c, 1, "Campos diferentes: os dois ficam, sem aviso", "O agente mudou a espessura da borda para 4 e você escolheu tracejado no painel que ainda mostrava 1. O painel manda só o estilo.", [
        agentTag(c, "Cenário 1 · agente", "claude mudou Espessura da borda agora"),
        row("Cenário 1 · borda", { w: "fill", gap: 12, align: "end" }, [
          field(c, "Cenário 1 · espessura", "Espessura da borda", inst(c, "numero", "Cenário 1 · espessura · campo", { prefixo: "W", valor: "4", unidade: "px" })),
        ]),
        field(c, "Cenário 1 · estilo", "Estilo da borda", inst(c, "select", "Cenário 1 · estilo · campo", { valor: "tracejado" })),
        note(c, "Cenário 1 · resultado", "Documento: espessura 4 (do agente) e estilo tracejado (seu)."),
      ]),
      scenario(c, 2, "Mesmo campo: fica o mais novo e o aviso oferece o seu", "O agente trocou a forma para losango enquanto você escolhia triângulo. O losango fica; o aviso aparece no canto, como os outros avisos do app.", [
        agentTag(c, "Cenário 2 · agente", "claude mudou Tipo de forma agora"),
        field(c, "Cenário 2 · tipo", "Tipo de forma", inst(c, "select", "Cenário 2 · tipo · campo", { valor: "losango (decisão)" })),
        toast(c, "Aviso com ação (novo: o guia não tem aviso)"),
        note(c, "Cenário 2 · resultado", "Aplicar o meu mesmo assim grava triângulo. Fechar ou esperar 8 s mantém o losango."),
      ]),
    ]),
  ]);
}

const outline = textOf(await call("get_document_outline", {}));
for (const m of outline.matchAll(/^page#([a-z0-9-]+) "PAP-A-108 · Painel atrasado"/gm)) await call("delete_nodes", { ids: [m[1]] });
const pageId = (await call("create_page", { name: "PAP-A-108 · Painel atrasado" })).structuredContent?.page;
if (!pageId) throw new Error("create_page sem id");

const roots = [];
let y = 0;
for (const key of ["dark", "light"]) {
  const c = THEMES[key];
  const r = await call("create_nodes", { parentId: pageId, nodes: [{ ...board(c), x: 0, y }], place: "none", label: `PAP-A-108 ${c.suffix}` });
  const first = r.structuredContent?.created?.[0];
  const id = typeof first === "string" ? first : first?.id;
  roots.push({ id, suffix: c.suffix });
  y += (await call("get_bounds", { ids: [id] })).structuredContent.boxes[id].height + 120;
}

console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
const outDir = args.png === "sim" ? resolve(here, "../assets/boards/PAP-A-108") : null;
if (outDir) {
  await mkdir(outDir, { recursive: true });
  for (const r of roots) {
    const shot = await call("render_screenshot", { rootId: r.id, scale: 1 });
    const img = shot.content.find((x) => x.type === "image");
    const file = join(outDir, `pap-a-108-painel-atrasado-${r.suffix}.png`);
    await writeFile(file, Buffer.from(img.data, "base64"));
    console.log(file);
  }
}
console.log(JSON.stringify({ pageId, roots }));
await client.close();
