#!/usr/bin/env node
// Prancha "Barras de rolagem · um estilo só": todas as áreas roláveis do app (listas em ScrollArea, regiões com
// overflow nativo, caixas de texto e menus) com a mesma barra, em escuro e claro. O caso é o dos prints do usuário:
// o painel Apontamentos (barra fina no meio), a pilha de painéis (barra nativa com setas) e o "Novo apontamento".
//
// Peças: os itens do menu são instâncias do componente "Item de lista" do guia "Interface · marca (nov/2026)"
// (página 07 Componentes, ids p7d-*/p7l-*) quando a página existe no workspace; sem ela, são desenhados à mão e o
// console avisa. A barra de rolagem é a única peça nova: o guia não tem barra de rolagem.
//
// Uso (com --png sim, os PNGs vão para docs/en-US/assets/boards/scrollbars/):
//   node docs/en-US/design/draw-scrollbars.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const args = boardArgs("draw-scrollbars.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("scrollbars", args.url, args.workspace);

// Paletas de apps/web/src/styles.css (light-dark): fundo, painel, popover, superfície, linha, campo (thumb), texto.
const THEMES = {
  dark: { suffix: "escuro", key: "p7d", bg: "#141827", tile: "#1E2336", panel: "#1E2336", surface: "#272D45", hover: "#313A5C", line: "#2C3350", field: "#686E84", fieldBg: "#141827", ink: "#EEF0F7", muted: "#9AA3BF", green: "#3FA75B", onGreen: "#141827", red: "#EE4A35", shadow: "rgba(0,0,0,0.45)" },
  light: { suffix: "claro", key: "p7l", bg: "#FBF4E6", tile: "#FFFFFF", panel: "#FFFFFF", surface: "#F6EEDF", hover: "#EEE3CE", line: "#EADFC9", field: "#978A7B", fieldBg: "#FBF4E6", ink: "#2A1A14", muted: "#6B5A50", green: "#2E8B4A", onGreen: "#FFFFFF", red: "#E23B2E", shadow: "rgba(42,26,20,0.16)" },
};

const outline = textOf(await call("get_document_outline", {}));
const hasGuide = outline.includes("p7d-item") && outline.includes("p7l-item");
if (!hasGuide) console.warn("aviso: o workspace não tem o componente Item de lista do guia (p7d-item); os itens foram desenhados à mão");

const note = (c, name, text, w = "fill") => T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });

// A barra nova: calha de 10 px sem fundo e sem setas; o polegar tem 6 px, fica a 2 px da borda e é todo arredondado.
// Repouso = --color-field; hover/arrasto = --color-muted.
function scrollbar(c, name, { x, h, top = 0, thumbY, thumbH, hot = false }) {
  return {
    type: "frame", name, layoutPositioning: "absolute", x, y: top, width: 10, height: h,
    children: [{ type: "rect", name: `${name} · polegar`, x: 2, y: thumbY, width: 6, height: thumbH, radius: 3, fill: hot ? c.muted : c.field }],
  };
}

function pinRow(c, i, title, meta) {
  return row(`Apontamento ${i}`, { w: "fill", gap: 10, pad: [8, 14, 8, 12], align: "start" }, [
    row(`Apontamento ${i} · número`, { w: 22, h: 22, radius: 999, fill: c.green, align: "center" }, [
      T(`Apontamento ${i} · número · texto`, String(i), { fontSize: 12, fontWeight: 700, color: c.onGreen, width: "fill", textAlign: "center" }),
    ]),
    col(`Apontamento ${i} · texto`, { w: "fill", gap: 2 }, [
      T(`Apontamento ${i} · título`, title, { width: "fill", fontSize: 13, lineHeight: 1.4, color: c.ink }),
      T(`Apontamento ${i} · meta`, meta, { width: "fill", fontSize: 12, lineHeight: 1.4, color: c.muted }),
    ]),
  ]);
}

// 1. Lista em ScrollArea (painel Apontamentos): mesma barra, encostada à direita do painel.
function pinsPanel(c) {
  const items = [
    ["Adicionar uma tela real da aplicação.", "você · há 21 min · Área 556 × 401"],
    ["Adicionar ícones.", "você · há 21 min · Área 285 × 37"],
    ["Adicionar steps reais e mais complexos.", "você · há 20 min · Área 1132 × 578"],
    ["Adicionar uma sessão com pequenos demos.", "você · há 20 min · Área 1211 × 38"],
    ["Trocar a captura do herói.", "você · há 18 min · Área 640 × 360"],
  ];
  return col("Painel Apontamentos", { w: 320, gap: 0, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, [
    row("Painel · cabeçalho", { w: "fill", pad: [12, 14, 8, 14] }, [T("Painel · título", "Apontamentos", { fontSize: 14, fontWeight: 700, color: c.ink })]),
    {
      type: "frame", name: "Painel · lista (ScrollArea)", width: "fill", height: 220, clip: true,
      layout: { mode: "column", gap: 0, padding: 0, align: "start", justify: "start", wrap: false },
      children: [...items.map(([t, m], i) => pinRow(c, i + 1, t, m)), scrollbar(c, "Barra · lista", { x: 308, h: 220, thumbY: 2, thumbH: 120 })],
    },
    row("Painel · rodapé", { w: "fill", pad: [8, 14, 12, 14] }, [note(c, "Painel · rodapé · texto", "Clique num item para levar o canvas até o pino.")]),
  ]);
}

// 2. Região com overflow nativo (pilha de painéis): a barra nativa vira a mesma barra, sem setas e sem calha.
function stack(c) {
  const card = (name, h, text) => col(name, { w: 300, h, gap: 6, pad: 14, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · título`, text, { fontSize: 13, fontWeight: 700, color: c.ink }),
    { type: "rect", name: `${name} · linha 1`, width: 240, height: 8, radius: 4, fill: c.surface },
    { type: "rect", name: `${name} · linha 2`, width: 180, height: 8, radius: 4, fill: c.surface },
  ]);
  return {
    type: "frame", name: "Região rolável (overflow nativo)", width: 320, height: 300, clip: true, radius: 12, fill: c.bg,
    layout: { mode: "column", gap: 12, padding: [0, 20, 0, 0], align: "start", justify: "start", wrap: false },
    children: [card("Pilha · Apontamentos", 180, "Apontamentos"), card("Pilha · Fio do pino 7", 150, "Fio do pino 7"), scrollbar(c, "Barra · região", { x: 310, h: 300, thumbY: 2, thumbH: 180, hot: true })],
  };
}

// 3. Caixa de texto (Novo apontamento): a barra fica dentro da borda do campo, acima do contador.
function textarea(c) {
  const line = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  return col("Novo apontamento", { w: 320, gap: 12, pad: 16, fill: c.panel, radius: 14, stroke: { color: c.line, width: 1 } }, [
    T("Novo apontamento · título", "Novo apontamento", { fontSize: 14, fontWeight: 700, color: c.ink }),
    col("Caixa de texto", { w: "fill", gap: 0, pad: [10, 18, 6, 12], radius: 6, fill: c.fieldBg, stroke: { color: c.field, width: 1 } }, [
      {
        type: "frame", name: "Caixa de texto · área", width: "fill", height: 76, clip: true,
        layout: { mode: "column", gap: 0, padding: 0, align: "start", justify: "start", wrap: false },
        children: [T("Caixa de texto · valor", Array(6).fill(line).join(" "), { width: "fill", fontSize: 13, lineHeight: 1.45, color: c.ink })],
      },
      row("Caixa de texto · rodapé", { w: "fill", pad: [6, 0, 0, 0] }, [T("Caixa de texto · contador", "147/2000", { width: "fill", textAlign: "right", fontSize: 12, color: c.muted })]),
      scrollbar(c, "Barra · caixa de texto", { x: 276, top: 4, h: 84, thumbY: 24, thumbH: 36 }),
    ]),
  ]);
}

// 4. Menu (Select/Combobox/Menu): itens do guia, mesma barra.
function menu(c) {
  const fonts = ["Inter", "Manrope", "IBM Plex Sans", "Space Grotesk", "Source Serif 4", "JetBrains Mono", "Fira Code"];
  const item = (f, i) =>
    hasGuide
      ? { type: "frame", name: `Menu · ${f}`, instanceOf: `${c.key}-item`, propValues: { rotulo: f, marcado: i === 0 } }
      : row(`Menu · ${f}`, { w: 272, h: 32, pad: [0, 8, 0, 8], radius: 4 }, [T(`Menu · ${f} · rótulo`, f, { fontSize: 13, color: c.ink })]);
  return {
    type: "frame", name: "Menu aberto", width: 296, height: 196, clip: true, radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 },
    shadow: { x: 0, y: 12, blur: 32, color: c.shadow },
    layout: { mode: "column", gap: 0, padding: [6, 18, 6, 6], align: "start", justify: "start", wrap: false },
    children: [...fonts.map((f, i) => item(f, i)), scrollbar(c, "Barra · menu", { x: 284, top: 4, h: 188, thumbY: 2, thumbH: 110 })],
  };
}

function tile(c, i, title, text, body) {
  return col(`Caso ${i}`, { w: 360, gap: 12, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T(`Caso ${i} · título`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
    note(c, `Caso ${i} · texto`, text),
    ...body,
  ]);
}

function spec(c) {
  const swatch = (name, color, label) =>
    row(name, { gap: 8 }, [
      { type: "rect", name: `${name} · cor`, width: 16, height: 16, radius: 4, fill: color, stroke: { color: c.line, width: 1 } },
      T(`${name} · texto`, label, { fontSize: 12, color: c.ink }),
    ]);
  return col("Especificação", { w: 360, gap: 10, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T("Especificação · título", "A barra (peça nova: o guia não tem barra de rolagem)", { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
    row("Especificação · anatomia", { w: "fill", gap: 16, align: "start" }, [
      {
        type: "frame", name: "Anatomia", width: 40, height: 120, radius: 6, fill: c.surface,
        children: [scrollbar(c, "Anatomia · repouso", { x: 4, h: 120, thumbY: 10, thumbH: 48 }), scrollbar(c, "Anatomia · hover", { x: 24, h: 120, thumbY: 62, thumbH: 48, hot: true })],
      },
      col("Especificação · regras", { w: "fill", gap: 6 }, [
        note(c, "Regra 1", "Calha de 10 px, transparente, sem setas e sem canto."),
        note(c, "Regra 2", "Polegar de 6 px a 2 px da borda, raio 3 px, altura mínima 24 px."),
        note(c, "Regra 3", "Vale para ScrollArea, overflow nativo, caixas de texto e menus. O canvas não muda."),
        note(c, "Regra 4", "Firefox: scrollbar-width thin com as mesmas cores."),
      ]),
    ]),
    swatch("Cor · repouso", c.field, "Repouso: --color-field (a borda dos campos, ≥ 3:1)"),
    swatch("Cor · hover", c.muted, "Hover e arrasto: --color-muted"),
    swatch("Cor · calha", c.panel, "Calha: transparente (mostra o fundo do painel)"),
  ]);
}

function board(c) {
  return col(`Barras de rolagem · ${c.suffix}`, { gap: 24, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Barras de rolagem · um estilo só no app inteiro", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T("Cabeçalho · texto", "Hoje o app tem três barras: a fina da ScrollArea com calha cinza, a nativa com setas nas regiões com overflow e a nativa com setas nas caixas de texto. Todas passam a ser a mesma barra, nas cores do tema.", { width: 1140, fontSize: 13, lineHeight: 1.45, color: c.muted }),
    ]),
    row("Casos", { gap: 24, align: "start" }, [
      tile(c, 1, "Lista do painel (ScrollArea)", "Sem a calha cinza: só o polegar, encostado à direita.", [pinsPanel(c)]),
      tile(c, 2, "Região com overflow nativo", "A pilha de painéis perde as setas e a calha. Aqui com o ponteiro em cima (hover).", [stack(c)]),
      tile(c, 3, "Caixa de texto", "Novo apontamento: a barra fica dentro da borda do campo, sem setas.", [textarea(c)]),
    ]),
    row("Casos 2", { gap: 24, align: "start" }, [
      tile(c, 4, "Menus (Select, Combobox, Menu)", "Mesma barra na lista do menu aberto.", [menu(c)]),
      spec(c),
    ]),
  ]);
}

const boards = ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Barras de rolagem ${THEMES[key].suffix}`, suffix: THEMES[key].suffix }));
const { pageId, roots } = await redrawBoardPage(call, "Barras de rolagem · um estilo só", boards);

console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, "scrollbars", roots, (r) => `barras-de-rolagem-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
