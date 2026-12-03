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
  "draw-copy-link.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
const { call, close } = await connectBoard(
  "copy-link",
  args.url,
  args.workspace,
);

const THEMES = {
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

const note = (c, name, text, w = "fill") =>
  T(name, text, { width: w, fontSize: 12, lineHeight: 1.45, color: c.muted });
const kbd = (c, name, text) =>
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
const chevron = (c, name, open) => ({
  type: "path",
  name,
  width: 12,
  height: 12,
  viewBox: [0, 0, 24, 24],
  d: open ? "M6 9 L12 15 L18 9" : "M9 6 L15 12 L9 18",
  stroke: { color: c.muted, width: 2 },
});
const section = (c, name, title) =>
  row(name, { w: "fill", h: 36, gap: 6, pad: [0, 10, 0, 10] }, [
    chevron(c, `${name} · seta`, true),
    T(`${name} · título`, title, {
      fontSize: 12,
      fontWeight: 700,
      color: c.muted,
      letterSpacing: 0.6,
    }),
  ]);
const STATUS = { sucesso: "#3FB27F", aviso: "#E0A43B", perigo: "#E05A4F" };

function card(c, name, title, text, body, w = 360) {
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

function menuItem(c, name, label, keys = [], hot = false) {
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
const sep = (c, name) => ({
  type: "rect",
  name,
  width: "fill",
  height: 1,
  fill: c.line,
});
const menu = (c, name, items, w = 236) =>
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

function stage(c, name, kids, w = 320, h = 200) {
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
function selectedCard(c, name, x, y, label = "Card · plano Pro") {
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
const toast = (c, name, status, titulo, descricao) =>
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
const layerRow = (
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

function board(c) {
  const where = row("Onde copiar", { gap: 24, align: "start" }, [
    card(
      c,
      "No canvas",
      "No canvas",
      "Botão direito sobre a seleção. O item fica logo abaixo de Centralizar.",
      [
        {
          type: "frame",
          name: "No canvas · cena",
          width: 320,
          height: 250,
          clip: false,
          children: [
            stage(
              c,
              "No canvas · palco",
              selectedCard(c, "No canvas · card", 30, 40),
              320,
              250,
            ),
            {
              ...menu(
                c,
                "No canvas · menu",
                [
                  menuItem(c, "Menu canvas · camada 1", "Card · plano Pro"),
                  menuItem(c, "Menu canvas · camada 2", "Preço"),
                  sep(c, "Menu canvas · divisor"),
                  menuItem(c, "Menu canvas · centralizar", "Centralizar", [
                    "Alt",
                    "C",
                  ]),
                  menuItem(
                    c,
                    "Menu canvas · copiar link",
                    "Copiar link",
                    ["Alt", "L"],
                    true,
                  ),
                ],
                210,
              ),
              x: 104,
              y: 70,
            },
          ],
        },
      ],
    ),
    card(
      c,
      "Nas camadas",
      "No painel de camadas",
      "O menu da linha ganha Copiar link. Com várias camadas marcadas, o link seleciona todas.",
      [
        col(
          "Camadas · painel",
          {
            w: "fill",
            gap: 0,
            fill: c.panel,
            radius: 10,
            stroke: { color: c.line, width: 1 },
            pad: [0, 0, 8, 0],
          },
          [
            section(c, "Camadas · seção", "CAMADAS"),
            layerRow(
              c,
              "Camadas · checkout",
              "Checkout",
              "normal",
              "0",
              "aberta",
            ),
            layerRow(
              c,
              "Camadas · card",
              "Card · plano Pro",
              "selecionada",
              "1",
              "fechada",
            ),
            layerRow(c, "Camadas · preço", "Preço", "normal", "1"),
          ],
        ),
        menu(
          c,
          "Camadas · menu",
          [
            menuItem(c, "Menu camadas · renomear", "Renomear", ["F2"]),
            menuItem(c, "Menu camadas · ocultar", "Ocultar", [
              "Ctrl",
              "Shift",
              "H",
            ]),
            menuItem(c, "Menu camadas · travar", "Travar", [
              "Ctrl",
              "Shift",
              "L",
            ]),
            sep(c, "Menu camadas · divisor"),
            menuItem(
              c,
              "Menu camadas · copiar link",
              "Copiar link",
              ["Alt", "L"],
              true,
            ),
          ],
          "fill",
        ),
      ],
    ),
    card(
      c,
      "Nas páginas",
      "No painel de páginas",
      "Copiar link da página abre a página sem selecionar nada.",
      [
        col(
          "Páginas · painel",
          {
            w: "fill",
            gap: 0,
            fill: c.panel,
            radius: 10,
            stroke: { color: c.line, width: 1 },
            pad: [0, 0, 8, 0],
          },
          [
            section(c, "Páginas · seção", "PÁGINAS"),
            layerRow(c, "Páginas · checkout", "Checkout", "selecionada"),
            layerRow(c, "Páginas · onboarding", "Onboarding"),
          ],
        ),
        menu(
          c,
          "Páginas · menu",
          [
            menuItem(c, "Menu páginas · renomear", "Renomear", ["F2"]),
            menuItem(c, "Menu páginas · duplicar", "Duplicar"),
            sep(c, "Menu páginas · divisor"),
            menuItem(
              c,
              "Menu páginas · copiar link",
              "Copiar link da página",
              [],
              true,
            ),
          ],
          "fill",
        ),
      ],
    ),
  ]);
  const copied = row("Depois de copiar", { gap: 24, align: "start" }, [
    card(
      c,
      "Copiado",
      "Link copiado",
      "Um aviso curto confirma e mostra o começo do link. O endereço é o mesmo que está no navegador.",
      [
        toast(
          c,
          "Copiado · aviso",
          "sucesso",
          "Link copiado",
          "127.0.0.1:4777/w/a4dsy2qnvp?page=…&node=k2p9x7",
        ),
      ],
    ),
    card(
      c,
      "Formato",
      "Formato do link",
      "Um nó, vários ou só a página. O link nunca troca o workspace ativo do servidor: só abre a vista desta aba.",
      [
        col(
          "Formato · exemplos",
          { w: "fill", gap: 6, pad: 12, fill: c.surface, radius: 8 },
          [
            T("Formato · 1", "/w/<workspace>?page=<página>&node=<id>", {
              fontFamily: "JetBrains Mono",
              fontSize: 12,
              color: c.ink,
            }),
            T("Formato · 2", "/w/<workspace>?page=<página>&node=<id>,<id>", {
              fontFamily: "JetBrains Mono",
              fontSize: 12,
              color: c.ink,
            }),
            T("Formato · 3", "/w/<workspace>?page=<página>", {
              fontFamily: "JetBrains Mono",
              fontSize: 12,
              color: c.ink,
            }),
          ],
        ),
      ],
      460,
    ),
  ]);
  const open = row("Abrir o link", { gap: 24, align: "start" }, [
    card(
      c,
      "Abre",
      "Abre no elemento",
      "Troca para a página, seleciona o nó e centraliza a vista nele, com o zoom atual (ou o que caiba, se ele não couber).",
      [
        stage(c, "Abre · palco", [
          ...selectedCard(c, "Abre · card", 100, 58),
          T("Abre · medida", "120 × 84", {
            x: 136,
            y: 150,
            fontSize: 12,
            fontWeight: 600,
            color: c.select,
          }),
        ]),
      ],
    ),
    card(
      c,
      "Apagado",
      "O elemento não existe mais",
      "Abre a página dele e avisa. Se a página também sumiu, abre a primeira.",
      [
        toast(
          c,
          "Apagado · aviso",
          "aviso",
          "Card · plano Pro não existe mais",
          "Abrimos a página Checkout, onde ele estava.",
        ),
      ],
    ),
    card(
      c,
      "Sem workspace",
      "O workspace não está aqui",
      "Quem recebe o link sem ter o workspace (outro Paprika ou fora do time) volta para a visão geral com o motivo.",
      [
        toast(
          c,
          "Sem workspace · aviso",
          "perigo",
          "Este workspace não está neste Paprika",
          "No modo time, peça um convite a quem mandou o link.",
        ),
      ],
    ),
  ]);
  const pin = row("No pino", { gap: 24, align: "start" }, [
    card(
      c,
      "Pino",
      "Colado num pino",
      "Um link do mesmo workspace vira uma etiqueta com o nome do nó. Clicar nela leva até ele.",
      [
        col(
          "Pino · cartão",
          {
            w: "fill",
            gap: 8,
            pad: 14,
            fill: c.panel,
            radius: 10,
            stroke: { color: c.line, width: 1 },
          },
          [
            row("Pino · autor", { gap: 8 }, [
              {
                type: "ellipse",
                name: "Pino · avatar",
                width: 20,
                height: 20,
                fill: c.select,
              },
              T("Pino · nome", "Leonardo · agora", {
                fontSize: 12,
                fontWeight: 600,
                color: c.ink,
              }),
            ]),
            row("Pino · texto", { w: "fill", gap: 6 }, [
              T("Pino · texto 1", "Use o mesmo espaçamento de", {
                fontSize: 13,
                color: c.ink,
              }),
              row(
                "Pino · etiqueta",
                {
                  gap: 4,
                  pad: [2, 8, 2, 6],
                  radius: 999,
                  fill: c.selectSoft,
                  stroke: { color: c.select, width: 1 },
                },
                [
                  {
                    type: "path",
                    name: "Pino · etiqueta seta",
                    width: 12,
                    height: 12,
                    viewBox: [0, 0, 24, 24],
                    d: "M7 17 L17 7 M9 7 L17 7 L17 15",
                    stroke: { color: c.select, width: 2.5 },
                  },
                  T("Pino · etiqueta nome", "Card · plano Pro", {
                    fontSize: 12,
                    fontWeight: 600,
                    color: c.ink,
                  }),
                ],
              ),
            ]),
          ],
        ),
        note(
          c,
          "Pino · agente",
          "O agente recebe o link inteiro em list_pins e o resolve com get_nodes (aceita o link no lugar dos ids).",
        ),
      ],
      460,
    ),
    card(
      c,
      "Regras",
      "Regras",
      "Valem nos dois temas e nos dois renderizadores.",
      [
        note(
          c,
          "Regra 1",
          "1. Alt+L copia o link da seleção com o foco no canvas, nas camadas ou na barra do palco; sem seleção, copia o da página.",
        ),
        note(
          c,
          "Regra 2",
          "2. O endereço é o da aba (window.location.origin): 127.0.0.1:4777 localmente, o endereço do time quando servido por ele.",
        ),
        note(
          c,
          "Regra 3",
          "3. Abrir o link não muda o workspace ativo do servidor nem o de outras abas.",
        ),
        note(
          c,
          "Regra 4",
          "4. Ids que não existem mais são ignorados; se nenhum sobra, vale o aviso de elemento apagado.",
        ),
        note(
          c,
          "Regra 5",
          "5. MCP: as ferramentas de leitura e o pin aceitam link (a URL ou só page/node), e list_pins devolve os links do texto já resolvidos.",
        ),
        note(
          c,
          "Regra 6",
          "6. Sem a API de área de transferência (http fora de localhost), o link aparece num campo selecionado para copiar com Ctrl+C.",
        ),
      ],
      560,
    ),
  ]);
  return col(
    `PAP-A-125 · copiar link · ${c.suffix}`,
    { gap: 28, pad: 32, fill: c.bg, radius: 16 },
    [
      col("Cabeçalho", { gap: 6 }, [
        T(
          "Cabeçalho · título",
          "PAP-A-125 · copiar link de um frame ou elemento",
          { fontSize: 20, fontWeight: 700, color: c.ink },
        ),
        T(
          "Cabeçalho · texto",
          "Um link que abre o workspace na página certa, com o nó selecionado e centralizado. Serve para colar num pino ou mandar para outra pessoa.",
          { width: 1080, fontSize: 13, lineHeight: 1.45, color: c.muted },
        ),
      ]),
      T("Onde · título", "Onde copiar", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      where,
      T("Depois · título", "Depois de copiar", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      copied,
      T("Abrir · título", "Abrir o link", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      open,
      T("Pino · título", "No pino e regras", {
        fontSize: 16,
        fontWeight: 700,
        color: c.ink,
      }),
      pin,
    ],
  );
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "PAP-A-125 · Copiar link",
  ["dark", "light"].map((key) => ({
    tree: board(THEMES[key]),
    label: `PAP-A-125 ${THEMES[key].suffix}`,
    suffix: THEMES[key].suffix,
  })),
);
console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1200),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    "PAP-A-125",
    roots,
    (r) => `pap-a-125-copiar-link-${r.suffix}.png`,
  );
console.log(JSON.stringify({ pageId, roots }));
await close();
