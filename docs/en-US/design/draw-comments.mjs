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
  "draw-comments.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]",
);
const { call, close } = await connectBoard(
  "comments",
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

const ACTION = { dark: "#CC3A27", light: "#C4321F" };
const AGENT = "#7C6CF0";
const PERSON = { ana: "#2F9E8F", bruno: "#D08A2E" };

const h2 = (c, name, text) =>
  T(name, text, { fontSize: 16, fontWeight: 700, color: c.ink });
const avatar = (name, initials, color, size = 22) =>
  row(
    name,
    { w: size, h: size, radius: 999, fill: color, align: "center" },
    [
      T(`${name} · iniciais`, initials, {
        width: "fill",
        textAlign: "center",
        fontSize: 12,
        fontWeight: 700,
        color: "#FFFFFF",
      }),
    ],
  );
const chip = (c, name, text, tone) =>
  row(
    name,
    {
      gap: 4,
      pad: [2, 8, 2, 8],
      radius: 999,
      fill: c.surface,
      stroke: { color: tone ?? c.line, width: 1 },
    },
    [
      T(`${name} · texto`, text, {
        fontSize: 12,
        fontWeight: 600,
        color: c.ink,
      }),
    ],
  );
const badge = (name, n, fill, x, y) => ({
  type: "frame",
  name,
  x,
  y,
  width: 24,
  height: 24,
  radius: 999,
  fill,
  layout: { mode: "row", gap: 0, padding: 0, align: "center", justify: "center", wrap: false },
  children: [
    T(`${name} · número`, String(n), {
      fontSize: 12,
      fontWeight: 700,
      color: "#FFFFFF",
    }),
  ],
});
const segmented = (c, name, items, active) =>
  row(
    name,
    { gap: 2, pad: 2, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } },
    items.map((label, i) =>
      row(
        `${name} · ${i + 1}`,
        {
          h: 26,
          pad: [0, 10, 0, 10],
          radius: 6,
          ...(i === active ? { fill: c.panel, stroke: { color: c.line, width: 1 } } : {}),
        },
        [
          T(`${name} · ${i + 1} · rótulo`, label, {
            fontSize: 12,
            fontWeight: i === active ? 700 : 500,
            color: i === active ? c.ink : c.muted,
          }),
        ],
      ),
    ),
  );
const groupLabel = (c, name, text) =>
  T(name, text, {
    width: "fill",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: 0.6,
    color: c.muted,
  });
const option = (c, name, lead, label, detail, hot = false) =>
  row(
    name,
    { w: "fill", h: 32, gap: 8, pad: [0, 8, 0, 8], radius: 6, ...(hot ? { fill: c.selectSoft } : {}) },
    [
      lead,
      T(`${name} · rótulo`, label, {
        width: "fill",
        fontSize: 13,
        fontWeight: hot ? 600 : 400,
        color: c.ink,
      }),
      ...(detail
        ? [T(`${name} · detalhe`, detail, { fontSize: 12, color: c.muted })]
        : []),
    ],
  );
const dot = (name, color) => ({
  type: "ellipse",
  name,
  width: 10,
  height: 10,
  fill: color,
});

function composer(c, name, to, toLead, text) {
  return col(
    name,
    {
      w: "fill",
      gap: 10,
      pad: 14,
      fill: c.panel,
      radius: 10,
      stroke: { color: c.line, width: 1 },
      shadow: { x: 0, y: 8, blur: 24, color: c.shadow },
    },
    [
      T(`${name} · título`, "Novo comentário", { fontSize: 13, fontWeight: 700, color: c.ink }),
      T(`${name} · alvo`, "Alvo: Card · plano Pro · clique no canvas para trocar", {
        width: "fill",
        fontSize: 12,
        color: c.muted,
      }),
      col(
        `${name} · texto`,
        { w: "fill", h: 64, pad: 10, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } },
        [T(`${name} · texto · conteúdo`, text, { width: "fill", fontSize: 13, lineHeight: 1.4, color: c.ink })],
      ),
      row(`${name} · rodapé`, { w: "fill", gap: 8 }, [
        T(`${name} · para`, "Para", { fontSize: 12, fontWeight: 600, color: c.muted }),
        row(
          `${name} · seletor`,
          { w: 190, h: 30, gap: 8, pad: [0, 10, 0, 10], radius: 8, fill: c.surface, stroke: { color: c.select, width: 1.5 } },
          [
            toLead,
            T(`${name} · seletor · valor`, to, { width: "fill", fontSize: 13, fontWeight: 600, color: c.ink }),
            chevron(c, `${name} · seletor · seta`, true),
          ],
        ),
        { type: "rect", name: `${name} · vão`, width: "fill", height: 1, fill: "rgba(0,0,0,0)" },
        row(`${name} · enviar`, { h: 30, pad: [0, 14, 0, 14], radius: 8, fill: c.ink }, [
          T(`${name} · enviar · rótulo`, "Enviar", { fontSize: 13, fontWeight: 700, color: c.bg }),
        ]),
      ]),
    ],
  );
}

function recipientMenu(c, name, team) {
  const people = team
    ? [
        option(c, `${name} · todos`, dot(`${name} · todos · cor`, c.muted), "Todos do time", "comentário"),
        option(c, `${name} · ana`, avatar(`${name} · ana · avatar`, "AN", PERSON.ana, 20), "Ana", "", true),
        option(c, `${name} · bruno`, avatar(`${name} · bruno · avatar`, "BR", PERSON.bruno, 20), "Bruno"),
      ]
    : [option(c, `${name} · eu`, dot(`${name} · eu · cor`, c.muted), "Só uma nota", "nenhum agente")];
  return menu(
    c,
    name,
    [
      groupLabel(c, `${name} · agentes`, "AGENTES"),
      option(c, `${name} · qualquer`, dot(`${name} · qualquer · cor`, c.accent), "Qualquer agente", "padrão", !team),
      option(c, `${name} · claude`, dot(`${name} · claude · cor`, AGENT), "claude-code", "ativo agora"),
      sep(c, `${name} · divisor`),
      groupLabel(c, `${name} · pessoas`, team ? "PESSOAS DO TIME" : "PESSOAS"),
      ...people,
    ],
    "fill",
  );
}

function pinItem(c, name, n, numberFill, author, authorLead, to, toTone, text, status, extra = []) {
  return col(
    name,
    { w: "fill", gap: 8, pad: 12, radius: 10, fill: c.tile, stroke: { color: c.line, width: 1 } },
    [
      row(`${name} · topo`, { w: "fill", gap: 8 }, [
        badge(`${name} · número`, n, numberFill),
        authorLead,
        T(`${name} · autor`, author, { fontSize: 12, fontWeight: 600, color: c.ink }),
        { type: "rect", name: `${name} · vão`, width: "fill", height: 1, fill: "rgba(0,0,0,0)" },
        T(`${name} · estado`, status, { fontSize: 12, color: c.muted }),
      ]),
      row(`${name} · para`, { gap: 6 }, [
        T(`${name} · para · rótulo`, "Para", { fontSize: 12, color: c.muted }),
        chip(c, `${name} · para · chip`, to, toTone),
      ]),
      T(`${name} · texto`, text, { width: "fill", fontSize: 13, lineHeight: 1.4, color: c.ink }),
      ...extra,
    ],
  );
}

function board(c) {
  const write = row("Escrever", { gap: 24, align: "start" }, [
    card(
      c,
      "Para agente",
      "Para um agente (como hoje)",
      "O padrão continua Qualquer agente: o comentário vira tarefa em list_pins e conta em openPins.",
      [
        composer(c, "Para agente · compositor", "Qualquer agente", dot("Para agente · cor", c.accent),
          "Quebre o título em 2 linhas no celular."),
      ],
      380,
    ),
    card(
      c,
      "Para pessoa",
      "Para uma pessoa do time",
      "No modo time, o seletor lista os membros. Nenhum agente pega esse comentário.",
      [
        composer(c, "Para pessoa · compositor", "Ana", avatar("Para pessoa · avatar", "AN", PERSON.ana, 20),
          "Ana, esse preço ainda vale para o plano anual?"),
        recipientMenu(c, "Para pessoa · menu", true),
      ],
      380,
    ),
    card(
      c,
      "Sem time",
      "Sem modo time",
      "Fora do time só há você: a opção de pessoa vira uma nota que nenhum agente lê como tarefa.",
      [recipientMenu(c, "Sem time · menu", false)],
      320,
    ),
  ]);

  const canvas = row("No canvas", { gap: 24, align: "start" }, [
    card(
      c,
      "Marcadores",
      "Marcadores",
      "A cor do número diz para quem é: vermelho da marca para agente, a cor do membro para pessoa. Assumido por um agente: a cor do agente e o nome.",
      [
        stage(
          c,
          "Marcadores · palco",
          [
            ...selectedCard(c, "Marcadores · card", 24, 40),
            badge("Marcadores · agente", 3, c.accent, 132, 28),
            {
              type: "rect",
              name: "Marcadores · área",
              x: 176,
              y: 36,
              width: 120,
              height: 70,
              radius: 6,
              fill: "rgba(47,158,143,0.12)",
              stroke: { color: PERSON.ana, width: 1.5 },
            },
            badge("Marcadores · pessoa", 4, PERSON.ana, 284, 24),
            T("Marcadores · pessoa · nome", "Ana", { x: 250, y: 112, fontSize: 12, fontWeight: 600, color: PERSON.ana }),
            {
              type: "rect",
              name: "Marcadores · nó 2",
              x: 24,
              y: 150,
              width: 140,
              height: 30,
              radius: 6,
              fill: c.node,
              stroke: { color: AGENT, width: 1.5 },
            },
            badge("Marcadores · assumido", 2, AGENT, 152, 138),
            T("Marcadores · assumido · nome", "claude-code", { x: 180, y: 158, fontSize: 12, fontWeight: 600, color: AGENT }),
          ],
          320,
          200,
        ),
      ],
      380,
    ),
    card(
      c,
      "Barra",
      "Na barra do topo",
      "O chip de apontamentos passa a contar o que é para você; os de agentes seguem na pílula de agentes.",
      [
        row("Barra · topo", { w: "fill", h: 44, gap: 10, pad: [0, 12, 0, 12], radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
          T("Barra · workspace", "Checkout", { fontSize: 13, fontWeight: 700, color: c.ink }),
          { type: "rect", name: "Barra · vão", width: "fill", height: 1, fill: "rgba(0,0,0,0)" },
          chip(c, "Barra · comentários", "2 para você", PERSON.ana),
          chip(c, "Barra · agentes", "1 ativo", AGENT),
        ]),
        row("Barra · atalho", { gap: 8 }, [
          T("Barra · atalho · texto", "Comentar", { fontSize: 13, color: c.ink }),
          kbd(c, "Barra · atalho · I", "I"),
          T("Barra · atalho · painel", "Painel", { fontSize: 13, color: c.ink }),
          kbd(c, "Barra · atalho · shift", "Shift"),
          kbd(c, "Barra · atalho · I2", "I"),
        ]),
        note(c, "Barra · nota", "A ferramenta deixa de se chamar Apontar para a IA: agora é Comentar, com o mesmo atalho."),
      ],
      380,
    ),
  ]);

  const panel = row("Painel", { gap: 24, align: "start" }, [
    col(
      "Painel · comentários",
      { w: 380, gap: 10, pad: 14, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } },
      [
        row("Painel · cabeçalho", { w: "fill", gap: 8 }, [
          T("Painel · título", "Comentários", { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
          kbd(c, "Painel · atalho shift", "Shift"),
          kbd(c, "Painel · atalho I", "I"),
        ]),
        segmented(c, "Painel · para", ["Para mim 2", "Agentes 3", "Todos"], 0),
        segmented(c, "Painel · status", ["Abertos", "Resolvidos", "Todos"], 0),
        pinItem(c, "Item 4", 4, PERSON.ana, "Ana · 5 min", avatar("Item 4 · avatar", "AN", PERSON.ana, 20),
          "você", PERSON.ana, "Esse preço ainda vale para o plano anual?", "aberto",
          [row("Item 4 · ações", { gap: 8 }, [chip(c, "Item 4 · responder", "Responder"), chip(c, "Item 4 · resolver", "Marcar resolvido")])]),
        pinItem(c, "Item 6", 6, PERSON.bruno, "Bruno · 1 h", avatar("Item 6 · avatar", "BR", PERSON.bruno, 20),
          "Todos do time", c.line, "Vamos usar este card no onboarding também.", "aberto"),
      ],
    ),
    col(
      "Painel · agentes",
      { w: 380, gap: 10, pad: 14, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } },
      [
        row("Painel 2 · cabeçalho", { w: "fill", gap: 8 }, [
          T("Painel 2 · título", "Comentários", { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
        ]),
        segmented(c, "Painel 2 · para", ["Para mim 2", "Agentes 3", "Todos"], 1),
        segmented(c, "Painel 2 · status", ["Abertos", "Resolvidos", "Todos"], 0),
        pinItem(c, "Item 2", 2, AGENT, "Você · 12 min", avatar("Item 2 · avatar", "LM", c.select, 20),
          "Qualquer agente", c.accent, "Alinhe os botões pela base.", "assumido"),
        pinItem(c, "Item 3", 3, c.accent, "Você · agora", avatar("Item 3 · avatar", "LM", c.select, 20),
          "claude-code", AGENT, "Quebre o título em 2 linhas no celular.", "aberto"),
      ],
    ),
    card(
      c,
      "Regras",
      "Regras",
      "Valem no app, no MCP e no modo time.",
      [
        note(c, "Regra 1", "1. Todo comentário tem Para: qualquer agente (padrão), um agente pelo nome, todos do time ou uma pessoa. Dá para trocar depois, no menu do item."),
        note(c, "Regra 2", "2. Só os de agente viram tarefa: list_pins, openPins e wait_for_pins mostram os de agente; list_pins {to: \"all\"} lê todos, sem assumir."),
        note(c, "Regra 3", "3. Para um agente pelo nome: outro agente não consegue assumir (claim_pin recusa)."),
        note(c, "Regra 4", "4. Comentário de pessoa: qualquer um responde e resolve; nenhum agente assume ou resolve."),
        note(c, "Regra 5", "5. Para mim = para você pelo nome, mais os para todos do time. Sem modo time, as notas ficam em Para mim."),
        note(c, "Regra 6", "6. Os comentários antigos continuam como Qualquer agente; o modo time sincroniza o Para junto com o resto."),
      ],
      420,
    ),
  ]);

  return col(
    `Comentários · humanos e agentes · ${c.suffix}`,
    { gap: 28, pad: 32, fill: c.bg, radius: 16 },
    [
      col("Cabeçalho", { gap: 6 }, [
        T("Cabeçalho · título", "Comentários para humanos e agentes", { fontSize: 20, fontWeight: 700, color: c.ink }),
        T(
          "Cabeçalho · texto",
          "Os apontamentos ganham um destinatário. Um comentário para agente segue como tarefa; um comentário para pessoa fica só entre pessoas. O painel vira Comentários e filtra pelo que é para você.",
          { width: 1180, fontSize: 13, lineHeight: 1.45, color: c.muted },
        ),
      ]),
      h2(c, "Escrever · título", "Escrever"),
      write,
      h2(c, "Canvas · título", "No canvas e na barra"),
      canvas,
      h2(c, "Painel · título geral", "Painel e regras"),
      panel,
    ],
  );
}

THEMES.dark.accent = ACTION.dark;
THEMES.light.accent = ACTION.light;

const { pageId, roots } = await redrawBoardPage(
  call,
  "Comentários · humanos e agentes",
  ["dark", "light"].map((key) => ({
    tree: board(THEMES[key]),
    label: `Comentários ${THEMES[key].suffix}`,
    suffix: THEMES[key].suffix,
  })),
);
console.log(
  textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500),
);
if (args.png === "sim")
  await saveBoardShots(
    call,
    "comments",
    roots,
    (r) => `comentarios-${r.suffix}.png`,
  );
console.log(JSON.stringify({ pageId, roots }));
await close();
