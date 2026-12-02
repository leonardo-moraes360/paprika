#!/usr/bin/env node
import { readFileSync } from "node:fs";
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

const TICKET = "PAP-A-114";
const PAGE = "PAP-A-114 · Editar pixels";
const guidePath = process.env.PAPRIKA_GUIDE_EXPORT;
const args = boardArgs(
  "PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-pixel-edit.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
if (!guidePath) {
  console.error(
    "PAPRIKA_GUIDE_EXPORT é obrigatório (export do guia .paprika.json)",
  );
  process.exit(2);
}

const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
const LIB = [
  "botao",
  "botao-icone-app",
  "pilula",
  "linha-camada",
  "secao",
  "campo-cor",
  "dica",
  "dialogo-alerta",
  "toast-status",
  "tecla",
];
const P7 = ["checkbox", "numero", "botao-icone", "ag-etiqueta"];
const compId = (dark, key) =>
  LIB.includes(key)
    ? `lib-${dark ? "d" : "l"}-${key}`
    : `p7${dark ? "d" : "l"}-${key}`;
for (const key of [...LIB, ...P7])
  for (const dark of [true, false])
    if (!guide[compId(dark, key)])
      throw new Error(`o export do guia não tem ${compId(dark, key)}`);

const { call, close } = await connectBoard(
  "pixel-edit",
  args.url,
  args.workspace,
);

const THEMES = {
  dark: {
    suffix: "escuro",
    dark: true,
    bg: "#141827",
    app: "#1A1F31",
    tile: "#1E2336",
    well: "#10131F",
    line: "#2C3350",
    ink: "#EEF0F7",
    muted: "#9AA3BF",
    sel: "#4CC7D8",
    selSoft: "rgba(76,199,216,0.14)",
    grid: "rgba(238,240,247,0.10)",
    checkA: "#262C44",
    checkB: "#1E2336",
    shadow: "rgba(0,0,0,0.45)",
  },
  light: {
    suffix: "claro",
    dark: false,
    bg: "#FBF4E6",
    app: "#FFFFFF",
    tile: "#FFFFFF",
    well: "#F3EADB",
    line: "#EADFC9",
    ink: "#2A1A14",
    muted: "#6B5A50",
    sel: "#177A87",
    selSoft: "rgba(23,122,135,0.12)",
    grid: "rgba(42,26,20,0.12)",
    checkA: "#EADFC9",
    checkB: "#F8F1E3",
    shadow: "rgba(42,26,20,0.16)",
  },
};

const PALETTE = [
  ["#00000000", "transparente"],
  ["#2A1A14", "contorno"],
  ["#F2C29B", "pele"],
  ["#EE4A35", "páprica"],
  ["#B8321F", "páprica escura"],
  ["#2F6DB5", "azul"],
  ["#1D4777", "azul escuro"],
  ["#FFFFFF", "brilho"],
  ["#5A3A22", "cabelo"],
];

const HERO = [
  "................",
  "......1111......",
  ".....188881.....",
  "....18888881....",
  "....12222221....",
  "....12122121....",
  "....12222221....",
  ".....122221.....",
  "....13333331....",
  "...1337333431...",
  "...1233333321...",
  "....13444431....",
  "....15555551....",
  "....15511551....",
  "....16611661....",
  "....11111111....",
];
const HERO_STEP = [
  ...HERO.slice(0, 12),
  "....15555551....",
  "...1551..1551...",
  "...1661..1661...",
  "...1111..1111...",
];

function runsPath(rows, index) {
  let d = "";
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; ) {
      if (r[x] !== String(index)) {
        x++;
        continue;
      }
      let n = 1;
      while (r[x + n] === String(index)) n++;
      d += `M${x} ${y}h${n}v1h-${n}z`;
      x += n;
    }
  });
  return d;
}

const sprite = (name, rows, scale, extra = {}) => ({
  type: "frame",
  name,
  width: 16 * scale,
  height: 16 * scale,
  ...extra,
  children: PALETTE.slice(1)
    .map(([color, n], i) => ({ d: runsPath(rows, i + 1), color, n }))
    .filter((p) => p.d)
    .map(({ d, color, n }) => ({
      type: "path",
      name: `${name} · ${n}`,
      d,
      viewBox: [0, 0, 16, 16],
      width: 16 * scale,
      height: 16 * scale,
      x: 0,
      y: 0,
      fill: color,
    })),
});

const cellsPath = (cells) =>
  cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");
const lineCells = (x0, y0, x1, y1) => {
  const out = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++)
    out.push([
      Math.round(x0 + ((x1 - x0) * i) / n),
      Math.round(y0 + ((y1 - y0) * i) / n),
    ]);
  return out;
};
const boxCells = (x0, y0, x1, y1, filled) => {
  const out = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (filled || x === x0 || x === x1 || y === y0 || y === y1)
        out.push([x, y]);
  return out;
};
const ICONS = {
  lapis: [
    ...lineCells(12, 2, 4, 10),
    ...lineCells(13, 3, 5, 11),
    ...lineCells(13, 2, 13, 2),
    [3, 12],
    [2, 13],
    [3, 11],
    [4, 12],
  ],
  borracha: [
    ...boxCells(2, 6, 13, 11, false),
    ...boxCells(2, 6, 6, 11, true),
    ...lineCells(2, 13, 13, 13),
  ],
  balde: [
    ...boxCells(3, 5, 10, 13, false),
    ...boxCells(4, 9, 9, 12, true),
    ...lineCells(2, 5, 11, 5),
    [12, 8],
    [12, 9],
    [13, 9],
    [12, 10],
    [13, 10],
  ],
  contaGotas: [
    ...lineCells(3, 12, 9, 6),
    [2, 13],
    ...boxCells(10, 2, 13, 5, true),
    [9, 5],
    [10, 6],
  ],
  linha: lineCells(2, 13, 13, 2),
  retangulo: boxCells(2, 3, 13, 12, false),
  anterior: [
    ...lineCells(3, 3, 3, 12),
    ...lineCells(12, 3, 6, 7),
    ...lineCells(12, 12, 6, 8),
    ...lineCells(12, 3, 12, 12),
  ],
  tocar: [
    ...lineCells(4, 2, 4, 13),
    ...lineCells(5, 3, 11, 7),
    ...lineCells(5, 12, 11, 8),
    ...lineCells(5, 4, 5, 11),
    ...lineCells(6, 4, 6, 11),
    ...lineCells(7, 5, 7, 10),
    ...lineCells(8, 5, 8, 10),
    ...lineCells(9, 6, 9, 9),
    ...lineCells(10, 6, 10, 9),
  ],
  proximo: [
    ...lineCells(12, 3, 12, 12),
    ...lineCells(3, 3, 9, 7),
    ...lineCells(3, 12, 9, 8),
    ...lineCells(3, 3, 3, 12),
  ],
  vegetal: [...boxCells(2, 4, 9, 11, false), ...boxCells(6, 2, 13, 9, false)],
};

const iconPath = (c, name, key, size = 16) => ({
  type: "path",
  name,
  d: cellsPath(ICONS[key]),
  viewBox: [0, 0, 16, 16],
  width: size,
  height: size,
  fill: c.ink,
});

const inst = (c, key, name, props) => ({
  type: "frame",
  name,
  instanceOf: compId(c.dark, key),
  ...(props ? { propValues: props } : {}),
});

const HIDE = [];
function toolButton(c, name, key, on) {
  const id = `px-${c.suffix}-${HIDE.length}`;
  HIDE.push({ id, comp: compId(c.dark, "botao-icone-app") });
  return {
    type: "frame",
    name,
    width: 32,
    height: 32,
    children: [
      {
        ...inst(c, "botao-icone-app", `${name} · botão`, {
          estado: on ? "ativo" : "normal",
        }),
        id,
        x: 0,
        y: 0,
      },
      { ...iconPath(c, `${name} · ícone`, key), x: 8, y: 8 },
    ],
  };
}

const small = (c, name, text, o = {}) =>
  T(name, text, { fontSize: 12, color: c.muted, ...o });
const note = (c, name, text, w = "fill") =>
  T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });
const rule = (c, name, dir = "h") => ({
  type: "rect",
  name,
  width: dir === "h" ? "fill" : 1,
  height: dir === "h" ? 1 : "fill",
  fill: c.line,
});

function gridLines(n, cell) {
  let d = "";
  for (let i = 0; i <= n; i++)
    d += `M${i * cell} 0V${n * cell}M0 ${i * cell}H${n * cell}`;
  return d;
}

function canvas(
  c,
  name,
  {
    frameRows = HERO,
    onion = false,
    scale = 16,
    w = "fill",
    h = 420,
    extra = [],
  } = {},
) {
  const size = 16 * scale;
  const layer = [];
  if (onion)
    layer.push({
      type: "path",
      name: `${name} · frame anterior (papel vegetal)`,
      d: runsPath(
        HERO.map((r) => r.replace(/[^.]/g, "1")),
        1,
      ),
      viewBox: [0, 0, 16, 16],
      width: size,
      height: size,
      x: 0,
      y: 0,
      fill: c.sel,
      opacity: 0.4,
    });
  layer.push({ ...sprite(`${name} · sprite`, frameRows, scale), x: 0, y: 0 });
  layer.push({
    type: "path",
    name: `${name} · grade de pixels`,
    d: gridLines(16, scale),
    width: size,
    height: size,
    x: 0,
    y: 0,
    stroke: { color: c.grid, width: 1 },
  });
  return {
    type: "frame",
    name,
    width: w,
    height: h,
    fill: c.well,
    clip: true,
    layout: {
      mode: "column",
      gap: 0,
      padding: 0,
      align: "center",
      justify: "center",
      wrap: false,
    },
    children: [
      {
        type: "frame",
        name: `${name} · prancheta`,
        width: size,
        height: size,
        fill: c.checkB,
        stroke: { color: c.line, width: 1 },
        children: [...layer, ...extra],
      },
    ],
  };
}

function toolbar(c, active = "lapis") {
  const tools = [
    ["Lápis", "lapis"],
    ["Borracha", "borracha"],
    ["Balde", "balde"],
    ["Conta-gotas", "contaGotas"],
    ["Linha", "linha"],
    ["Retângulo", "retangulo"],
  ];
  return col(
    "Ferramentas",
    { w: 48, h: "fill", gap: 4, pad: 8, fill: c.app },
    tools.map(([n, k]) => toolButton(c, `Ferramenta · ${n}`, k, k === active)),
  );
}

function swatch(c, i, selected) {
  const [color] = PALETTE[i];
  const base = {
    type: "frame",
    name: `Paleta · ${i} · ${PALETTE[i][1]}`,
    width: 26,
    height: 26,
    radius: 5,
    clip: true,
    stroke: selected
      ? { color: c.sel, width: 2 }
      : { color: c.muted, width: 1 },
  };
  if (i === 0)
    return {
      ...base,
      fill: c.checkA,
      children: [
        {
          type: "rect",
          name: "xadrez a",
          width: 13,
          height: 13,
          x: 0,
          y: 0,
          fill: c.checkB,
        },
        {
          type: "rect",
          name: "xadrez b",
          width: 13,
          height: 13,
          x: 13,
          y: 13,
          fill: c.checkB,
        },
      ],
    };
  return { ...base, fill: color };
}

function palettePanel(c, w = 280) {
  const swatches = PALETTE.map((_, i) => swatch(c, i, i === 3));
  return col("Paleta", { w, gap: 12 }, [
    inst(c, "secao", "Paleta · cabeçalho", {
      titulo: "PALETA",
      estilo: "inspector",
      estado: "aberta",
      acoes: true,
    }),
    col("Paleta · corpo", { w: "fill", gap: 12, pad: 12 }, [
      row("Paleta · cores 1", { gap: 6 }, swatches.slice(0, 7)),
      row("Paleta · cores 2", { gap: 6 }, [
        ...swatches.slice(7),
        { ...inst(c, "botao-icone", "Paleta · adicionar cor") },
      ]),
      row("Paleta · primária e secundária", { gap: 12, w: "fill" }, [
        {
          type: "frame",
          name: "Primária e secundária",
          width: 40,
          height: 40,
          children: [
            {
              type: "rect",
              name: "Secundária",
              width: 26,
              height: 26,
              x: 14,
              y: 14,
              radius: 5,
              fill: PALETTE[1][0],
              stroke: { color: c.line, width: 1 },
            },
            {
              type: "rect",
              name: "Primária",
              width: 26,
              height: 26,
              x: 0,
              y: 0,
              radius: 5,
              fill: PALETTE[3][0],
              stroke: { color: c.tile, width: 2 },
            },
          ],
        },
        col("Primária · texto", { w: "fill", gap: 2 }, [
          T("Primária · nome", "3 · páprica", {
            fontSize: 13,
            fontWeight: 600,
            color: c.ink,
          }),
          small(
            c,
            "Primária · dica",
            "Clique pinta com a primária, botão direito com a secundária; X troca as duas.",
            { width: "fill", lineHeight: 1.4 },
          ),
        ]),
      ]),
      inst(c, "campo-cor", "Paleta · cor da entrada", { valor: "#EE4A35" }),
      note(
        c,
        "Paleta · nota",
        "Mudar a cor de uma entrada repinta todos os pixels que usam esse índice, em todos os frames.",
      ),
    ]),
  ]);
}

const FRAMES = 6;
const CELLS = {
  Contorno: [1, 1, 1, 1, 0, 0],
  Roupa: [1, "l", 1, "l", 1, 1],
  Base: [1, 1, 1, 1, 1, 1],
};

function frameCell(c, layerName, f, kind, current) {
  const children = [];
  if (kind === 1)
    children.push({
      type: "ellipse",
      name: "cel",
      width: 8,
      height: 8,
      x: 10,
      y: 10,
      fill: c.ink,
    });
  if (kind === "l")
    children.push(
      {
        type: "rect",
        name: "link",
        width: 12,
        height: 2,
        x: 0,
        y: 13,
        fill: c.muted,
      },
      {
        type: "ellipse",
        name: "cel com link",
        width: 8,
        height: 8,
        x: 10,
        y: 10,
        stroke: { color: c.ink, width: 2 },
      },
    );
  return {
    type: "frame",
    name: `${layerName} · frame ${f + 1}`,
    width: 28,
    height: 28,
    fill: current ? c.selSoft : "transparent",
    stroke: { color: c.line, width: 1 },
    children,
  };
}

function timeline(c, current = 2, w = "fill") {
  const head = row("Linha do tempo · frames", { gap: 0 }, [
    { type: "frame", name: "Linha do tempo · canto", width: 180, height: 40 },
    ...Array.from({ length: FRAMES }, (_, f) =>
      col(`Frame ${f + 1}`, { w: 28, gap: 0, align: "center" }, [
        T(`Frame ${f + 1} · número`, String(f + 1), {
          fontSize: 12,
          fontWeight: f === current ? 700 : 500,
          color: f === current ? c.sel : c.ink,
        }),
        T(`Frame ${f + 1} · duração`, f === 3 ? "200" : "100", {
          fontSize: 12,
          color: c.muted,
        }),
      ]),
    ),
    small(c, "Linha do tempo · unidade", "ms"),
  ]);
  const tagRow = row("Linha do tempo · tags", { gap: 0 }, [
    { type: "frame", name: "Tags · canto", width: 180, height: 20 },
    {
      type: "frame",
      name: "Tag · andar",
      width: 28 * 4,
      height: 20,
      radius: 4,
      fill: c.selSoft,
      stroke: { color: c.sel, width: 1 },
      layout: {
        mode: "row",
        gap: 4,
        padding: [0, 6],
        align: "center",
        justify: "start",
        wrap: false,
      },
      children: [
        T("Tag · andar · nome", "andar ↔", {
          fontSize: 12,
          fontWeight: 600,
          color: c.sel,
        }),
      ],
    },
  ]);
  const layerRows = Object.entries(CELLS).map(([name, cells]) =>
    row(`Camada ${name}`, { gap: 0 }, [
      col(`Camada ${name} · rótulo`, { w: 180, h: 28 }, [
        inst(c, "linha-camada", `Camada ${name} · linha`, {
          nome: name,
          estado:
            name === "Roupa"
              ? "selecionada"
              : name === "Contorno"
                ? "travada"
                : "normal",
        }),
      ]),
      ...cells.map((k, f) =>
        frameCell(c, `Camada ${name}`, f, k, f === current),
      ),
    ]),
  );
  const controls = row("Reprodução", { gap: 6 }, [
    toolButton(c, "Reprodução · frame anterior", "anterior", false),
    toolButton(c, "Reprodução · tocar", "tocar", false),
    toolButton(c, "Reprodução · próximo frame", "proximo", false),
    toolButton(c, "Reprodução · papel vegetal", "vegetal", true),
    rule(c, "Reprodução · divisória", "v"),
    inst(c, "numero", "Reprodução · duração", {
      prefixo: "D",
      valor: "100 ms",
      unidade: "",
    }),
    inst(c, "checkbox", "Reprodução · repetir", {
      rotulo: "Repetir",
      estado: "marcado",
    }),
  ]);
  return col("Linha do tempo", { w, gap: 8, pad: 12, fill: c.app }, [
    controls,
    rule(c, "Linha do tempo · topo"),
    tagRow,
    head,
    ...layerRows,
  ]);
}

function topBar(c) {
  return row("Barra do modo", { w: "fill", gap: 12, pad: 10, fill: c.app }, [
    T("Barra · título", "Editando pixels", {
      fontSize: 14,
      fontWeight: 700,
      color: c.ink,
    }),
    inst(c, "pilula", "Barra · sprite", {
      texto: "Herói · 16×16 · indexado · 9 cores",
      icone: false,
    }),
    inst(c, "numero", "Barra · tamanho do pincel", {
      prefixo: "T",
      valor: "1",
      unidade: "px",
    }),
    inst(c, "checkbox", "Barra · grade", {
      rotulo: "Grade de pixels",
      estado: "marcado",
    }),
    inst(c, "checkbox", "Barra · papel vegetal", {
      rotulo: "Papel vegetal",
      estado: "marcado",
    }),
    { type: "frame", name: "Barra · espaço", width: "fill", height: 1 },
    small(c, "Barra · zoom", "1600%"),
    inst(c, "botao", "Barra · concluir", {
      rotulo: "Concluir",
      estilo: "secundario-pequeno",
    }),
  ]);
}

function editor(c) {
  return col(
    "Editor de pixels",
    {
      w: 1240,
      gap: 0,
      fill: c.tile,
      radius: 12,
      clip: true,
      stroke: { color: c.line, width: 1 },
    },
    [
      topBar(c),
      rule(c, "Editor · linha 1"),
      row("Editor · corpo", { w: "fill", h: 460, gap: 0, align: "start" }, [
        toolbar(c),
        rule(c, "Editor · linha 2", "v"),
        canvas(c, "Canvas", {
          onion: true,
          frameRows: [...HERO_STEP.slice(1), "................"],
          scale: 22,
          h: "fill",
        }),
        rule(c, "Editor · linha 3", "v"),
        col("Painel", { w: 304, h: "fill", gap: 0, fill: c.app }, [
          palettePanel(c, 304),
        ]),
      ]),
      rule(c, "Editor · linha 4"),
      timeline(c),
    ],
  );
}

function scenarioCard(c, i, title, text, node, w = 360) {
  return col(`Cenário ${i}`, { w, gap: 12 }, [
    T(`Cenário ${i} · título`, title, {
      fontSize: 14,
      fontWeight: 700,
      color: c.ink,
      width: "fill",
    }),
    note(c, `Cenário ${i} · texto`, text),
    node,
  ]);
}

function strokeDemo(c) {
  const stroke = lineCells(4, 10, 11, 10).map(([x, y]) => ({
    type: "rect",
    name: `traço ${x},${y}`,
    width: 12,
    height: 12,
    x: x * 12,
    y: y * 12,
    fill: PALETTE[5][0],
  }));
  return col(
    "Traço",
    {
      w: "fill",
      gap: 10,
      pad: 14,
      fill: c.tile,
      radius: 10,
      stroke: { color: c.line, width: 1 },
    },
    [
      canvas(c, "Traço · canvas", {
        frameRows: HERO,
        scale: 12,
        h: 220,
        extra: stroke,
      }),
      row("Traço · rodapé", { gap: 8 }, [
        inst(c, "tecla", "Traço · Ctrl", { texto: "Ctrl" }),
        inst(c, "tecla", "Traço · Z", { texto: "Z" }),
        small(c, "Traço · desfaz", "desfaz o traço inteiro"),
      ]),
    ],
  );
}

function eyedropperDemo(c) {
  return col(
    "Conta-gotas",
    {
      w: "fill",
      gap: 10,
      pad: 14,
      fill: c.tile,
      radius: 10,
      stroke: { color: c.line, width: 1 },
    },
    [
      row("Conta-gotas · ferramentas", { gap: 10 }, [
        col("Conta-gotas · barra", { gap: 4 }, [
          toolButton(c, "Conta-gotas · lápis", "lapis", false),
          toolButton(c, "Conta-gotas · ativo", "contaGotas", true),
        ]),
        inst(c, "dica", "Conta-gotas · dica", {
          texto: "Conta-gotas · I (Alt no lápis)",
          seta: "esquerda",
        }),
      ]),
      note(
        c,
        "Conta-gotas · nota",
        "Pega o índice da paleta do pixel sob o cursor, na camada atual (Shift: no composto). Pixel transparente escolhe o índice 0.",
      ),
    ],
  );
}

function linkedDemo(c) {
  return inst(c, "dialogo-alerta", "Cel com link · diálogo", {
    status: "info",
    titulo: "Este cel repete o frame 1",
    corpo:
      "Pintar no frame 2 separa o cel: ele ganha uma cópia dos pixels do frame 1 e deixa de acompanhar as mudanças dele.",
    cancelar: true,
  });
}

function lockedDemo(c) {
  return col("Travada", { w: "fill", gap: 10 }, [
    inst(c, "toast-status", "Travada · aviso", {
      status: "aviso",
      titulo: "Contorno está travada",
      descricao: "Destrave a camada na linha do tempo para pintar nela.",
      comDescricao: true,
      fechar: true,
    }),
    inst(c, "ag-etiqueta", "Agente pintando", {
      estado: "escrevendo",
      nome: "Claude",
      ferramenta: "paint_pixels",
    }),
    note(
      c,
      "Travada · agente",
      "Traços de um agente (paint_pixels) aparecem ao vivo no editor aberto, com a etiqueta dele no canto da prancheta. Ctrl+Z desfaz só os seus traços.",
    ),
  ]);
}

function shortcuts(c) {
  const item = (keys, text) =>
    row(`Atalho · ${text}`, { gap: 6 }, [
      ...keys.map((k, i) =>
        inst(c, "tecla", `Atalho · ${text} · ${i}`, { texto: k }),
      ),
      small(c, `Atalho · ${text} · texto`, text),
    ]);
  return col(
    "Atalhos",
    {
      w: "fill",
      gap: 8,
      pad: 14,
      fill: c.tile,
      radius: 10,
      stroke: { color: c.line, width: 1 },
    },
    [
      item(["B"], "lápis"),
      item(["E"], "borracha"),
      item(["G"], "balde"),
      item(["I"], "conta-gotas"),
      item(["L"], "linha (Shift: 45°)"),
      item(["U"], "retângulo (Shift: quadrado)"),
      item([","], "frame anterior"),
      item(["."], "próximo frame"),
      item(["Enter"], "tocar / pausar"),
      item(["Esc"], "sair do modo"),
    ],
  );
}

function board(c) {
  return col(
    `${PAGE} · ${c.suffix}`,
    { w: "hug", gap: 32, pad: 48, fill: c.bg },
    [
      col("Cabeçalho", { w: 1240, gap: 8 }, [
        T("Cabeçalho · rótulo", `${TICKET} · ${c.suffix}`, {
          fontSize: 12,
          fontWeight: 700,
          color: c.sel,
          letterSpacing: 1,
        }),
        T("Cabeçalho · título", "Editar pixels de um sprite", {
          fontSize: 28,
          fontWeight: 700,
          color: c.ink,
        }),
        note(
          c,
          "Cabeçalho · texto",
          "Duplo clique num sprite (ou Enter com ele selecionado) abre o modo de edição no próprio canvas; Esc ou Concluir sai. Ferramentas à esquerda, paleta no lugar do inspector, linha do tempo embaixo (camadas × frames, durações, tags, reprodução, papel vegetal). Cada traço vira uma op paint, um passo de desfazer. Sprite Herói 16×16, 9 cores, 6 frames, tag andar (1–4, ida e volta), frame 3 aberto com o papel vegetal mostrando o frame 2. Só componentes do guia (p.07).",
        ),
      ]),
      editor(c),
      col("Cenários", { w: 1240, gap: 32 }, [
        row("Cenários · 1", { gap: 32, align: "start" }, [
          scenarioCard(
            c,
            1,
            "1 · Um traço = um passo",
            "Pintar com o lápis arrastando grava uma op paint com só os pixels que mudaram quando o botão solta. Linha e retângulo mostram a prévia e gravam ao soltar.",
            strokeDemo(c),
            300,
          ),
          scenarioCard(
            c,
            2,
            "2 · Conta-gotas",
            "Ferramenta própria e atalho dentro do lápis.",
            eyedropperDemo(c),
            300,
          ),
          scenarioCard(
            c,
            5,
            "5 · Atalhos",
            "Iguais aos do Aseprite onde existem.",
            shortcuts(c),
            240,
          ),
        ]),
        row("Cenários · 2", { gap: 32, align: "start" }, [
          scenarioCard(
            c,
            3,
            "3 · Cel com link",
            "Frames que repetem outro (link) pedem confirmação antes de separar.",
            linkedDemo(c),
            440,
          ),
          scenarioCard(
            c,
            4,
            "4 · Camada travada e agentes",
            "Pintar numa camada travada não faz nada e avisa uma vez.",
            lockedDemo(c),
            360,
          ),
        ]),
      ]),
    ],
  );
}

const { pageId, roots } = await redrawBoardPage(
  call,
  PAGE,
  Object.values(THEMES).map((c) => ({
    tree: board(c),
    label: `${TICKET} ${c.suffix}`,
    suffix: c.suffix,
  })),
);

const hidden = [];
for (const h of HIDE) {
  try {
    let ids = [h.id];
    let target;
    for (let depth = 0; depth < 4 && ids.length && !target; depth++) {
      const nodes = (await call("get_nodes", { ids })).structuredContent.nodes;
      target = nodes.find((n) => n.sourceId === `${h.comp}--icone`);
      ids = nodes.flatMap((n) => n.children ?? []);
    }
    if (!target) throw new Error("cópia do ícone não encontrada");
    await call("update_nodes", {
      updates: [{ id: target.id, props: { visible: false } }],
    });
    hidden.push(h.id);
  } catch (e) {
    console.error(`ícone do botão ${h.id}: ${String(e).slice(0, 200)}`);
  }
}

console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    TICKET,
    roots,
    (r) => `pap-a-114-editar-pixels-${r.suffix}.png`,
  );
console.log(
  JSON.stringify({
    pageId,
    roots,
    hiddenIcons: hidden.length,
    buttons: HIDE.length,
  }),
);
await close();
