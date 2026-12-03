import { col, row, T } from "./board-mcp.mjs";

export const THEMES = {
  dark: {
    suffix: "escuro",
    lib: "lib-d",
    bg: "#141827",
    tile: "#1E2336",
    canvas: "#10131F",
    panel: "#1E2336",
    surface: "#272D45",
    line: "#2C3350",
    ink: "#EEF0F7",
    muted: "#9AA3BF",
    select: "#4CC7D8",
    onSelect: "#141827",
    selectSoft: "#274456",
    node: "#272D45",
    kid: "#3A4262",
    shadow: "rgba(0,0,0,0.45)",
  },
  light: {
    suffix: "claro",
    lib: "lib-l",
    bg: "#FBF4E6",
    tile: "#FFFFFF",
    canvas: "#F3EBDC",
    panel: "#FFFFFF",
    surface: "#F6EEDF",
    line: "#EADFC9",
    ink: "#2A1A14",
    muted: "#6B5A50",
    select: "#1FA3B5",
    onSelect: "#2A1A14",
    selectSoft: "#E0F2F5",
    node: "#FFFFFF",
    kid: "#EADFC9",
    shadow: "rgba(42,26,20,0.16)",
  },
};

export const note = (c, name, text, w = "fill") =>
  T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });
export const kbd = (c, name, text) =>
  row(
    name,
    {
      h: 20,
      pad: [0, 6, 0, 6],
      radius: 4,
      fill: c.surface,
      stroke: { color: c.line, width: 1 },
    },
    [
      T(`${name} · texto`, text, {
        fontSize: 12,
        fontWeight: 600,
        color: c.muted,
      }),
    ],
  );
export const chevron = (c, name, open) => ({
  type: "path",
  name,
  width: 12,
  height: 12,
  viewBox: [0, 0, 24, 24],
  d: open ? "M6 9 L12 15 L18 9" : "M9 6 L15 12 L9 18",
  stroke: { color: c.muted, width: 2 },
});
export const section = (c, name, title) =>
  row(name, { w: "fill", h: 36, gap: 6, pad: [0, 10, 0, 10] }, [
    chevron(c, `${name} · seta`, true),
    T(`${name} · título`, title, {
      fontSize: 12,
      fontWeight: 700,
      color: c.muted,
      letterSpacing: 0.6,
    }),
  ]);
export const STATUS = {
  sucesso: "#3FB27F",
  aviso: "#E0A43B",
  perigo: "#E05A4F",
};

export function card(c, name, title, text, body, w = 360) {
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

export function menuItem(c, name, label, keys = [], hot = false) {
  return row(
    name,
    {
      w: "fill",
      h: 30,
      gap: 8,
      pad: [0, 8, 0, 10],
      radius: 6,
      ...(hot ? { fill: c.selectSoft } : {}),
    },
    [
      T(`${name} · rótulo`, label, {
        width: "fill",
        fontSize: 13,
        fontWeight: hot ? 600 : 400,
        color: c.ink,
      }),
      ...keys.map((k, i) => kbd(c, `${name} · tecla ${i + 1}`, k)),
    ],
  );
}
export const sep = (c, name) => ({
  type: "rect",
  name,
  width: "fill",
  height: 1,
  fill: c.line,
});
export const menu = (c, name, items, w = 236) =>
  col(
    name,
    {
      w,
      gap: 2,
      pad: 6,
      fill: c.panel,
      radius: 10,
      stroke: { color: c.line, width: 1 },
      shadow: { x: 0, y: 8, blur: 24, color: c.shadow },
    },
    items,
  );

export function stage(c, name, kids, w = 320, h = 200) {
  return {
    type: "frame",
    name,
    width: w,
    height: h,
    radius: 8,
    fill: c.canvas,
    clip: true,
    children: kids,
  };
}
export function selectedCard(c, name, x, y, label = "Card · plano Pro") {
  return [
    T(`${name} · etiqueta`, label, {
      x,
      y: y - 18,
      fontSize: 12,
      fontWeight: 600,
      color: c.select,
    }),
    {
      type: "rect",
      name: `${name} · nó`,
      x,
      y,
      width: 120,
      height: 84,
      radius: 6,
      fill: c.node,
      stroke: { color: c.select, width: 1.5 },
    },
    {
      type: "rect",
      name: `${name} · faixa`,
      x: x + 12,
      y: y + 14,
      width: 60,
      height: 8,
      radius: 4,
      fill: c.kid,
    },
    {
      type: "rect",
      name: `${name} · faixa 2`,
      x: x + 12,
      y: y + 30,
      width: 90,
      height: 8,
      radius: 4,
      fill: c.kid,
    },
    {
      type: "rect",
      name: `${name} · botão`,
      x: x + 12,
      y: y + 56,
      width: 96,
      height: 16,
      radius: 4,
      fill: c.select,
    },
  ];
}
export const toast = (c, name, status, titulo, descricao) =>
  row(
    name,
    {
      w: "fill",
      gap: 10,
      pad: 12,
      radius: 10,
      fill: c.panel,
      stroke: { color: c.line, width: 1 },
      align: "start",
      shadow: { x: 0, y: 6, blur: 18, color: c.shadow },
    },
    [
      {
        type: "rect",
        name: `${name} · barra`,
        width: 4,
        height: 40,
        radius: 2,
        fill: STATUS[status],
      },
      col(`${name} · textos`, { w: "fill", gap: 4 }, [
        T(`${name} · título`, titulo, {
          width: "fill",
          fontSize: 13,
          fontWeight: 700,
          color: c.ink,
        }),
        T(`${name} · descrição`, descricao, {
          width: "fill",
          fontSize: 12,
          lineHeight: 1.4,
          color: c.muted,
        }),
      ]),
    ],
  );
export const layerRow = (
  c,
  name,
  nome,
  estado = "normal",
  nivel = "0",
  seta = "nenhuma",
) =>
  row(
    name,
    {
      w: "fill",
      h: 28,
      gap: 6,
      pad: [0, 8, 0, 10 + Number(nivel) * 14],
      radius: 6,
      ...(estado === "selecionada" ? { fill: c.selectSoft } : {}),
    },
    [
      seta === "nenhuma"
        ? {
            type: "rect",
            name: `${name} · vão`,
            width: 12,
            height: 12,
            fill: "rgba(0,0,0,0)",
          }
        : chevron(c, `${name} · seta`, seta === "aberta"),
      T(`${name} · nome`, nome, {
        fontSize: 13,
        fontWeight: estado === "selecionada" ? 600 : 400,
        color: c.ink,
      }),
    ],
  );
