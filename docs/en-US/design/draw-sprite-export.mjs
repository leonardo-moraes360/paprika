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

const TICKET = "PAP-A-112";
const PAGE = "PAP-A-112 · Exportar sprite";
const guidePath = process.env.PAPRIKA_GUIDE_EXPORT;
const args = boardArgs(
  "PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-sprite-export.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
if (!guidePath) {
  console.error(
    "PAPRIKA_GUIDE_EXPORT é obrigatório (export do guia .paprika.json)",
  );
  process.exit(2);
}

const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
const KEYS = ["io-imagem", "select", "item", "numero", "checkbox", "botao"];
const compId = (dark, key) =>
  key === "botao"
    ? `lib-${dark ? "d" : "l"}-botao`
    : `${dark ? "p7d" : "p7l"}-${key}`;
for (const key of KEYS)
  for (const dark of [true, false])
    if (!guide[compId(dark, key)])
      throw new Error(`o export do guia não tem ${compId(dark, key)}`);

const propsOf = (key) => guide[compId(true, key)].componentProps ?? [];
const firstProp = (key, type) =>
  propsOf(key).find((p) => p.type === type)?.name;
function checkboxProps(text, checked) {
  const out = {};
  const label = firstProp("checkbox", "text");
  const on =
    propsOf("checkbox").find(
      (p) => p.type === "boolean" && /marc|check|ativ|on/i.test(p.name),
    )?.name ?? firstProp("checkbox", "boolean");
  if (label) out[label] = text;
  if (on) out[on] = checked;
  else {
    const state = propsOf("checkbox").find(
      (p) => p.type === "variant" && p.options?.includes("marcado"),
    );
    if (state) out[state.name] = checked ? "marcado" : "desmarcado";
  }
  return out;
}
function buttonProps(text) {
  const out = {};
  const label =
    propsOf("botao").find(
      (p) => p.type === "text" && /rot|label|text/i.test(p.name),
    )?.name ?? firstProp("botao", "text");
  const style = propsOf("botao").find(
    (p) => p.type === "variant" && /estilo|style|tipo/i.test(p.name),
  );
  if (label) out[label] = text;
  const primary =
    style?.options?.find((o) => /prim/i.test(o) && !/peq|small/i.test(o)) ??
    style?.options?.find((o) => /prim/i.test(o));
  if (style && primary) out[style.name] = primary;
  return out;
}

const { call, close } = await connectBoard(
  "sprite-export",
  args.url,
  args.workspace,
);

const THEMES = {
  dark: {
    suffix: "escuro",
    bg: "#141827",
    tile: "#1E2336",
    line: "#2C3350",
    ink: "#EEF0F7",
    muted: "#9AA3BF",
    sel: "#4CC7D8",
    shadow: "rgba(0,0,0,0.45)",
    check: "#2C3350",
  },
  light: {
    suffix: "claro",
    bg: "#FBF4E6",
    tile: "#FFFFFF",
    line: "#EADFC9",
    ink: "#2A1A14",
    muted: "#6B5A50",
    sel: "#177A87",
    shadow: "rgba(42,26,20,0.16)",
    check: "#EADFC9",
  },
};

const inst = (c, key, name, props) => ({
  type: "frame",
  name,
  instanceOf: compId(c.suffix !== "claro", key),
  ...(props ? { propValues: props } : {}),
});
const label = (c, name, text) =>
  T(name, text, { fontSize: 12, fontWeight: 600, color: c.muted });
const note = (c, name, text) =>
  T(name, text, {
    width: "fill",
    fontSize: 12,
    lineHeight: 1.45,
    color: c.muted,
  });
const field = (c, name, text, value) =>
  col(name, { w: "fill", gap: 6 }, [
    label(c, `${name} · rótulo`, text),
    inst(c, "select", `${name} · campo`, { valor: value }),
  ]);
const number = (c, name, text, prefixo, valor, unidade) =>
  col(name, { w: "fill", gap: 6 }, [
    label(c, `${name} · rótulo`, text),
    inst(c, "numero", `${name} · campo`, { prefixo, valor, unidade }),
  ]);

function tabs(c) {
  const tab = (text, on) =>
    col(`Abas · ${text}`, { gap: 6 }, [
      T(`Abas · ${text} · rótulo`, text, {
        fontSize: 13,
        fontWeight: on ? 700 : 500,
        color: on ? c.ink : c.muted,
      }),
      {
        type: "rect",
        name: `Abas · ${text} · marca`,
        width: "fill",
        height: 2,
        radius: 1,
        fill: on ? c.sel : "transparent",
      },
    ]);
  return col("Abas", { w: "fill", gap: 0 }, [
    row("Abas · lista", { gap: 20 }, [
      tab("Imagem", true),
      tab("Código", false),
    ]),
    {
      type: "rect",
      name: "Abas · linha",
      width: "fill",
      height: 1,
      fill: c.line,
    },
  ]);
}

function dialog(c, name, body) {
  return col(
    name,
    {
      w: 322,
      gap: 14,
      pad: 20,
      fill: c.tile,
      radius: 12,
      stroke: { color: c.line, width: 1 },
      shadow: { x: 0, y: 12, blur: 32, color: c.shadow },
    },
    [
      T(`${name} · título`, "Exportar", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
        width: "fill",
      }),
      tabs(c),
      field(c, `${name} · O quê`, "O quê", "Seleção · Herói"),
      ...body,
    ],
  );
}

function footer(c, name, file, measure) {
  return col(name, { w: "fill", gap: 10 }, [
    col(`${name} · arquivo`, { w: "fill", gap: 2 }, [
      T(`${name} · arquivo · nome`, file, {
        fontSize: 13,
        fontWeight: 600,
        color: c.ink,
        width: "fill",
      }),
      T(`${name} · arquivo · medida`, measure, {
        fontSize: 12,
        color: c.muted,
        width: "fill",
      }),
    ]),
    inst(c, "botao", `${name} · Exportar`, buttonProps("Exportar")),
  ]);
}

const STATIC = ["PNG", "JPEG", "WebP", "AVIF", "PDF", "SVG"];
const SPRITE = [
  "Folha de sprites (PNG + JSON)",
  "GIF animado",
  "WebP animado",
  "PNG por frame (.zip)",
];

function scenarios(c) {
  return [
    {
      title: "1 · Um frame como imagem",
      text: "Com um sprite selecionado, a aba Imagem ganha o campo Frame (padrão: o frame 1). Os formatos de sempre exportam esse frame com bordas duras; a escala segue o tamanho do nó, como em qualquer nó.",
      node: dialog(c, "Diálogo · frame", [
        field(c, "Frame", "Frame", "3 de 8 · andar"),
        inst(c, "io-imagem", "Exportar imagem · PNG", {
          formato: "png",
          tipo: "raster",
          escala: "2x",
          arquivo: "Heroi-f3@2x.png",
          medida: "256 × 256",
        }),
      ]),
    },
    {
      title: "2 · Formatos de sprite",
      text: "A lista de formatos ganha um grupo só para sprites, depois dos formatos de imagem. Ele some quando a seleção não é um sprite.",
      node: (() => {
        const d = dialog(c, "Diálogo · lista", [
          field(c, "Formato", "Formato", "GIF animado"),
        ]);
        const list = col(
          "Lista de formatos (aberta)",
          {
            w: 280,
            gap: 2,
            pad: 4,
            fill: c.tile,
            radius: 8,
            stroke: { color: c.line, width: 1 },
            shadow: { x: 0, y: 8, blur: 24, color: c.shadow },
          },
          [
            ...STATIC.map((f) =>
              inst(c, "item", `Formato · ${f}`, { rotulo: f, marcado: false }),
            ),
            {
              type: "rect",
              name: "Lista · divisória",
              width: "fill",
              height: 1,
              fill: c.line,
            },
            T("Lista · grupo", "Sprite", {
              fontSize: 12,
              fontWeight: 700,
              color: c.muted,
              letterSpacing: 1,
            }),
            ...SPRITE.map((f) =>
              inst(c, "item", `Formato · ${f}`, {
                rotulo: f,
                marcado: f === "GIF animado",
              }),
            ),
          ],
        );
        return {
          type: "frame",
          name: "Diálogo e lista",
          width: 322,
          height: 640,
          children: [d, { ...list, x: 20, y: 236 }],
        };
      })(),
    },
    {
      title: "3 · Folha de sprites",
      text: "Um PNG com os frames e um JSON com frames, durações e tags (formato Paprika ou Aseprite). Escala em pixels da grade: 1x é 1 célula = 1 px, só inteiros.",
      node: dialog(c, "Diálogo · folha", [
        field(c, "Formato", "Formato", "Folha de sprites (PNG + JSON)"),
        field(c, "Frames", "Frames", "Todos (8)"),
        field(c, "Arranjo", "Arranjo", "Linhas"),
        number(c, "Espaço", "Espaço", "E", "1", "px"),
        field(c, "Escala", "Escala", "1x"),
        field(c, "JSON", "JSON", "Paprika"),
        footer(
          c,
          "Folha · rodapé",
          "Heroi-folha.png + Heroi-folha.json",
          "8 frames · 263 × 32 px",
        ),
      ]),
    },
    {
      title: "4 · GIF ou WebP animado",
      text: "Toca os frames com as durações gravadas. Frames pode ser uma tag, com a direção dela (ida e volta etc.). No GIF, pixel com alfa abaixo de 50% vira transparente.",
      node: dialog(c, "Diálogo · GIF", [
        field(c, "Formato", "Formato", "GIF animado"),
        field(c, "Frames", "Frames", "Tag · andar (1–4, ida e volta)"),
        field(c, "Escala", "Escala", "4x"),
        inst(
          c,
          "checkbox",
          "Repetir",
          checkboxProps("Repetir sem parar", true),
        ),
        footer(
          c,
          "GIF · rodapé",
          "Heroi-andar@4x.gif",
          "6 quadros · 128 × 128 px · 0,6 s",
        ),
      ]),
    },
    {
      title: "5 · PNG por frame",
      text: "Um .zip com um PNG por frame, numerados a partir de 1. Frames e Escala funcionam como na folha.",
      node: dialog(c, "Diálogo · zip", [
        field(c, "Formato", "Formato", "PNG por frame (.zip)"),
        field(c, "Frames", "Frames", "Todos (8)"),
        field(c, "Escala", "Escala", "2x"),
        footer(
          c,
          "Zip · rodapé",
          "Heroi-frames@2x.zip",
          "Heroi-1.png … Heroi-8.png · 64 × 64 px",
        ),
      ]),
    },
  ];
}

function board(c) {
  return col(
    `${PAGE} · ${c.suffix}`,
    { w: "hug", gap: 28, pad: 48, fill: c.bg },
    [
      col("Cabeçalho", { w: 1200, gap: 8 }, [
        T("Cabeçalho · rótulo", `${TICKET} · ${c.suffix}`, {
          fontSize: 12,
          fontWeight: 700,
          color: c.sel,
          letterSpacing: 1,
        }),
        T("Cabeçalho · título", "Exportar um sprite", {
          fontSize: 28,
          fontWeight: 700,
          color: c.ink,
        }),
        note(
          c,
          "Cabeçalho · texto",
          "Sprite Herói 32×32, 8 frames de 100 ms, tag andar (1–4, ida e volta). Só componentes do guia (p.07): Menu dropdown, Item de lista, Campo numérico, Checkbox, Botão e Exportar imagem. A aba Código não muda: HTML, React e SVG levam o frame 1 como PNG embutido com image-rendering: pixelated.",
        ),
      ]),
      row(
        "Cenários",
        { gap: 40, align: "start" },
        scenarios(c).map((s, i) =>
          col(`Cenário ${i + 1}`, { w: 322, gap: 12 }, [
            T(`Cenário ${i + 1} · título`, s.title, {
              fontSize: 14,
              fontWeight: 700,
              color: c.ink,
              width: "fill",
            }),
            note(c, `Cenário ${i + 1} · texto`, s.text),
            s.node,
          ]),
        ),
      ),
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

console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    TICKET,
    roots,
    (r) => `pap-a-112-exportar-sprite-${r.suffix}.png`,
  );
console.log(
  JSON.stringify({
    pageId,
    roots,
    checkbox: propsOf("checkbox"),
    botao: propsOf("botao"),
  }),
);
await close();
