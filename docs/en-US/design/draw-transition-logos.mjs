#!/usr/bin/env node
// Prancha "Transição · logos 38 px": a tela de transição overview → canvas (padrão da marca atrás do card "paprika"),
// antes e depois, em escuro e claro. Antes: símbolos de 170 unidades num quadro 1280 × 800 esticado para a tela, e a
// linha do meio corta os dois símbolos ao lado do card (o símbolo passava da borda do ladrilho do <pattern>). Depois:
// cada símbolo cabe em 38 × 38 px na tela, com o espaçamento do guia (p.10) e um símbolo no centro, sob o card.
//
// As telas são as do componente (apps/web/src/components/ui/brand-pattern.tsx) renderizado no Chromium a 1280 × 800,
// em docs/en-US/assets/boards/transition-logos/tela-*.png.
//
// Uso (com --png sim, a prancha vai para docs/en-US/assets/boards/transition-logos/):
//   node docs/en-US/design/draw-transition-logos.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardArgs, col, connectBoard, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const args = boardArgs("draw-transition-logos.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("transition-logos", args.url, args.workspace);
const shots = join(dirname(fileURLToPath(import.meta.url)), "../assets/boards/transition-logos");
const PAGE = "Transição · logos 38 px";

const THEMES = {
  dark: { suffix: "escuro", bg: "#141827", tile: "#1E2336", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", red: "#EE4A35", green: "#3FA75B" },
  light: { suffix: "claro", bg: "#FBF4E6", tile: "#FFFFFF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", red: "#D62B1E", green: "#2A7E43" },
};

const png = async (name) => `data:image/png;base64,${(await readFile(join(shots, `tela-${name}.png`))).toString("base64")}`;

async function card(c, key, title, text, accent) {
  return col(`${key} · ${c.suffix}`, { w: 900, gap: 12, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`${key} · título`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: accent }),
    T(`${key} · texto`, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted }),
    { type: "image", name: `${key} · tela`, src: await png(`${key.toLowerCase()}-${c.suffix}`), width: 860, height: 537.5, radius: 8, fit: "cover" },
  ]);
}

async function board(c) {
  return col(`${PAGE} · ${c.suffix}`, { gap: 24, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Tela de transição · logos de no máximo 38 × 38 px, sem cortes", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T("Cabeçalho · texto", "Telas a 1280 × 800. O card \"paprika\" e os tempos (fade-in de 300 ms, troca cor ↔ mono a cada 300 ms) não mudam; só o tamanho e o desenho do padrão.", { width: 1824, fontSize: 13, lineHeight: 1.45, color: c.muted }),
    ]),
    row("Antes e depois", { gap: 24, align: "start" }, [
      await card(c, "Antes", "Antes", "Símbolos de ~190 px numa tela de 1411 px de largura (o quadro de 1280 × 800 escalava para cobrir a tela). Na linha do meio, os dois símbolos ao lado do card saem cortados na borda direita: passavam do ladrilho do padrão.", c.red),
      await card(c, "Depois", "Depois", "Cada símbolo cabe em 38 × 38 px na tela, em qualquer tamanho de janela (o padrão passa a ser medido em px, não mais esticado). O espaçamento segue o guia (57 px entre símbolos, linhas a 54 px, alternadas), um símbolo fica no centro, sob o card, e nenhum é cortado.", c.green),
    ]),
  ]);
}

const outline = textOf(await call("get_document_outline", {}));
for (const m of outline.matchAll(new RegExp(`^page#([a-z0-9-]+) "${PAGE}"`, "gm"))) await call("delete_nodes", { ids: [m[1]] });
const pageId = (await call("create_page", { name: PAGE })).structuredContent?.page;
if (!pageId) throw new Error("create_page não devolveu a página");
const roots = [];
let y = 0;
for (const c of Object.values(THEMES)) {
  const r = await call("create_nodes", { parentId: pageId, nodes: [{ ...(await board(c)), x: 0, y }], place: "none", label: `Transição logos ${c.suffix}` });
  const first = r.structuredContent?.created?.[0];
  const id = typeof first === "string" ? first : first?.id;
  if (!id) throw new Error(`create_nodes sem id: ${textOf(r).slice(0, 300)}`);
  roots.push({ id, suffix: c.suffix });
  y += (await call("get_bounds", { ids: [id] })).structuredContent.boxes[id].height + 120;
}
if (args.png === "sim") await saveBoardShots(call, "transition-logos", roots, (r) => `prancha-${r.suffix}.png`);
console.log(`página ${pageId}: ${roots.map((r) => r.id).join(", ")}`);
await close();
