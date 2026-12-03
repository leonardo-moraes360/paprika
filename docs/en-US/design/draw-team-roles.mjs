#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, chevron, menu, menuItem, note, sep, STATUS, THEMES, toast } from "./board-kit.mjs";

const args = boardArgs("draw-team-roles.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("team-roles", args.url, args.workspace);

const ACTION = { dark: "#CC3A27", light: "#C4321F" };
const PERSON = { ana: "#2F9E8F", bruno: "#D08A2E", carla: "#C2458A", davi: "#5B6FD6" };
const ROLE = {
  admin: { label: "Admin", tone: "#4CC7D8" },
  editor: { label: "Editor", tone: "#3FB27F" },
  commenter: { label: "Comentarista", tone: "#E0A43B" },
  viewer: { label: "Leitor", tone: "#9AA3BF" },
};

const h2 = (c, name, text) => T(name, text, { fontSize: 16, fontWeight: 700, color: c.ink });
const gap = (name) => ({ type: "rect", name, width: "fill", height: 1, fill: "rgba(0,0,0,0)" });
const avatar = (name, initials, color, size = 28) =>
  row(name, { w: size, h: size, radius: 999, fill: color, align: "center" }, [
    T(`${name} · iniciais`, initials, { width: "fill", textAlign: "center", fontSize: 11, fontWeight: 700, color: "#FFFFFF" }),
  ]);
const tag = (c, name, text, tone, strong = false) =>
  row(name, { h: 20, pad: [0, 7, 0, 7], radius: 999, fill: strong ? tone : c.surface, stroke: { color: tone, width: 1 } }, [
    T(`${name} · texto`, text, { fontSize: 11, fontWeight: 700, color: strong ? "#141827" : c.ink }),
  ]);
const roleTag = (c, name, role) => tag(c, name, ROLE[role].label, ROLE[role].tone);
const founderTag = (c, name) => tag(c, name, "Fundador", c.accent);
const button = (c, name, label, kind = "primary", w = "hug") => {
  const style =
    kind === "primary"
      ? { fill: c.accent, color: "#FFFFFF", stroke: undefined }
      : kind === "danger"
        ? { fill: c.panel, color: STATUS.perigo, stroke: STATUS.perigo }
        : kind === "off"
          ? { fill: c.surface, color: c.muted, stroke: c.line }
          : { fill: c.surface, color: c.ink, stroke: c.line };
  return row(
    name,
    { w, h: 30, pad: [0, 12, 0, 12], radius: 8, fill: style.fill, align: "center", ...(style.stroke ? { stroke: { color: style.stroke, width: 1 } } : {}) },
    [T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 700, color: style.color })],
  );
};
const more = (c, name, hot = false) =>
  row(name, { w: 26, h: 26, radius: 6, align: "center", ...(hot ? { fill: c.selectSoft, stroke: { color: c.select, width: 1 } } : {}) }, [
    T(`${name} · pontos`, "…", { width: "fill", textAlign: "center", fontSize: 14, fontWeight: 700, color: c.muted }),
  ]);
const status = (c, name, text, color) =>
  row(name, { gap: 5 }, [
    { type: "ellipse", name: `${name} · ponto`, width: 7, height: 7, fill: color },
    T(`${name} · texto`, text, { fontSize: 11, color: c.muted }),
  ]);

function member(c, name, m) {
  return row(name, { w: "fill", gap: 10, pad: [9, 0, 9, 0], align: "start" }, [
    avatar(`${name} · avatar`, m.initials, m.color),
    col(`${name} · textos`, { w: "fill", gap: 4 }, [
      row(`${name} · linha`, { w: "fill", gap: 6 }, [
        T(`${name} · nome`, m.name, { fontSize: 13, fontWeight: 700, color: c.ink }),
        roleTag(c, `${name} · papel`, m.role),
        ...(m.founder ? [founderTag(c, `${name} · fundador`)] : []),
      ]),
      status(c, `${name} · conexão`, m.where, m.online ? STATUS.sucesso : c.muted),
    ]),
    ...(m.action ? [m.action] : []),
  ]);
}

const people = (c, you, opts = {}) => [
  { name: you === "ana" ? "Ana (você)" : "Ana", initials: "AN", color: PERSON.ana, role: "admin", founder: !opts.handedOver, where: you === "ana" ? "este dispositivo" : "QUIC direto · 12 ms", online: true },
  { name: you === "bruno" ? "Bruno (você)" : "Bruno", initials: "BR", color: PERSON.bruno, role: opts.handedOver ? "admin" : "editor", founder: !!opts.handedOver, where: "QUIC direto · 18 ms", online: true },
  { name: you === "carla" ? "Carla (você)" : "Carla", initials: "CA", color: PERSON.carla, role: "commenter", where: you === "carla" ? "este dispositivo" : "via relay · 140 ms", online: true },
  { name: "Davi", initials: "DA", color: PERSON.davi, role: "viewer", where: "visto há 2 h", online: false },
];

function panel(c, name, list, footer, extra = [], h) {
  return col(name, { w: 340, ...(h ? { h } : {}), gap: 12, pad: 14, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    col(`${name} · cabeçalho`, { gap: 2 }, [
      T(`${name} · título`, "Estúdio Norte", { fontSize: 15, fontWeight: 700, color: c.ink }),
      T(`${name} · resumo`, "Time 7F3A·91C2 · 4 pessoas · 2 agentes", { fontSize: 11, color: c.muted }),
    ]),
    ...extra,
    T(`${name} · pessoas`, "PESSOAS E AGENTES", { fontSize: 11, fontWeight: 700, letterSpacing: 0.8, color: c.muted }),
    col(`${name} · lista`, { w: "fill", gap: 0 }, list.flatMap((m, i) => (i ? [sep(c, `${name} · divisor ${i}`), m] : [m]))),
    row(`${name} · rodapé`, { w: "fill", gap: 8 }, [gap(`${name} · vão`), ...footer]),
  ]);
}

function adminPanel(c) {
  const ps = people(c, "ana");
  return panel(
    c,
    "Painel admin",
    ps.map((m, i) => member(c, `Admin · ${m.initials}`, { ...m, action: i === 0 ? undefined : more(c, `Admin · ${m.initials} · menu`, i === 1) })),
    [button(c, "Admin · chaves", "Chaves do time", "secondary"), button(c, "Admin · convidar", "Convidar")],
  );
}

function memberMenu(c) {
  const roleItem = (key, hot, detail) =>
    row(`Menu · ${key}`, { w: "fill", h: 40, gap: 8, pad: [0, 8, 0, 10], radius: 6, ...(hot ? { fill: c.selectSoft } : {}) }, [
      {
        type: "ellipse",
        name: `Menu · ${key} · rádio`,
        width: 12,
        height: 12,
        fill: hot ? c.select : "rgba(0,0,0,0)",
        stroke: { color: hot ? c.select : c.muted, width: 1.5 },
      },
      col(`Menu · ${key} · textos`, { w: "fill", gap: 1 }, [
        T(`Menu · ${key} · rótulo`, ROLE[key].label, { fontSize: 13, fontWeight: hot ? 700 : 500, color: c.ink }),
        T(`Menu · ${key} · detalhe`, detail, { fontSize: 11, color: c.muted }),
      ]),
    ]);
  return menu(
    c,
    "Menu do membro",
    [
      T("Menu · título", "PAPEL DE BRUNO", { fontSize: 11, fontWeight: 700, letterSpacing: 0.8, color: c.muted }),
      roleItem("admin", false, "edita, convida, muda papéis, remove"),
      roleItem("editor", true, "edita e comenta"),
      roleItem("commenter", false, "só comenta"),
      roleItem("viewer", false, "só vê"),
      sep(c, "Menu · divisor 1"),
      menuItem(c, "Menu · fundação", "Passar a fundação…"),
      T("Menu · fundação · dica", "Só para um admin. Torne Bruno admin antes.", { width: "fill", fontSize: 11, color: c.muted }),
      sep(c, "Menu · divisor 2"),
      row("Menu · remover", { w: "fill", h: 30, pad: [0, 8, 0, 10], radius: 6 }, [
        T("Menu · remover · rótulo", "Remover do time", { fontSize: 13, fontWeight: 600, color: STATUS.perigo }),
      ]),
    ],
    250,
  );
}

function dialog(c, name, title, body, actions, w = 360) {
  return col(
    name,
    { w, gap: 14, pad: 18, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } },
    [
      T(`${name} · título`, title, { width: "fill", fontSize: 15, fontWeight: 700, color: c.ink }),
      ...body,
      row(`${name} · ações`, { w: "fill", gap: 8 }, [gap(`${name} · vão`), ...actions]),
    ],
  );
}

function inviteDialog(c) {
  const opt = (key, hot) =>
    row(`Convite · ${key}`, { w: "fill", h: 30, pad: [0, 10, 0, 10], radius: 6, align: "center", ...(hot ? { fill: c.panel, stroke: { color: c.line, width: 1 } } : {}) }, [
      T(`Convite · ${key} · rótulo`, ROLE[key].label, { width: "fill", textAlign: "center", fontSize: 12, fontWeight: hot ? 700 : 500, color: hot ? c.ink : c.muted }),
    ]);
  return dialog(
    c,
    "Convidar",
    "Convidar para Estúdio Norte",
    [
      T("Convidar · papel", "Entra como", { fontSize: 12, fontWeight: 600, color: c.muted }),
      row("Convidar · seletor", { w: "fill", gap: 2, pad: 2, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, [
        opt("editor", true),
        opt("commenter", false),
        opt("viewer", false),
      ]),
      note(c, "Convidar · explica", "Edita e comenta os workspaces compartilhados. Admin não sai por convite: promova depois, em Pessoas."),
      row("Convidar · validade", { w: "fill", gap: 8 }, [
        T("Convidar · validade · rótulo", "Vale por", { fontSize: 12, fontWeight: 600, color: c.muted }),
        row("Convidar · validade · campo", { w: 120, h: 30, gap: 6, pad: [0, 10, 0, 10], radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, [
          T("Convidar · validade · valor", "1 hora", { width: "fill", fontSize: 13, color: c.ink }),
          chevron(c, "Convidar · validade · seta", true),
        ]),
      ]),
    ],
    [button(c, "Convidar · cancelar", "Cancelar", "secondary"), button(c, "Convidar · criar", "Criar link")],
  );
}

function demoteDialog(c) {
  return dialog(
    c,
    "Rebaixar",
    "Tornar Bruno leitor?",
    [
      note(c, "Rebaixar · texto", "As edições de Bruno que já chegaram ficam. As que ele fizer depois de agora são recusadas por todo o time, mesmo de quem ainda não sabe da mudança."),
    ],
    [button(c, "Rebaixar · cancelar", "Cancelar", "secondary"), button(c, "Rebaixar · ok", "Tornar leitor")],
  );
}

function handoverDialog(c) {
  return dialog(
    c,
    "Passar fundação",
    "Passar a fundação para Bruno?",
    [
      note(c, "Passar · texto", "Bruno vira o fundador: admin permanente, que ninguém remove. Você continua admin e pode sair do time depois. Só Bruno pode passar a fundação de novo."),
    ],
    [button(c, "Passar · cancelar", "Cancelar", "secondary"), button(c, "Passar · ok", "Passar a fundação")],
  );
}

function afterHandover(c) {
  const ps = people(c, "ana", { handedOver: true }).slice(0, 2);
  return panel(
    c,
    "Depois de passar",
    ps.map((m, i) => member(c, `Depois · ${m.initials}`, { ...m, action: i === 0 ? undefined : more(c, `Depois · ${m.initials} · menu`) })),
    [button(c, "Depois · sair", "Sair do time", "danger"), button(c, "Depois · convidar", "Convidar")],
  );
}

function commenterPanel(c) {
  const ps = people(c, "carla");
  const band = row("Comentarista · aviso", { w: "fill", gap: 10, pad: 10, radius: 8, fill: c.surface, stroke: { color: ROLE.commenter.tone, width: 1 }, align: "start" }, [
    { type: "rect", name: "Comentarista · aviso · barra", width: 3, height: 34, radius: 2, fill: ROLE.commenter.tone },
    note(c, "Comentarista · aviso · texto", "Você é comentarista: comenta e responde nos workspaces compartilhados, mas não edita. Peça a um admin para mudar."),
  ]);
  return panel(
    c,
    "Painel comentarista",
    ps.map((m) => member(c, `Comentarista · ${m.initials}`, m)),
    [button(c, "Comentarista · sair", "Sair do time", "danger"), button(c, "Comentarista · chaves", "Chaves do time", "secondary")],
    [band],
    468,
  );
}

function agentCap(c) {
  const opt = (label, detail, hot) =>
    row(`Limite · ${label}`, { w: "fill", h: 40, gap: 8, pad: [0, 8, 0, 10], radius: 6, ...(hot ? { fill: c.selectSoft } : {}) }, [
      {
        type: "ellipse",
        name: `Limite · ${label} · rádio`,
        width: 12,
        height: 12,
        fill: hot ? c.select : "rgba(0,0,0,0)",
        stroke: { color: hot ? c.select : c.muted, width: 1.5 },
      },
      col(`Limite · ${label} · textos`, { w: "fill", gap: 1 }, [
        T(`Limite · ${label} · rótulo`, label, { fontSize: 13, fontWeight: hot ? 700 : 500, color: c.ink }),
        T(`Limite · ${label} · detalhe`, detail, { fontSize: 11, color: c.muted }),
      ]),
    ]);
  return col("Seus agentes", { w: 300, gap: 10, pad: 14, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T("Seus agentes · título", "SEUS AGENTES PODEM", { fontSize: 11, fontWeight: 700, letterSpacing: 0.8, color: c.muted }),
    opt("O mesmo que você", "sem limite: hoje, editar", false),
    opt("Só comentar", "pedem mudanças por comentário", true),
    opt("Só ver", "leem, mas não escrevem", false),
    note(c, "Seus agentes · nota", "Vale para todos os agentes desta instância e vai no certificado de cada um, então o time inteiro confere. Fica na sua linha da lista, abaixo dos agentes."),
  ]);
}

function readOnlyCanvas(c) {
  return col("Só leitura", { w: 360, gap: 12 }, [
    row("Só leitura · barra", { w: "fill", h: 40, gap: 8, pad: [0, 12, 0, 12], radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
      T("Só leitura · workspace", "Checkout", { fontSize: 13, fontWeight: 700, color: c.ink }),
      gap("Só leitura · vão"),
      tag(c, "Só leitura · selo", "Só comentários", ROLE.commenter.tone),
      tag(c, "Só leitura · time", "Estúdio Norte · 3 online", STATUS.sucesso),
    ]),
    toast(c, "Só leitura · aviso", "aviso", "Não dá para editar este workspace", "Seu papel no time é comentarista. Use Comentar (I) para pedir a mudança, ou peça a um admin para mudar seu papel."),
    note(c, "Só leitura · nota", "O selo aparece só em workspace compartilhado. Para leitor diz Só leitura e o aviso também cobre Comentar. Agentes recebem o mesmo erro pelo MCP."),
  ]);
}

function board(c) {
  return col(`Time · papéis · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Papéis na aba Time", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T(
        "Cabeçalho · texto",
        "Cada pessoa ganha um papel (admin, editor, comentarista, leitor) e quem fundou ganha a etiqueta Fundador. Só admins convidam, mudam papéis e removem. O fundador passa a fundação para outro admin e então pode sair.",
        { width: 1180, fontSize: 13, lineHeight: 1.45, color: c.muted },
      ),
    ]),
    h2(c, "Admin · título", "Visto por um admin"),
    row("Admin", { gap: 24, align: "start" }, [adminPanel(c), memberMenu(c), col("Admin · direita", { gap: 24 }, [inviteDialog(c), agentCap(c)])]),
    h2(c, "Fundação · título", "Rebaixar e passar a fundação"),
    row("Fundação", { gap: 24, align: "start" }, [demoteDialog(c), handoverDialog(c), afterHandover(c)]),
    h2(c, "Comentarista · título", "Visto por um comentarista"),
    row("Comentarista", { gap: 24, align: "start" }, [
      commenterPanel(c),
      readOnlyCanvas(c),
      card(c, "Regras", "Regras", "Valem na aba Time, no HTTP e no MCP.", [
        note(c, "Regra 1", "1. O menu … de cada pessoa só aparece para admins. Ninguém muda o próprio papel nem o do fundador."),
        note(c, "Regra 2", "2. Convidar e o menu somem para quem não é admin; Chaves do time continua para todos."),
        note(c, "Regra 3", "3. Passar a fundação só fica ativo quando a pessoa já é admin. Sair do time não aparece para o fundador até ele passar a fundação."),
        note(c, "Regra 4", "4. Tirar direitos (Admin → Editor, Editor → Comentarista ou Leitor) pede confirmação; dar direitos não."),
        note(c, "Regra 5", "5. A etiqueta de papel usa a cor do papel; Fundador usa a cor de ação, ao lado de Admin."),
      ], 360),
    ]),
  ]);
}

THEMES.dark.accent = ACTION.dark;
THEMES.light.accent = ACTION.light;

const { pageId, roots } = await redrawBoardPage(
  call,
  "Time · papéis",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Papéis ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, "team-roles", roots, (r) => `papeis-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
