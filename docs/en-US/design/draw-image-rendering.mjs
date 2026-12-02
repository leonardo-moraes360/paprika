#!/usr/bin/env node
// Prancha "PAP-A-109 · Imagem nítida": o campo Ampliação (Suave / Pixelado) na seção Imagem do inspector, em escuro e
// claro, com instâncias do Menu dropdown e do Item de lista do guia "Interface · marca (nov/2026)" (página 07
// Componentes). URL e Texto alternativo aparecem como estão hoje; a prévia mostra o mesmo sprite 8×8 em 128 px.
//
// O workspace de destino precisa ter a página Componentes do guia (ids p7d-* e p7l-*).
//
// Uso (com --png sim, os PNGs vão para docs/en-US/assets/boards/PAP-A-109/):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> \
//     node docs/en-US/design/draw-image-rendering.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { readFileSync } from "node:fs";
import { boardArgs, col, connectBoard, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const guidePath = process.env.PAPRIKA_GUIDE_EXPORT;
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-image-rendering.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
if (!guidePath) {
  console.error("PAPRIKA_GUIDE_EXPORT é obrigatório (export do guia .paprika.json)");
  process.exit(2);
}
const { call, close } = await connectBoard("image-rendering", args.url, args.workspace);

const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
for (const id of ["p7d-select", "p7l-select", "p7d-item", "p7l-item"]) {
  if (!guide[id]) throw new Error(`o export do guia não tem ${id}`);
}

const THEMES = {
  dark: { suffix: "escuro", bg: "#141827", tile: "#1E2336", field: "#262C42", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", sel: "#4CC7D8", shadow: "rgba(0,0,0,0.45)", check: "#2C3350" },
  light: { suffix: "claro", bg: "#FBF4E6", tile: "#FFFFFF", field: "#F6EEDF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", sel: "#177A87", shadow: "rgba(42,26,20,0.16)", check: "#EADFC9" },
};

// Sprite 8×8 (original) e a mesma arte ampliada 16× por vizinho mais próximo: o servidor local ainda não conhece
// rendering, então a prévia "Pixelado" usa a arte já ampliada.
const SPRITE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAARElEQVR42mNggAItKZH/yJgBGYAErmnLgTEIgGi4IpgkTAIZgxUh68ZqCrrdWN0CYvw/ZPwfDoBsFIeCFaABrD7B5k0ATeBoH9HWfRYAAAAASUVORK5CYII=";
const SPRITE_X16 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAABj0lEQVR42u3dsQ2AIBBAUYawsnAALd2/cQjX0QEsz+SAe5f8WgOvJNBa8uzr8lSuVR8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACm3MD72FKLTvT7wwMCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACgSwDZG5i9AaMXBgQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHR7ocKAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP4HoMEfrLAIAFgIAASAABAAAkAACAABIAAEgAAQAAJAUwLIfm/guc5Y2RP8//IvhgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAngOIDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD0CyAZU/oIGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPjOC80FJBlvJ3R+AAAAAElFTkSuQmCC";

const inst = (c, key, name, props) => ({ type: "frame", name, instanceOf: `${c.suffix === "claro" ? "p7l" : "p7d"}-${key}`, propValues: props });
const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 600, color: c.muted });
const note = (c, name, text) => T(name, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted });
const textField = (c, name, text, value) => col(name, { w: "fill", gap: 6 }, [
  label(c, `${name} · rótulo`, text),
  row(`${name} · caixa`, { w: "fill", h: 32, pad: [0, 10], fill: c.field, radius: 6, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · valor`, value, { fontSize: 13, color: c.ink, width: "fill" }),
  ]),
]);
const choice = (c, name, text, value) => col(name, { w: "fill", gap: 6 }, [label(c, `${name} · rótulo`, text), inst(c, "select", `${name} · campo`, { valor: value })]);

function section(c, name, scaling) {
  return col(name, { w: 314, gap: 12, pad: 16, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · título`, "Imagem", { fontSize: 13, fontWeight: 700, color: c.ink }),
    textField(c, `${name} · URL`, "URL da imagem", "(imagem embutida)"),
    textField(c, `${name} · Alt`, "Texto alternativo", "Cogumelo"),
    choice(c, `${name} · Decorativa`, "Decorativa", "Não"),
    choice(c, `${name} · Ampliação (novo)`, "Ampliação", scaling),
  ]);
}

function preview(c, name, title, src) {
  return col(name, { gap: 8, align: "center" }, [
    {
      type: "frame", name: `${name} · fundo`, width: 144, height: 144, fill: c.check, radius: 8,
      layout: { mode: "row", gap: 0, padding: 8, align: "center", justify: "center", wrap: false },
      children: [{ type: "image", name: `${name} · sprite`, width: 128, height: 128, src, fit: "fill", alt: "Sprite 8×8 ampliado" }],
    },
    T(`${name} · legenda`, title, { fontSize: 12, fontWeight: 600, color: c.ink }),
  ]);
}

function scenarios(c) {
  return [
    {
      title: "1 · Campo Ampliação",
      text: "Último campo da seção Imagem, com o mesmo Menu dropdown de Decorativa. Suave é o padrão (o campo fica fora do nó); Pixelado grava rendering: \"pixelated\".",
      node: section(c, "Seção Imagem · Pixelado", "Pixelado"),
    },
    {
      title: "2 · Opções",
      text: "Duas opções, do padrão para o caso especial. Trocar é um passo de desfazer, como os outros campos.",
      node: (() => {
        const list = col("Lista (aberta)", { w: 282, gap: 2, pad: 4, fill: c.tile, radius: 8, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 8, blur: 24, color: c.shadow } }, [
          inst(c, "item", "Opção · Suave", { rotulo: "Suave", marcado: true }),
          inst(c, "item", "Opção · Pixelado", { rotulo: "Pixelado", marcado: false }),
        ]);
        return { type: "frame", name: "Seção e lista", width: 314, height: 420, children: [section(c, "Seção Imagem · Suave", "Suave"), { ...list, x: 16, y: 330 }] };
      })(),
    },
    {
      title: "3 · O que muda no canvas",
      text: "O mesmo sprite 8×8 em 128 px. Vale no canvas, no screenshot, nos exports e no zoom.",
      node: row("Prévias", { gap: 16, align: "start" }, [
        preview(c, "Prévia · Suave", "Suave", SPRITE),
        preview(c, "Prévia · Pixelado", "Pixelado", SPRITE_X16),
      ]),
    },
  ];
}

function board(c) {
  return col(`PAP-A-109 · Imagem nítida · ${c.suffix}`, { w: "hug", gap: 28, pad: 48, fill: c.bg }, [
    col("Cabeçalho", { w: 1000, gap: 8 }, [
      T("Cabeçalho · rótulo", `PAP-A-109 · ${c.suffix}`, { fontSize: 12, fontWeight: 700, color: c.sel, letterSpacing: 1 }),
      T("Cabeçalho · título", "Ampliação suave ou pixelada", { fontSize: 28, fontWeight: 700, color: c.ink }),
      note(c, "Cabeçalho · texto", "Um campo novo na seção Imagem do inspector, com o Menu dropdown e o Item de lista do guia (p.07). Nenhuma peça nova."),
    ]),
    row("Cenários", { gap: 40, align: "start" }, scenarios(c).map((s, i) => col(`Cenário ${i + 1}`, { w: 320, gap: 12 }, [
      T(`Cenário ${i + 1} · título`, s.title, { fontSize: 14, fontWeight: 700, color: c.ink, width: "fill" }),
      note(c, `Cenário ${i + 1} · texto`, s.text),
      s.node,
    ]))),
  ]);
}

const outline = textOf(await call("get_document_outline", {}));
const old = [...outline.matchAll(/^page#([a-z0-9-]+) "PAP-A-109 · Imagem nítida"/gm)].map((m) => m[1]);
for (const id of old) await call("delete_nodes", { ids: [id] });
const page = (await call("create_page", { name: "PAP-A-109 · Imagem nítida" })).structuredContent;
const pageId = page?.page;
if (!pageId) throw new Error(`create_page sem id: ${JSON.stringify(page)}`);

const roots = [];
let y = 0;
for (const key of ["dark", "light"]) {
  const c = THEMES[key];
  const r = await call("create_nodes", { parentId: pageId, nodes: [{ ...board(c), x: 0, y }], place: "none", label: `PAP-A-109 ${c.suffix}` });
  const first = r.structuredContent?.created?.[0];
  const id = typeof first === "string" ? first : first?.id;
  roots.push({ id, suffix: c.suffix });
  const b = (await call("get_bounds", { ids: [id] })).structuredContent.boxes[id];
  y += b.height + 120;
}

console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, "PAP-A-109", roots, (r) => `pap-a-109-imagem-nitida-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
