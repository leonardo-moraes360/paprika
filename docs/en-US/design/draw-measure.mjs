#!/usr/bin/env node
// Prancha "PAP-A-037 · medir com Alt": com um nó selecionado, segurar Alt mostra as distâncias até o nó sob o cursor
// (pai, ancestral, irmão alinhado, irmão em diagonal e sobreposição), em escuro e claro. O caso é o dos prints do
// usuário: o texto PÁGINAS selecionado dentro do Cabeçalho de seção.
//
// Peças: o contorno da seleção, o selo de tamanho e o contorno de hover são os do canvas (select-brand). As linhas e
// os selos de medida são a única peça nova, no vermelho da marca (--color-red), porque o guia não tem medida. A
// legenda de atalhos usa o componente "Atalho" do guia quando a página Componentes (ids p7d-*/p7l-*) existe no
// workspace; sem ela, desenha o atalho com as mesmas medidas e avisa no console.
//
// Uso (com --png sim, os PNGs vão para docs/en-US/assets/boards/PAP-A-037/):
//   node docs/en-US/design/draw-measure.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const args = boardArgs("draw-measure.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("measure", args.url, args.workspace);

// Paletas de apps/web/src/styles.css (light-dark).
const THEMES = {
  dark: { suffix: "escuro", key: "p7d", bg: "#141827", tile: "#1E2336", card: "#232A40", header: "#1A1F31", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", select: "#4CC7D8", onSelect: "#141827", red: "#EE4A35", pill: "#D62B1E", onRed: "#FFFFFF", surface: "#272D45" },
  light: { suffix: "claro", key: "p7l", bg: "#FBF4E6", tile: "#FFFFFF", card: "#F6EEDF", header: "#FFFFFF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", select: "#1FA3B5", onSelect: "#2A1A14", red: "#E23B2E", pill: "#D62B1E", onRed: "#FFFFFF", surface: "#F6EEDF" },
};

const outline = textOf(await call("get_document_outline", {}));
const hasGuide = (key) => new RegExp(`#${key}\\b`).test(outline);

// Primitivos posicionados (o mock do canvas não usa auto-layout: cada peça tem x/y).
const box = (name, x, y, w, h, o = {}) => ({ type: "frame", name, x, y, width: w, height: h, layout: { mode: "none" }, ...o });
const txt = (name, text, x, y, o = {}) => ({ type: "text", name, text, x, y, fontFamily: "Inter", fontSize: 13, ...o });
const hLine = (c, name, x, y, w) => box(name, x, y - 0.5, Math.max(w, 1), 1, { fill: c.red });
const vLine = (c, name, x, y, h) => box(name, x - 0.5, y, 1, Math.max(h, 1), { fill: c.red });
function dashes(c, name, x1, y1, x2, y2) {
  const out = [];
  const horizontal = y1 === y2;
  const len = horizontal ? Math.abs(x2 - x1) : Math.abs(y2 - y1);
  const s = horizontal ? Math.min(x1, x2) : Math.min(y1, y2);
  for (let p = 0, i = 0; p < len; p += 6, i++) {
    const d = Math.min(3, len - p);
    out.push(horizontal ? box(`${name} ${i}`, s + p, y1 - 0.5, d, 1, { fill: c.red, opacity: 0.7 }) : box(`${name} ${i}`, x1 - 0.5, s + p, 1, d, { fill: c.red, opacity: 0.7 }));
  }
  return out;
}
// Selo da medida: pílula vermelha, 11 px semibold, centrado no ponto (cx, cy) do mock.
function pill(c, name, value, cx, cy) {
  const w = 12 + value.length * 7.2;
  return box(name, cx - w / 2, cy - 10, w, 20, {
    fill: c.pill, radius: 999,
    children: [txt(`${name} · valor`, value, 0, 2, { width: w, textAlign: "center", fontSize: 12, fontWeight: 600, color: c.onRed })],
  });
}
const sizeBadge = (c, name, value, cx, y) => {
  const w = 16 + value.length * 7;
  return box(name, cx - w / 2, y, w, 20, { fill: c.select, radius: 999, children: [txt(`${name} · valor`, value, 0, 2, { width: w, textAlign: "center", fontSize: 12, fontWeight: 600, color: c.onSelect })] });
};
const ring = (c, name, x, y, w, h, width = 1.5, color = c.select) => box(name, x, y, w, h, { stroke: { color, width, position: "outside" } });
const handle = (c, name, x, y) => box(name, x - 3, y - 3, 6, 6, { fill: "#FFFFFF", stroke: { color: c.select, width: 1 } });

// A cena dos prints, em unidades do mock (escala 2× do documento): card do guia > cabeçalho > [chevron, PÁGINAS, +].
const Z = 2;
const CARD = { x: 0, y: 0, w: 420, h: 116 };
const HEAD = { x: 20, y: 24, w: 380, h: 44 };
const SEL = { x: HEAD.x + 34, y: HEAD.y + 14, w: 59, h: 17 };
const PLUS = { x: HEAD.x + 346, y: HEAD.y + 12, w: 20, h: 20 };
const CHEV = { x: HEAD.x + 12, y: HEAD.y + 16, w: 12, h: 12 };
const NOTE = { x: 210, y: 84, w: 120, h: 20 };
const S = (r) => ({ x: r.x * Z, y: r.y * Z, w: r.w * Z, h: r.h * Z });

function scene(c, name, hoverRect, overlay, extra = []) {
  const card = S(CARD), head = S(HEAD), sel = S(SEL), plus = S(PLUS), chev = S(CHEV), note = S(NOTE);
  const kids = [
    box(`${name} · card`, card.x, card.y, card.w, card.h, { fill: c.card, radius: 24 }),
    box(`${name} · cabeçalho`, head.x, head.y, head.w, head.h, { fill: c.header, radius: 12 }),
    { type: "path", name: `${name} · chevron`, x: chev.x, y: chev.y, width: chev.w, height: chev.h, viewBox: [0, 0, 24, 24], d: "M6 9 L12 15 L18 9", stroke: { color: c.muted, width: 2.5 } },
    txt(`${name} · PÁGINAS`, "PÁGINAS", sel.x + 1, sel.y + 2, { width: sel.w + 20, fontSize: 22, fontWeight: 700, letterSpacing: 0.5, color: c.muted }),
    { type: "path", name: `${name} · mais`, x: plus.x, y: plus.y, width: plus.w, height: plus.h, viewBox: [0, 0, 24, 24], d: "M12 5 L12 19 M5 12 L19 12", stroke: { color: c.muted, width: 2 } },
    ...extra,
  ];
  if (hoverRect) kids.push(ring(c, `${name} · hover`, hoverRect.x, hoverRect.y, hoverRect.w, hoverRect.h, 1, c.select));
  kids.push(ring(c, `${name} · seleção`, sel.x, sel.y, sel.w, sel.h));
  for (const [i, [hx, hy]] of [[sel.x, sel.y], [sel.x + sel.w, sel.y], [sel.x, sel.y + sel.h], [sel.x + sel.w, sel.y + sel.h]].entries()) kids.push(handle(c, `${name} · alça ${i}`, hx, hy));
  kids.push(...overlay);
  return box(name, 0, 0, card.w, card.h + 10, { clip: false, children: kids });
}

// Medidas em unidades do documento (o que o selo mostra) desenhadas na escala do mock.
function insets(c, name, outer) {
  const sel = S(SEL), o = S(outer);
  const cy = sel.y + sel.h / 2, cx = sel.x + sel.w / 2;
  const v = (n) => String(Math.round(n * 100) / 100);
  return [
    hLine(c, `${name} · esquerda`, o.x, cy, sel.x - o.x), pill(c, `${name} · esquerda · selo`, v((sel.x - o.x) / Z), (o.x + sel.x) / 2, cy),
    hLine(c, `${name} · direita`, sel.x + sel.w, cy, o.x + o.w - sel.x - sel.w), pill(c, `${name} · direita · selo`, v((o.x + o.w - sel.x - sel.w) / Z), (sel.x + sel.w + o.x + o.w) / 2, cy),
    vLine(c, `${name} · topo`, cx, o.y, sel.y - o.y), pill(c, `${name} · topo · selo`, v((sel.y - o.y) / Z), cx, (o.y + sel.y) / 2),
    vLine(c, `${name} · base`, cx, sel.y + sel.h, o.y + o.h - sel.y - sel.h), pill(c, `${name} · base · selo`, v((o.y + o.h - sel.y - sel.h) / Z), cx, (sel.y + sel.h + o.y + o.h) / 2),
  ];
}

function scenarios(c) {
  const head = S(HEAD), card = S(CARD), sel = S(SEL), plus = S(PLUS), note = S(NOTE);
  const list = [];
  list.push(["1 · Alt sobre o pai: inset", "O pai direto (Cabeçalho) fica com o contorno de hover e as quatro linhas vão de cada borda da seleção até a borda do pai. Também vale com o cursor sobre a própria seleção ou no vazio do pai.",
    scene(c, "Cena 1", head, insets(c, "Cena 1 · medida", HEAD))]);
  list.push(["2 · Alt sobre um ancestral: inset até ele", "Passar o cursor no frame de fora (o card) mede até ele, atravessando o pai. É o print com o hover no frame externo.",
    scene(c, "Cena 2", card, insets(c, "Cena 2 · medida", CARD))]);
  const gap = plus.x - (sel.x + sel.w);
  const midY = (Math.max(sel.y, plus.y) + Math.min(sel.y + sel.h, plus.y + plus.h)) / 2;
  list.push(["3 · Alt sobre um irmão alinhado: distância", "Quando os dois se sobrepõem num eixo, uma linha só no vão entre eles, na faixa comum. Aqui, PÁGINAS até o +.",
    scene(c, "Cena 3", plus, [hLine(c, "Cena 3 · vão", sel.x + sel.w, midY, gap), pill(c, "Cena 3 · vão · selo", String(gap / Z), sel.x + sel.w + gap / 2, midY)])]);
  const noteNode = txt("Cena 4 · nota", "Arraste para reordenar", note.x, note.y, { width: note.w, fontSize: 22, color: c.muted });
  const hx = note.x - (sel.x + sel.w), vy = note.y - (sel.y + sel.h);
  list.push(["4 · Alt sobre algo em diagonal: dois vãos e guias", "Sem faixa comum, uma linha por eixo a partir da borda mais próxima da seleção, e guias tracejadas mostram onde a linha encosta no outro.",
    scene(c, "Cena 4", { x: note.x, y: note.y, w: note.w, h: note.h }, [
      hLine(c, "Cena 4 · horizontal", sel.x + sel.w, sel.y + sel.h / 2, hx), pill(c, "Cena 4 · horizontal · selo", String(hx / Z), sel.x + sel.w + hx / 2, sel.y + sel.h / 2),
      ...dashes(c, "Cena 4 · guia h", note.x, sel.y + sel.h / 2, note.x, note.y),
      vLine(c, "Cena 4 · vertical", sel.x + sel.w / 2, sel.y + sel.h, vy), pill(c, "Cena 4 · vertical · selo", String(vy / Z), sel.x + sel.w / 2, sel.y + sel.h + vy / 2),
      ...dashes(c, "Cena 4 · guia v", sel.x + sel.w / 2, note.y, note.x, note.y),
    ], [noteNode])]);
  const ov = { x: sel.x + 40, y: sel.y - 16, w: sel.w + 40, h: sel.h + 32 };
  const lo = sel.y + sel.h + 8, hi = sel.y - 8;
  list.push(["5 · Alt sobre algo sobreposto: bordas correspondentes", "Quando um cobre parte do outro, as linhas ligam as bordas do mesmo lado (esquerda com esquerda, topo com topo) e ficam fora da área comum quando cabem.",
    scene(c, "Cena 5", ov, [
      hLine(c, "Cena 5 · esquerda", sel.x, lo, ov.x - sel.x), pill(c, "Cena 5 · esquerda · selo", String((ov.x - sel.x) / Z), sel.x + (ov.x - sel.x) / 2, lo + 18),
      hLine(c, "Cena 5 · direita", sel.x + sel.w, hi, ov.x + ov.w - sel.x - sel.w), pill(c, "Cena 5 · direita · selo", String((ov.x + ov.w - sel.x - sel.w) / Z), (sel.x + sel.w + ov.x + ov.w) / 2, hi - 18),
      vLine(c, "Cena 5 · topo", ov.x + ov.w - 20, ov.y, sel.y - ov.y), pill(c, "Cena 5 · topo · selo", String((sel.y - ov.y) / Z), ov.x + ov.w + 16, ov.y + 6),
      vLine(c, "Cena 5 · base", ov.x + ov.w - 20, sel.y + sel.h, ov.y + ov.h - sel.y - sel.h), pill(c, "Cena 5 · base · selo", String((ov.y + ov.h - sel.y - sel.h) / Z), ov.x + ov.w + 16, ov.y + ov.h - 6),
    ], [box("Cena 5 · etiqueta", ov.x, ov.y, ov.w, ov.h, { fill: c.surface, opacity: 0.6, radius: 8 })])]);
  list.push(["Sem Alt: nada muda", "Soltar o Alt apaga as medidas no mesmo quadro. O selo de tamanho embaixo da seleção continua como hoje.",
    scene(c, "Cena 0", null, [sizeBadge(c, "Cena 0 · tamanho", "59 × 17", sel.x + sel.w / 2, sel.y + sel.h + 10)])]);
  return list;
}

function shortcut(c, name, keys, text) {
  const key = `${c.key}-atalho`;
  const chip = hasGuide(key)
    ? { type: "frame", name: `${name} · tecla`, instanceOf: key, propValues: { tecla: keys } }
    : row(`${name} · tecla`, { pad: [2, 6, 2, 6], radius: 4, fill: c.surface, stroke: { color: c.line, width: 1 } }, [T(`${name} · tecla · texto`, keys, { fontSize: 12, fontWeight: 600, color: c.ink })]);
  return row(name, { gap: 8 }, [chip, T(`${name} · texto`, text, { fontSize: 12, color: c.muted })]);
}

function tile(c, i, title, text, art) {
  return col(`Cenário ${i}`, { w: 880, gap: 12, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`Cenário ${i} · título`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
    T(`Cenário ${i} · texto`, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted }),
    art,
  ]);
}

function board(c) {
  const list = scenarios(c);
  const tiles = list.map(([title, text, art], i) => tile(c, i + 1, title, text, art));
  const rows = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(row(`Linha ${i / 2 + 1}`, { gap: 24, align: "start" }, tiles.slice(i, i + 2)));
  return col(`PAP-A-037 · medir com Alt · ${c.suffix}`, { gap: 24, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "PAP-A-037 · segurar Alt mede distâncias, inset e vão", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T("Cabeçalho · texto", "Com um ou mais nós selecionados, segurar Alt mostra em vermelho as distâncias da seleção até o nó sob o cursor, em px do documento (até 2 casas). Os selos e as linhas mantêm o tamanho na tela em qualquer zoom e saem da mesma camada de overlay nos dois renderizadores (DOM e WASM·GPU). Vários selecionados medem pela caixa que envolve todos; um nó girado, pela caixa alinhada.", { width: 1784, fontSize: 13, lineHeight: 1.45, color: c.muted }),
    ]),
    ...rows,
    col("Atalhos", { gap: 8, pad: [4, 0, 0, 0] }, [
      shortcut(c, "Atalho Alt", "Alt", "segurar: medir até o nó sob o cursor (pai, ancestral, irmão ou qualquer outro)"),
      shortcut(c, "Atalho Alt Ctrl", "Alt + Ctrl", "segurar: medir até o nó mais fundo sob o cursor, mesmo dentro de um grupo (como o clique com Ctrl)"),
      T("Atalhos · nota", "Durante um arraste, redimensionamento ou edição de texto, o Alt continua com o papel que já tem (proporção, padding nos quatro lados) e não mede.", { width: 1784, fontSize: 12, color: c.muted }),
    ]),
  ]);
}

for (const m of outline.matchAll(/^page#([a-z0-9-]+) "PAP-A-037 · Medir com Alt"/gm)) await call("delete_nodes", { ids: [m[1]] });
const pageId = (await call("create_page", { name: "PAP-A-037 · Medir com Alt" })).structuredContent?.page;
if (!pageId) throw new Error("create_page não devolveu a página");
if (!hasGuide("p7d-atalho")) console.warn("aviso: o workspace não tem o componente Atalho do guia (p7d-atalho); o atalho foi desenhado à mão");
const roots = [];
let y = 0;
for (const c of Object.values(THEMES)) {
  const r = await call("create_nodes", { parentId: pageId, nodes: [{ ...board(c), x: 0, y }], place: "none", label: `PAP-A-037 ${c.suffix}` });
  const first = r.structuredContent?.created?.[0];
  const id = typeof first === "string" ? first : first?.id;
  if (!id) throw new Error(`create_nodes sem id: ${textOf(r).slice(0, 300)}`);
  roots.push({ id, suffix: c.suffix });
  y += (await call("get_bounds", { ids: [id] })).structuredContent.boxes[id].height + 120;
}
console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, "PAP-A-037", roots, (r) => `medir-alt-${r.suffix}.png`);
console.log(`página ${pageId}: ${roots.map((r) => r.id).join(", ")}`);
await close();
