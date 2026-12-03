#!/usr/bin/env node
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
  "draw-handle-hints.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
const { call, close } = await connectBoard(
  "handle-hints",
  args.url,
  args.workspace,
);

const THEMES = {
  dark: {
    suffix: "escuro",
    bg: "#141827",
    tile: "#1E2336",
    canvas: "#10131F",
    panel: "#1E2336",
    line: "#2C3350",
    ink: "#EEF0F7",
    muted: "#9AA3BF",
    select: "#4CC7D8",
    onSelect: "#141827",
    band: "rgba(76,199,216,0.30)",
    node: "#272D45",
    kid: "#3A4262",
  },
  light: {
    suffix: "claro",
    bg: "#FBF4E6",
    tile: "#FFFFFF",
    canvas: "#F3EBDC",
    panel: "#FFFFFF",
    line: "#EADFC9",
    ink: "#2A1A14",
    muted: "#6B5A50",
    select: "#1FA3B5",
    onSelect: "#2A1A14",
    band: "rgba(31,163,181,0.28)",
    node: "#FFFFFF",
    kid: "#EADFC9",
  },
};

const note = (c, name, text, w = "fill") =>
  T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });
const NX = 60,
  NY = 56,
  NW = 180,
  NH = 96;
const STAGE_W = 300,
  STAGE_H = 210;

const sq = (c, name, x, y, hot) => ({
  type: "rect",
  name,
  x: x - 4,
  y: y - 4,
  width: 8,
  height: 8,
  radius: 2,
  fill: hot ? c.select : c.panel,
  stroke: { color: c.select, width: 1.5 },
});
const knob = (c, name, x, y, hot, glyph) => ({
  type: "frame",
  name,
  x: x - 7,
  y: y - 7,
  width: 14,
  height: 14,
  radius: 7,
  fill: hot ? c.select : c.panel,
  stroke: { color: c.select, width: 1.5 },
  clip: false,
  children: glyph
    ? [
        {
          type: "path",
          name: `${name} · seta`,
          x: 2.5,
          y: 2.5,
          width: 9,
          height: 9,
          viewBox: [0, 0, 24, 24],
          d: "M20 12 A8 8 0 1 1 12 4 M12 4 L16 1 M12 4 L16 8",
          stroke: { color: hot ? c.onSelect : c.select, width: 3 },
        },
      ]
    : [],
});
const bar = (c, name, x, y, vertical, hot, hollow) => {
  const w = vertical ? 8 : 22,
    h = vertical ? 22 : 8;
  const kids = hollow
    ? [
        vertical
          ? {
              type: "rect",
              name: `${name} · traço`,
              x: 3,
              y: 5,
              width: 2,
              height: 12,
              fill: hot ? c.onSelect : c.select,
            }
          : {
              type: "rect",
              name: `${name} · traço`,
              x: 5,
              y: 3,
              width: 12,
              height: 2,
              fill: hot ? c.onSelect : c.select,
            },
      ]
    : [];
  return {
    type: "frame",
    name,
    x: x - w / 2,
    y: y - h / 2,
    width: w,
    height: h,
    radius: 4,
    fill: hot ? c.select : hollow ? c.panel : c.select,
    stroke: { color: c.select, width: 1.5 },
    clip: false,
    children: kids,
  };
};
const dot = (c, name, x, y, hot) => ({
  type: "ellipse",
  name,
  x: x - 5,
  y: y - 5,
  width: 10,
  height: 10,
  fill: hot ? c.select : c.panel,
  stroke: { color: c.select, width: 2 },
});
const diamond = (c, name, x, y, hot) => ({
  type: "path",
  name,
  x: x - 6,
  y: y - 6,
  width: 12,
  height: 12,
  viewBox: [0, 0, 12, 12],
  d: "M6 0 L12 6 L6 12 L0 6 Z",
  fill: hot ? c.select : c.panel,
  stroke: { color: c.select, width: 1.5 },
});
const pill = (c, name, x, y, text) => ({
  type: "frame",
  name,
  x,
  y,
  width: "hug",
  height: 20,
  radius: 10,
  fill: c.select,
  layout: {
    mode: "row",
    gap: 0,
    padding: [0, 7, 0, 7],
    align: "center",
    justify: "start",
    wrap: false,
  },
  children: [
    T(`${name} · texto`, text, {
      fontSize: 12,
      fontWeight: 600,
      color: c.onSelect,
    }),
  ],
});
const CURSORS = {
  diag: "M3 3 L21 21 M3 3 L3 10 M3 3 L10 3 M21 21 L14 21 M21 21 L21 14",
  ns: "M12 2 L12 22 M7 7 L12 2 L17 7 M7 17 L12 22 L17 17",
  ew: "M2 12 L22 12 M7 7 L2 12 L7 17 M17 7 L22 12 L17 17",
  rot: "M19 12 A7 7 0 1 1 12 5 M12 5 L15 2 M12 5 L15 8",
  move: "M12 2 L12 22 M2 12 L22 12 M9 5 L12 2 L15 5 M9 19 L12 22 L15 19 M5 9 L2 12 L5 15 M19 9 L22 12 L19 15",
  grab: "M8 11 L8 5 A1.5 1.5 0 0 1 11 5 L11 10 L11 4 A1.5 1.5 0 0 1 14 4 L14 10 L14 5 A1.5 1.5 0 0 1 17 5 L17 14 A6 6 0 0 1 11 20 L10 20 A5 5 0 0 1 6 17 L4 13 A1.5 1.5 0 0 1 7 11.5 L8 13",
};
const cursor = (c, name, kind, x, y) => ({
  type: "path",
  name,
  x,
  y,
  width: 18,
  height: 18,
  viewBox: [0, 0, 24, 24],
  d: CURSORS[kind],
  stroke: { color: c.ink, width: 2 },
});

function stage(c, name, kids, withNode = true) {
  const base = withNode
    ? [
        {
          type: "rect",
          name: `${name} · nó`,
          x: NX,
          y: NY,
          width: NW,
          height: NH,
          radius: 6,
          fill: c.node,
          stroke: { color: c.line, width: 1 },
        },
        {
          type: "rect",
          name: `${name} · filho 1`,
          x: NX + 16,
          y: NY + 16,
          width: 64,
          height: NH - 32,
          radius: 4,
          fill: c.kid,
        },
        {
          type: "rect",
          name: `${name} · filho 2`,
          x: NX + 100,
          y: NY + 16,
          width: 64,
          height: NH - 32,
          radius: 4,
          fill: c.kid,
        },
        {
          type: "rect",
          name: `${name} · contorno`,
          x: NX - 0.75,
          y: NY - 0.75,
          width: NW + 1.5,
          height: NH + 1.5,
          fill: "rgba(0,0,0,0)",
          stroke: { color: c.select, width: 1.5 },
        },
      ]
    : [];
  return {
    type: "frame",
    name,
    width: STAGE_W,
    height: STAGE_H,
    radius: 8,
    fill: c.canvas,
    clip: true,
    children: [...base, ...kids],
  };
}

function allHandles(c, tag, hot = "", opts = {}) {
  const h = (k) => hot === k;
  return [
    {
      type: "rect",
      name: `${tag} · haste`,
      x: NX + NW / 2 - 0.75,
      y: NY - 22,
      width: 1.5,
      height: 22,
      fill: c.select,
    },
    opts.today
      ? knob(c, `${tag} · girar`, NX + NW / 2, NY - 26, false, false)
      : knob(c, `${tag} · girar`, NX + NW / 2, NY - 26, h("rot"), true),
    sq(c, `${tag} · canto nw`, NX, NY, false),
    sq(c, `${tag} · canto ne`, NX + NW, NY, false),
    sq(c, `${tag} · canto sw`, NX, NY + NH, false),
    sq(c, `${tag} · canto se`, NX + NW, NY + NH, h("se")),
    bar(c, `${tag} · padding topo`, NX + NW / 2, NY + 8, false, h("pt"), false),
    bar(
      c,
      `${tag} · padding esquerda`,
      NX + 8,
      NY + NH / 2,
      true,
      false,
      false,
    ),
    bar(
      c,
      `${tag} · padding direita`,
      NX + NW - 8,
      NY + NH / 2,
      true,
      false,
      false,
    ),
    bar(
      c,
      `${tag} · padding base`,
      NX + NW / 2,
      NY + NH - 8,
      false,
      false,
      false,
    ),
    opts.today
      ? bar(c, `${tag} · gap`, NX + 90, NY + NH / 2, true, false, false)
      : bar(c, `${tag} · gap`, NX + 90, NY + NH / 2, true, h("gap"), true),
  ].map((n) =>
    opts.today && n.name.includes("padding") ? { ...n, fill: c.panel } : n,
  );
}

function card(c, name, title, text, body, w = STAGE_W + 40) {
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

function legendRow(c, key, glyph, label, cur, change) {
  return row(`Legenda ${key}`, { w: "fill", gap: 14, pad: [6, 0, 6, 0] }, [
    {
      type: "frame",
      name: `Legenda ${key} · forma`,
      width: 36,
      height: 28,
      clip: false,
      children: [glyph],
    },
    T(`Legenda ${key} · nome`, label, {
      width: 150,
      fontSize: 13,
      fontWeight: 600,
      color: c.ink,
    }),
    {
      type: "frame",
      name: `Legenda ${key} · cursor`,
      width: 24,
      height: 24,
      clip: false,
      children: [cursor(c, `Legenda ${key} · cursor ícone`, cur, 3, 3)],
    },
    T(`Legenda ${key} · muda`, change, {
      width: 360,
      fontSize: 12,
      lineHeight: 1.4,
      color: c.muted,
    }),
  ]);
}

function hoverCard(c, key, title, text, kids) {
  return card(c, `Hover ${key}`, title, text, [
    stage(
      c,
      `Hover ${key} · palco`,
      kids,
      key !== "ponta" && key !== "gradiente",
    ),
  ]);
}

function board(c) {
  const today = card(
    c,
    "Hoje",
    "Hoje",
    "Girar, padding, gap, pontas e gradiente usam o mesmo cursor de mão. Os cantos têm a seta diagonal. O que cada um muda só aparece depois que o arrasto começa (e o valor só no gap de grade).",
    [
      stage(c, "Hoje · palco", [
        ...allHandles(c, "Hoje", "", { today: true }),
        cursor(c, "Hoje · cursor mão", "grab", NX + NW / 2 + 6, NY + 2),
      ]),
    ],
    360,
  );
  const legend = card(
    c,
    "Legenda",
    "Proposta: uma forma e um cursor por tipo",
    "As alças continuam fazendo o mesmo. Muda o desenho, o cursor e o rótulo no hover.",
    [
      legendRow(
        c,
        "canto",
        sq(c, "g canto", 18, 14, false),
        "Canto",
        "diag",
        "Largura e altura. O cursor gira com o nó.",
      ),
      legendRow(
        c,
        "girar",
        knob(c, "g girar", 18, 14, false, true),
        "Girar",
        "rot",
        "Rotação. Círculo com seta curva, cursor de girar.",
      ),
      legendRow(
        c,
        "padding",
        bar(c, "g padding", 18, 14, false, false, false),
        "Padding",
        "ns",
        "Um lado do padding. Barra cheia; ↕ no topo e na base, ↔ nas laterais.",
      ),
      legendRow(
        c,
        "gap",
        bar(c, "g gap", 18, 14, true, false, true),
        "Gap",
        "ew",
        "Espaço entre filhos. Barra vazada com traço; cursor no eixo do gap.",
      ),
      legendRow(
        c,
        "ponta",
        dot(c, "g ponta", 18, 14, false),
        "Ponta de conector",
        "move",
        "Onde a ponta liga. Círculo de contorno grosso, cursor de mover.",
      ),
      legendRow(
        c,
        "gradiente",
        diamond(c, "g gradiente", 18, 14, false),
        "Gradiente",
        "move",
        "Ângulo, centro ou raio. Losango, para não parecer ponta de conector.",
      ),
      legendRow(
        c,
        "ponto",
        {
          type: "rect",
          name: "g ponto",
          x: 14,
          y: 10,
          width: 8,
          height: 8,
          radius: 4,
          fill: c.panel,
          stroke: { color: c.select, width: 1.5 },
        },
        "Ponto de caminho",
        "move",
        "Mantém o desenho do editor de caminho; ganha só o rótulo.",
      ),
    ],
    680,
  );
  const R = NX + NW,
    B = NY + NH;
  const hovers = [
    hoverCard(
      c,
      "canto",
      "Canto",
      "As duas bordas que se movem acendem; o rótulo diz o tamanho.",
      [
        {
          type: "rect",
          name: "realce direita",
          x: R - 1.5,
          y: NY,
          width: 3,
          height: NH,
          fill: c.select,
        },
        {
          type: "rect",
          name: "realce base",
          x: NX,
          y: B - 1.5,
          width: NW,
          height: 3,
          fill: c.select,
        },
        ...allHandles(c, "c", "se"),
        cursor(c, "cursor", "diag", R + 6, B + 4),
        pill(c, "rótulo", R - 170, B + 14, "Largura e altura · 180 × 96"),
      ],
    ),
    hoverCard(
      c,
      "girar",
      "Girar",
      "O arco mostra o giro; o rótulo diz o ângulo.",
      [
        {
          type: "path",
          name: "arco",
          x: NX + NW / 2 - 30,
          y: NY - 44,
          width: 60,
          height: 22,
          viewBox: [0, 0, 60, 22],
          d: "M2 20 A32 32 0 0 1 58 20",
          stroke: { color: c.select, width: 2 },
        },
        ...allHandles(c, "r", "rot"),
        cursor(c, "cursor", "rot", NX + NW / 2 + 10, NY - 40),
        pill(c, "rótulo", NX + NW / 2 + 30, NY - 46, "Rotação · 0°"),
      ],
    ),
    hoverCard(
      c,
      "padding",
      "Padding",
      "A faixa do padding daquele lado acende; o rótulo diz o lado e o valor.",
      [
        {
          type: "rect",
          name: "faixa",
          x: NX,
          y: NY,
          width: NW,
          height: 16,
          fill: c.band,
        },
        ...allHandles(c, "p", "pt"),
        cursor(c, "cursor", "ns", NX + NW / 2 + 14, NY - 1),
        pill(c, "rótulo", NX + NW / 2 - 62, B + 14, "Padding superior · 16"),
      ],
    ),
    hoverCard(
      c,
      "gap",
      "Gap",
      "A faixa entre os filhos acende; o rótulo diz o gap (ou coluna/linha na grade).",
      [
        {
          type: "rect",
          name: "faixa",
          x: NX + 80,
          y: NY + 16,
          width: 20,
          height: NH - 32,
          fill: c.band,
        },
        ...allHandles(c, "g", "gap"),
        cursor(c, "cursor", "ew", NX + 98, NY + NH / 2 + 8),
        pill(c, "rótulo", NX + 60, B + 14, "Gap · 20"),
      ],
    ),
    hoverCard(
      c,
      "ponta",
      "Ponta de conector",
      "A borda do nó em que ela liga acende; o rótulo diz qual ponta e onde liga.",
      [
        {
          type: "rect",
          name: "nó A",
          x: 24,
          y: 70,
          width: 80,
          height: 56,
          radius: 6,
          fill: c.node,
          stroke: { color: c.line, width: 1 },
        },
        {
          type: "rect",
          name: "nó B",
          x: 196,
          y: 70,
          width: 80,
          height: 56,
          radius: 6,
          fill: c.node,
          stroke: { color: c.select, width: 2 },
        },
        {
          type: "rect",
          name: "linha",
          x: 104,
          y: 97,
          width: 92,
          height: 2,
          fill: c.select,
        },
        dot(c, "ponta início", 104, 98, false),
        dot(c, "ponta fim", 196, 98, true),
        cursor(c, "cursor", "move", 200, 104),
        pill(c, "rótulo", 110, 136, "Ponta final · ligada a Card"),
      ],
    ),
    hoverCard(
      c,
      "gradiente",
      "Gradiente",
      "A linha do gradiente acende; o rótulo diz o que a alça muda.",
      [
        {
          type: "rect",
          name: "nó",
          x: NX,
          y: NY,
          width: NW,
          height: NH,
          radius: 6,
          fill: c.kid,
        },
        {
          type: "rect",
          name: "linha",
          x: NX + 20,
          y: NY + NH / 2 - 1,
          width: NW - 40,
          height: 2,
          fill: c.select,
        },
        diamond(c, "início", NX + 20, NY + NH / 2, false),
        diamond(c, "fim", NX + NW - 20, NY + NH / 2, true),
        cursor(c, "cursor", "move", NX + NW - 16, NY + NH / 2 + 6),
        pill(c, "rótulo", NX + NW - 110, B + 14, "Gradiente · ângulo 90°"),
      ],
    ),
  ];
  const rules = card(
    c,
    "Regras",
    "Regras",
    "Valem em DOM e WASM·GPU (a camada de alças é a mesma nos dois) e nos dois temas.",
    [
      note(
        c,
        "Regra 1",
        "1. O rótulo e o realce aparecem no hover depois de 150 ms e somem ao sair. No arrasto, o mesmo rótulo segue com o valor ao vivo (substitui o gap de grade de hoje).",
      ),
      note(
        c,
        "Regra 2",
        "2. Foco pelo teclado mostra o mesmo rótulo e o realce; as setas mudam o valor como hoje.",
      ),
      note(
        c,
        "Regra 3",
        "3. Rótulo e alças mantêm o tamanho na tela com qualquer zoom. O rótulo fica fora do nó quando cabe e nunca cobre a alça.",
      ),
      note(
        c,
        "Regra 4",
        "4. Toque não tem hover: o rótulo aparece ao pressionar.",
      ),
      note(
        c,
        "Regra 5",
        "5. Cores forçadas: alças em Highlight, rótulo com borda; o realce vira contorno em vez de faixa.",
      ),
      note(
        c,
        "Regra 6",
        "6. O texto é o do painel de propriedades (Largura, Rotação, Padding superior, Gap), traduzido.",
      ),
      note(
        c,
        "Regra 7",
        "7. Fora do escopo: não há alça de borda nem de raio hoje, e este item não cria nenhuma.",
      ),
    ],
    680,
  );
  return col(
    `PAP-A-121 · alças · ${c.suffix}`,
    { gap: 28, pad: 32, fill: c.bg, radius: 16 },
    [
      col("Cabeçalho", { gap: 6 }, [
        T(
          "Cabeçalho · título",
          "PAP-A-121 · alças mostram o que mudam antes do arrasto",
          { fontSize: 20, fontWeight: 700, color: c.ink },
        ),
        T(
          "Cabeçalho · texto",
          "Cada tipo de alça ganha forma e cursor próprios. No hover, a parte que vai mudar acende e um rótulo diz a propriedade e o valor atual.",
          { width: 1060, fontSize: 13, lineHeight: 1.45, color: c.muted },
        ),
      ]),
      row("Topo", { gap: 24, align: "start" }, [today, legend]),
      T("Hover · título", "No hover", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      row("Hover linha 1", { gap: 24, align: "start" }, hovers.slice(0, 3)),
      row("Hover linha 2", { gap: 24, align: "start" }, hovers.slice(3)),
      rules,
    ],
  );
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "PAP-A-121 · Alças",
  ["dark", "light"].map((key) => ({
    tree: board(THEMES[key]),
    label: `PAP-A-121 ${THEMES[key].suffix}`,
    suffix: THEMES[key].suffix,
  })),
);
console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    "PAP-A-121",
    roots,
    (r) => `pap-a-121-alcas-${r.suffix}.png`,
  );
console.log(JSON.stringify({ pageId, roots }));
await close();
