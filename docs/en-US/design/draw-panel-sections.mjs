#!/usr/bin/env node
// Prancha "PAP-A-119/120 · Seções dos painéis": a seção recolhida desce para o fim do painel (A-119) e o divisor entre
// duas seções redimensiona a de cima (A-120), em escuro e claro. O caso é o painel direito na visão do workspace
// (Tokens, Modos de tema, Revisão, Atividade), o do print do usuário; a regra vale também para Páginas/Camadas à
// esquerda e para as seções de um nó selecionado.
//
// Peças: as linhas dentro das seções são instâncias do "Item de lista" do guia "Interface · marca (nov/2026)"
// (página 07 Componentes, ids p7d-*/p7l-*) quando a página existe no workspace; sem ela, são desenhadas à mão e o
// console avisa. O cabeçalho de seção é o do app (o guia não tem); o divisor arrastável é a única peça nova.
//
// Uso (com --png sim, os PNGs vão para docs/en-US/assets/boards/PAP-A-119/):
//   node docs/en-US/design/draw-panel-sections.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import {
  boardArgs,
  col,
  connectBoard,
  redrawBoardPage,
  row,
  saveBoardShots,
  T,
  textOf,
} from "./board-mcp.mjs";

const args = boardArgs(
  "draw-panel-sections.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
const { call, close } = await connectBoard(
  "panel-sections",
  args.url,
  args.workspace,
);

// Paletas de apps/web/src/styles.css (light-dark): fundo, painel, superfície, linha, campo, texto, seleção.
const THEMES = {
  dark: {
    suffix: "escuro",
    key: "p7d",
    bg: "#141827",
    tile: "#1E2336",
    panel: "#1E2336",
    surface: "#272D45",
    line: "#2C3350",
    field: "#686E84",
    ink: "#EEF0F7",
    muted: "#9AA3BF",
    select: "#4CC7D8",
    selectSoft: "#274456",
    shadow: "rgba(0,0,0,0.45)",
  },
  light: {
    suffix: "claro",
    key: "p7l",
    bg: "#FBF4E6",
    tile: "#FFFFFF",
    panel: "#FFFFFF",
    surface: "#F6EEDF",
    line: "#EADFC9",
    field: "#978A7B",
    ink: "#2A1A14",
    muted: "#6B5A50",
    select: "#1C91A1",
    selectSoft: "#E0F2F5",
    shadow: "rgba(42,26,20,0.16)",
  },
};

const outline = textOf(await call("get_document_outline", {}));
const hasGuide = outline.includes("p7d-item") && outline.includes("p7l-item");
if (!hasGuide)
  console.warn(
    "aviso: o workspace não tem o componente Item de lista do guia (p7d-item); as linhas foram desenhadas à mão",
  );

const PANEL_W = 272;
const note = (c, name, text, w = "fill") =>
  T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });
const chevron = (c, name, open) => ({
  type: "path",
  name,
  width: 14,
  height: 14,
  viewBox: [0, 0, 24, 24],
  d: open ? "M6 9 L12 15 L18 9" : "M9 6 L15 12 L9 18",
  stroke: { color: c.muted, width: 1.75 },
});

function item(c, name, label) {
  if (hasGuide)
    return {
      type: "frame",
      name,
      instanceOf: `${c.key}-item`,
      width: PANEL_W - 22,
      propValues: { rotulo: label, marcado: false },
    };
  return row(name, { w: "fill", h: 28, pad: [0, 8, 0, 8], radius: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 13, color: c.ink }),
  ]);
}

// Cabeçalho de seção do app (SectionHeader variant inspector): 36 px, chevron, título; recolhida fica em muted.
function header(c, name, title, open, focused = false) {
  return row(
    `${name} · cabeçalho`,
    {
      w: "fill",
      h: 36,
      gap: 6,
      pad: [0, 8, 0, 10],
      radius: 6,
      ...(focused ? { stroke: { color: c.select, width: 2 } } : {}),
    },
    [
      chevron(c, `${name} · chevron`, open),
      T(`${name} · título`, title, {
        fontSize: 14,
        fontWeight: 600,
        color: open ? c.ink : c.muted,
      }),
    ],
  );
}

const SECTIONS = {
  tokens: [
    "Tokens",
    ["color.primary", "color.surface", "space.4", "radius.md"],
  ],
  modos: ["Modos de tema", ["escuro", "claro"]],
  revisao: [
    "Revisão · 2",
    ["Contraste baixo em Botão", "Imagem sem texto alternativo"],
  ],
  atividade: [
    "Atividade",
    ["claude mudou Fill · agora", "você criou Card · 2 min"],
  ],
};

function section(c, key, { open, rows, height, focused, tag }) {
  const [title, items] = SECTIONS[key];
  const name = `Seção ${title}${tag ? ` · ${tag}` : ""}`;
  const body = open
    ? [
        col(
          `${name} · conteúdo`,
          {
            w: "fill",
            gap: 2,
            pad: [0, 10, 10, 10],
            ...(height ? { h: height - 37, clip: true } : {}),
          },
          items
            .slice(0, rows ?? items.length)
            .map((t, i) => item(c, `${name} · linha ${i + 1}`, t)),
        ),
      ]
    : [];
  return col(name, { w: "fill", gap: 0, ...(height ? { h: height } : {}) }, [
    {
      type: "rect",
      name: `${name} · divisor`,
      width: "fill",
      height: 1,
      fill: c.line,
    },
    header(c, name, title, open, focused),
    ...body,
  ]);
}

function panel(c, name, sections, extra = []) {
  return col(
    name,
    {
      w: PANEL_W,
      h: 460,
      gap: 0,
      fill: c.panel,
      radius: 12,
      stroke: { color: c.line, width: 1 },
      clip: true,
    },
    [...sections, ...extra],
  );
}

function card(c, name, title, text, body, w = PANEL_W + 40) {
  return col(
    name,
    {
      w,
      gap: 12,
      pad: 20,
      fill: c.tile,
      radius: 12,
      stroke: { color: c.line, width: 1 },
    },
    [
      T(`${name} · título`, title, {
        width: "fill",
        fontSize: 14,
        fontWeight: 700,
        color: c.ink,
      }),
      note(c, `${name} · texto`, text),
      ...body,
    ],
  );
}

// Divisor arrastável (novo): a linha de 1 px tem uma área de 8 px; no hover e no arrasto vira 2 px na cor de seleção.
function divider(c, name, state) {
  const hot = state !== "repouso";
  const kids = [
    {
      type: "rect",
      name: `${name} · linha`,
      x: 0,
      y: hot ? 3 : 3.5,
      width: 232,
      height: hot ? 2 : 1,
      fill: hot ? c.select : c.line,
    },
  ];
  if (state === "foco")
    kids.push({
      type: "rect",
      name: `${name} · anel de foco`,
      x: 0,
      y: 0,
      width: 232,
      height: 8,
      radius: 4,
      fill: "rgba(0,0,0,0)",
      stroke: { color: c.select, width: 2 },
    });
  if (state === "hover" || state === "arrasto")
    kids.push({
      type: "path",
      name: `${name} · cursor ↕`,
      x: 108,
      y: -8,
      width: 16,
      height: 24,
      viewBox: [0, 0, 16, 24],
      d: "M8 2 L8 22 M3 7 L8 2 L13 7 M3 17 L8 22 L13 17",
      stroke: { color: c.ink, width: 1.75 },
    });
  const box = {
    type: "frame",
    name,
    width: 232,
    height: 8,
    clip: false,
    children: kids,
  };
  const label = {
    hover: "hover: cursor ↕ e linha em destaque",
    arrasto: "arrastando: a seção de cima cresce · 240 px",
    foco: "Tab chega no divisor: ↑ ↓ 8 px, Shift 40 px, Enter volta à altura do conteúdo",
    repouso: "repouso: a linha de sempre",
  }[state];
  return col(`${name} · estado`, { w: "fill", gap: 10, pad: [12, 0, 4, 0] }, [
    box,
    note(c, `${name} · legenda`, label),
  ]);
}

function board(c) {
  const a119 = row("A-119", { gap: 24, align: "start" }, [
    card(
      c,
      "A-119 · hoje",
      "Hoje",
      "Modos de tema recolhida fica no lugar; o espaço livre sobra embaixo de Atividade.",
      [
        panel(c, "Painel hoje", [
          section(c, "tokens", { open: true }),
          section(c, "modos", { open: false }),
          section(c, "revisao", { open: true }),
          section(c, "atividade", { open: true }),
        ]),
      ],
    ),
    card(
      c,
      "A-119 · proposta",
      "Proposta: recolhida desce",
      "As abertas sobem e ficam com o espaço; as recolhidas vão para o fim, na ordem em que estavam entre si.",
      [
        panel(c, "Painel proposta", [
          section(c, "tokens", { open: true }),
          section(c, "revisao", { open: true }),
          section(c, "atividade", { open: true }),
          section(c, "modos", { open: false, focused: true, tag: "foco" }),
        ]),
        note(
          c,
          "A-119 · foco",
          "O foco continua no cabeçalho que desceu (anel na cor de seleção) e a lista rola até ele.",
        ),
      ],
    ),
    card(
      c,
      "A-119 · abrir de novo",
      "Abrir de novo volta ao lugar",
      "Abrir Modos de tema (clique ou Enter no cabeçalho) devolve a seção entre Tokens e Revisão, com o foco nela.",
      [
        panel(c, "Painel reaberto", [
          section(c, "tokens", { open: true }),
          section(c, "modos", { open: true, tag: "reaberta" }),
          section(c, "revisao", { open: true }),
          section(c, "atividade", { open: true }),
        ]),
        note(
          c,
          "A-119 · movimento",
          "A troca de lugar desliza em 200 ms (ease-out), como o abrir e fechar de hoje; com movimento reduzido, só aparece no lugar novo.",
        ),
      ],
    ),
  ]);
  const a120 = row("A-120", { gap: 24, align: "start" }, [
    card(
      c,
      "A-120 · estados",
      "Divisor entre duas seções",
      "Cada linha entre seções vira um separador que dá para arrastar e focar.",
      [
        divider(c, "Divisor repouso", "repouso"),
        divider(c, "Divisor hover", "hover"),
        divider(c, "Divisor arrasto", "arrasto"),
        divider(c, "Divisor foco", "foco"),
      ],
    ),
    card(
      c,
      "A-120 · resultado",
      "Depois de arrastar",
      "Tokens ficou com 240 px e rola por dentro; as de baixo encolhem até o mínimo e depois são empurradas, sem o painel passar da janela.",
      [
        panel(c, "Painel redimensionado", [
          section(c, "tokens", { open: true, height: 240 }),
          section(c, "revisao", { open: true, rows: 1, height: 100 }),
          section(c, "atividade", { open: true, rows: 1 }),
          section(c, "modos", { open: false }),
        ]),
      ],
    ),
    card(
      c,
      "A-120 · regras",
      "Regras",
      "Combinam com o A-119 e valem nos dois painéis.",
      [
        note(
          c,
          "Regra 1",
          "1. Arrastar para baixo cresce a seção de cima até o fim do painel na tela; para cima, encolhe até o mínimo (cabeçalho + 2 linhas, 92 px).",
        ),
        note(
          c,
          "Regra 2",
          "2. As seções de baixo cedem altura até o mínimo delas; depois descem e a lista do painel rola.",
        ),
        note(
          c,
          "Regra 3",
          "3. Duplo clique no divisor (ou Enter com foco nele) volta a seção à altura do conteúdo.",
        ),
        note(
          c,
          "Regra 4",
          "4. A altura fica salva por seção, como o aberto/fechado de hoje. Recolher guarda a altura para quando abrir.",
        ),
        note(
          c,
          "Regra 5",
          "5. Teclado: o divisor é um separador (role separator, aria-valuenow em px); ↑ ↓ mudam 8 px, Shift 40 px, Home e End vão ao mínimo e ao máximo.",
        ),
        note(
          c,
          "Regra 6",
          "6. Seção recolhida não tem divisor embaixo: não há o que redimensionar.",
        ),
      ],
    ),
  ]);
  return col(
    `PAP-A-119/120 · seções dos painéis · ${c.suffix}`,
    { gap: 28, pad: 32, fill: c.bg, radius: 16 },
    [
      col("Cabeçalho", { gap: 6 }, [
        T(
          "Cabeçalho · título",
          "PAP-A-119 e PAP-A-120 · seções dos painéis laterais",
          { fontSize: 20, fontWeight: 700, color: c.ink },
        ),
        T(
          "Cabeçalho · texto",
          "A-119: a seção recolhida desce para o fim do painel e as abertas ficam com o espaço. A-120: o divisor entre duas seções redimensiona a de cima. Valem nos painéis da esquerda (Páginas, Camadas) e da direita (seções do workspace e do nó selecionado).",
          { width: 980, fontSize: 13, lineHeight: 1.45, color: c.muted },
        ),
      ]),
      T("A-119 · título", "A-119 · seção recolhida desce", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      a119,
      T("A-120 · título", "A-120 · arrastar o divisor", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      a120,
    ],
  );
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "PAP-A-119/120 · Seções dos painéis",
  ["dark", "light"].map((key) => ({
    tree: board(THEMES[key]),
    label: `PAP-A-119/120 ${THEMES[key].suffix}`,
    suffix: THEMES[key].suffix,
  })),
);
console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    "PAP-A-119",
    roots,
    (r) => `pap-a-119-120-secoes-${r.suffix}.png`,
  );
console.log(JSON.stringify({ pageId, roots }));
await close();
