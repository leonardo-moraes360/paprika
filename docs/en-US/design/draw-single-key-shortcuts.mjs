#!/usr/bin/env node
// Prancha "PAP-A-199 · Atalhos de uma tecla" (WCAG 2.1.4): um botão Teclado no cabeçalho do editor abre um painel
// com a caixa "Atalhos de uma tecla" (ligada por padrão). Desligada, as letras (V F R O T P S D G C B U A N I, Shift+I
// e, no modo pixel, B E G I L U X , .) não fazem nada, e as dicas e o aria-keyshortcuts deixam de citar a letra.
// Componentes do guia (página 07): Pílula, Seletor de tema, Checkbox, Dica, Nota do inspector e Botão. Peças novas,
// marcadas "(novo)": o botão Teclado do cabeçalho e o painel que ele abre.
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/PAP-A-199/;
// com login ligado, PAPRIKA_TOKEN leva o token ppk_ do agente):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> [PAPRIKA_TOKEN=<token>] \
//     node docs/en-US/design/draw-single-key-shortcuts.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { drawBoard, guideKit, THEMES } from "./guide-kit.mjs";

const TICKET = "PAP-A-199";
const PAGE = "PAP-A-199 · Atalhos de uma tecla";
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-single-key-shortcuts.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const kit = guideKit(["pilula", "tema", "botao", "dica", "nota-inspector"], ["checkbox"]);
const { note, hr, board: boardRoot } = kit;
// Desde a mudança dos componentes para a biblioteca "Paprika · Componentes" (8dsnfq2x8l), o workspace só tem cópias
// ligadas com ids gerados (lib-8dsnfq2x8l-…) na página "Libraries"; a chave do guia está em libraryRef.key. O export
// leva essa cópia em `libraryCopy`; sem ela, fica a chave do guia (export antigo, de antes da mudança).
const inst = (c, key, name, props, extra) => {
  const id = kit.compId(kit.dark(c), key);
  return { ...kit.inst(c, key, name, props, extra), instanceOf: kit.guide[id].libraryCopy ?? id };
};

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

const KEYBOARD = "M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M6 10h.01 M10 10h.01 M14 10h.01 M18 10h.01 M7 14h10";
const space = (name) => ({ type: "frame", name, width: "fill", height: 1 });
const slack = (name) => ({ type: "frame", name: `${name} · folga`, width: 1, height: 16 });

function keyboardButton(c, name, open) {
  return row(`${name} (novo: botão Teclado)`, { h: 24, pad: [0, 8, 0, 8], gap: 6, radius: 6, fill: open ? c.tile : c.panel, stroke: { color: open ? c.sel : c.line, width: 1 } }, [
    { type: "path", name: `${name} · ícone`, width: 14, height: 14, viewBox: [0, 0, 24, 24], d: KEYBOARD, stroke: { color: open ? c.ink : c.muted, width: 2 }, strokeCap: "round", strokeJoin: "round" },
  ]);
}

function header(c, name, open = false) {
  return row(name, { w: 560, h: 44, gap: 8, pad: [0, 12, 0, 12], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · workspace`, "Paprika · Interface", { fontSize: 13, fontWeight: 700, color: c.ink }),
    space(`${name} · espaço`),
    inst(c, "pilula", `${name} · Conexão`, { texto: "Conectado", icone: false }),
    inst(c, "pilula", `${name} · Idioma`, { texto: "PT", icone: false }),
    keyboardButton(c, `${name} · Teclado`, open),
    inst(c, "tema", `${name} · Tema`, { valor: "Sistema", compacto: "sim" }),
  ]);
}

function panel(c, name, on) {
  return col(`${name} (novo: painel Teclado)`, { w: 320, gap: 12, pad: 16, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 8, blur: 24, color: c.shadow } }, [
    T(`${name} · título`, "Teclado", { fontSize: 14, fontWeight: 700, color: c.ink }),
    inst(c, "checkbox", `${name} · Atalhos de uma tecla`, { estado: on ? "marcado" : "desmarcado", rotulo: "Atalhos de uma tecla" }),
    note(c, `${name} · explica`, on
      ? "Letras sozinhas escolhem ferramentas: V F R O T P S D G C B U A N I, e Shift+I mostra os comentários. No modo pixel: B E G I L U, X, vírgula e ponto."
      : "Desligados: letras sozinhas não fazem nada. Escolha a ferramenta na barra (Tab chega nela) ou pelo painel de propriedades."),
    hr(c, `${name} · linha`),
    note(c, `${name} · ficam`, "Continuam sempre: Ctrl ou Cmd + tecla, Alt + tecla, setas, Enter, Tab, Delete e Esc."),
    slack(name),
  ]);
}

function headerWithPanel(c, name, on) {
  return col(name, { gap: 6, align: "end" }, [header(c, `${name} · cabeçalho`, true), panel(c, `${name} · painel`, on)]);
}

function tips(c, name, on) {
  const tip = (n, text) => inst(c, "dica", `${name} · ${n}`, { texto: text, seta: "esquerda" });
  return col(name, { w: 440, gap: 14, pad: 20, fill: c.panel, radius: 10, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · barra`, "Barra de ferramentas", { fontSize: 12, fontWeight: 700, color: c.muted, letterSpacing: 0.6 }),
    tip("Retângulo", on ? "Retângulo · R" : "Retângulo"),
    tip("Texto", on ? "Texto · T" : "Texto"),
    T(`${name} · pixel`, "Modo pixel", { fontSize: 12, fontWeight: 700, color: c.muted, letterSpacing: 0.6 }),
    tip("Lápis", on ? "Lápis · B" : "Lápis"),
    tip("Conta-gotas", on ? "Conta-gotas · I (Alt no lápis)" : "Conta-gotas (Alt no lápis)"),
    note(c, `${name} · aria`, on
      ? "O botão da ferramenta anuncia aria-keyshortcuts=\"R\"."
      : "Sem a letra na dica, e sem aria-keyshortcuts: o leitor de tela não anuncia um atalho que não funciona."),
  ]);
}

function rules(c) {
  const list = [
    "Ligado por padrão, como hoje. A escolha fica neste navegador (localStorage), como o tema e o idioma, e vale com ou sem login.",
    "Desligado vale para toda tecla de um caractere imprimível, com ou sem Shift: as ferramentas, Shift+I e as teclas do modo pixel.",
    "Ctrl/Cmd, Alt, setas, Enter, Tab, Delete, Backspace, Esc, PageUp/PageDown e F2 não mudam: não são de uma tecla imprimível.",
    "O botão Teclado tem nome acessível (\"Teclado\") e abre o painel com Enter ou Espaço; Esc fecha e devolve o foco ao botão.",
    "O ACCESSIBILITY.md (en-US e pt-BR) troca a limitação 1 pela forma de desligar, e a tabela de atalhos ganha a nota.",
  ];
  // Altura fixa: com "hug", o Cenário 6 media a caixa Regras 17,4px (uma linha) mais baixa que ela mesma (372,4 contra
  // 389,8) e o clip cortava o fim dela (lint layout-overflow); refazer o hug com update_nodes não mudou nada.
  return col("Regras", { w: 440, h: 392, gap: 10, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T("Regras · título", "Regras", { fontSize: 14, fontWeight: 700, color: c.ink }),
    ...list.map((text, i) => note(c, `Regra ${i + 1}`, `${i + 1}. ${text}`)),
    inst(c, "nota-inspector", "Regras · WCAG", { tom: "info", texto: "WCAG 2.1.4 (A): um atalho de uma tecla precisa poder ser desligado, remapeado ou valer só com o foco no componente." }),
    slack("Regras"),
  ]);
}

const scenarios = (c) => [
  [
    { title: "1 · Cabeçalho do editor", text: "Novo botão Teclado entre o idioma e o tema. A dica diz \"Teclado\".", node: header(c, "Cabeçalho"), w: 560 },
    { title: "2 · Painel aberto, atalhos ligados (padrão)", text: "Um clique abre o painel. A caixa vem marcada; o texto lista o que ela liga.", node: headerWithPanel(c, "Ligados", true), w: 560 },
    { title: "3 · Atalhos desligados", text: "Desmarcar vale na hora, sem recarregar. O texto diz como escolher a ferramenta sem a letra.", node: headerWithPanel(c, "Desligados", false), w: 560 },
  ],
  [
    { title: "4 · Dicas com atalhos ligados", text: "Como hoje: a dica da ferramenta cita a letra.", node: tips(c, "Dicas ligadas", true) },
    { title: "5 · Dicas com atalhos desligados", text: "A letra some da dica e do aria-keyshortcuts. O resto da dica fica igual.", node: tips(c, "Dicas desligadas", false) },
    { title: "6 · Regras", text: "O que liga, o que não muda e onde fica guardado.", node: rules(c) },
  ],
];

const board = (c) =>
  boardRoot(c, {
    page: PAGE,
    label: "PAP-A-199 · WCAG 2.1.4",
    title: "Desligar os atalhos de uma tecla",
    text: "Hoje as letras escolhem ferramentas de qualquer foco fora de um campo de texto e não há como desligar (limitação 1 do ACCESSIBILITY.md). Quem usa entrada por voz dispara ferramentas sem querer. Proposta: um botão Teclado no cabeçalho do editor com a caixa \"Atalhos de uma tecla\". Componentes do guia (p.07): Pílula, Seletor de tema, Checkbox, Dica e Nota do inspector. Novos: o botão Teclado e o painel dele.",
  }, scenarios(c));

await drawBoard(call, { page: PAGE, ticket: TICKET, png: args.png, file: "pap-a-199-atalhos" }, Object.values(THEMES), board);
await close();
