#!/usr/bin/env node
// Prancha "ADR 0020 · Anunciar no Explorar" (sobra do PAP-A-174): anunciar uma biblioteca local no Explorar pelo app,
// escolhendo tags e licença, e retirar. A aba "Suas bibliotecas" fica na página Explorar, ao lado da galeria, como a aba
// Publicadas da página Federações. Só admin anuncia no modo time; agentes nunca (a API recusa token).
// Todo controle é instância do guia da marca (página 07 Componentes): Campo de busca, Item de navegação, Perfil, Botão,
// Pílula, Cabeçalho de seção, Alternador, Nota do inspector, Toast de status e Menu dropdown. Peças novas, marcadas
// "(novo)": linha de biblioteca anunciada e o campo de tags (pílulas removíveis + campo).
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/explore-announce/;
// com login ligado, PAPRIKA_TOKEN leva o token ppk_ do agente):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> [PAPRIKA_TOKEN=<token>] \
//     node docs/en-US/design/draw-explore-announce.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { drawBoard, guideKit, THEMES } from "./guide-kit.mjs";

const TICKET = "explore-announce";
const PAGE = "ADR 0020 · Anunciar no Explorar";
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-explore-announce.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { guide, dark, inst, note, button, dialog, kv, hr, board: boardRoot } = guideKit(
  ["campo-busca", "item-nav", "perfil", "botao", "pilula", "secao", "alternador", "nota-inspector", "toast-status"],
  ["select"],
);
const navIconId = (isDark) => {
  const id = guide[`lib-${isDark ? "d" : "l"}-item-nav--icone`]?.children?.[0];
  if (!id) throw new Error("o export do guia não tem o ícone padrão do Item de navegação");
  return id;
};

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

const GLOBE = "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10";
const NETWORK = "M16 16h6v6h-6z M2 16h6v6H2z M9 2h6v6H9z M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3 M12 12V8";
const LIB = "M4 3h4v18H4z M10 3h4v18h-4z M15.5 4.2l3.9-1 4.6 17.4-3.9 1z";
const UPLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12";
const X = "M18 6L6 18 M6 6l12 12";
const OK = { dark: "#3FB27F", light: "#1F7A4D" };
const OFF = { dark: "#6F7894", light: "#8A7A70" };
const okTone = (c) => (dark(c) ? OK.dark : OK.light);
const offTone = (c) => (dark(c) ? OFF.dark : OFF.light);

const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 700, letterSpacing: 0.8, color: c.muted });
const space = (name) => ({ type: "frame", name, width: "fill", height: 1 });
// Folga no fim das colunas com texto quebrado: o paprika-render estima a altura hug curta e corta o fim (PAP-A-133).
const slack = (name) => ({ type: "frame", name: `${name} · folga`, width: 1, height: 16 });
const icon = (c, name, d, size = 16, color = c.muted) => ({ type: "path", name: `${name} (novo: ícone)`, width: size, height: size, viewBox: [0, 0, 24, 24], d, stroke: { color, width: 2 }, strokeCap: "round", strokeJoin: "round" });
const dot = (c, name, on) => row(`${name} (novo: ponto de estado)`, { gap: 6 }, [{ type: "ellipse", name: `${name} · ponto`, width: 8, height: 8, fill: on ? okTone(c) : offTone(c) }]);
const status = (c, name, text, on) => row(name, { w: "fill", gap: 8 }, [dot(c, `${name} · estado`, on), T(`${name} · texto`, text, { width: "fill", fontSize: 13, color: c.ink })]);
const muted = (c, name, text, o = {}) => T(name, text, { fontSize: 12, color: c.muted, ...o });
const off = (node) => ({ ...node, opacity: 0.45 });

/** Item de navegação do guia com o ícone padrão escondido e outro path por cima (a instância não aceita override de `d`). */
function navItem(c, name, props, d, { width = 234 } = {}) {
  return {
    type: "frame", name, width, height: 32,
    children: [
      inst(c, "item-nav", `${name} · item`, props, { x: 0, y: 0, width, overrides: { [navIconId(dark(c))]: { visible: false } } }),
      { type: "path", name: `${name} · ícone`, x: 10, y: 8, width: 16, height: 16, viewBox: [0, 0, 24, 24], d, stroke: { color: props.estado === "ativo" ? c.ink : c.muted, width: 2 }, strokeCap: "round", strokeJoin: "round" },
    ],
  };
}

// ------------------------------------------------------------------ barra lateral do overview
function sidebar(c, name, { active, explore = "desligado", federation = "desligado", h = 520 } = {}) {
  return col(name, { w: 256, h, gap: 0, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    col(`${name} · topo`, { w: "fill", gap: 2, pad: 10 }, [
      inst(c, "campo-busca", `${name} · Busca`, { placeholder: "Buscar", atalho: true }),
      inst(c, "item-nav", `${name} · Workspaces`, { rotulo: "Workspaces", comContagem: true, contagem: "12" }),
      navItem(c, `${name} · Bibliotecas`, { rotulo: "Bibliotecas", comContagem: true, contagem: "3" }, LIB),
    ]),
    hr(c, `${name} · divisória`),
    inst(c, "secao", `${name} · Comunidade`, { titulo: "COMUNIDADE", acoes: false }),
    col(`${name} · comunidade`, { w: "fill", gap: 2, pad: [0, 10, 10, 10] }, [
      navItem(c, `${name} · Explorar`, { ...(active === "explorar" ? { estado: "ativo" } : {}), rotulo: "Explorar", comContagem: true, contagem: explore }, GLOBE),
      navItem(c, `${name} · Federações`, { ...(active === "federacoes" ? { estado: "ativo" } : {}), rotulo: "Federações (F2P)", comContagem: true, contagem: federation }, NETWORK),
    ]),
    { type: "frame", name: `${name} · espaço`, width: "fill", height: "fill" },
    hr(c, `${name} · divisória do rodapé`),
    col(`${name} · rodapé`, { w: "fill", gap: 6, pad: 10 }, [
      navItem(c, `${name} · Importar`, { rotulo: "Importar arquivos" }, UPLOAD),
      inst(c, "perfil", `${name} · Perfil`, { nome: "Leonardo", detalhe: "Admin · time Leonardo" }),
    ]),
  ]);
}


// ------------------------------------------------------------------ Suas bibliotecas
function announced(c, name, { title, detail, action, disabled }) {
  const b = action === "Retirar" ? button(c, `${name} · Retirar`, "Retirar", "secundario-pequeno") : button(c, `${name} · Anunciar`, "Anunciar…", "primario-pequeno");
  return row(`${name} (novo: linha de biblioteca anunciada)`, { w: "fill", gap: 10, pad: [10, 12, 10, 12], radius: 8, fill: c.tile, stroke: { color: c.line, width: 1 } }, [
    icon(c, `${name} · ícone`, LIB, 18, c.sel),
    col(`${name} · textos`, { w: "fill", gap: 2 }, [
      T(`${name} · nome`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
      muted(c, `${name} · detalhe`, detail, { width: "fill" }),
    ]),
    disabled ? off(b) : b,
  ]);
}
function yours(c, name, { admin = true } = {}) {
  return [
    inst(c, "alternador", `${name} · abas`, { n: "2", ativo: "2", o1: "Galeria", o2: "Suas bibliotecas (1)" }, { width: "fill" }),
    note(c, `${name} · texto`, "Anunciar põe no tópico o nome, a descrição, as tags, a licença e a sua chave de publicador. O pacote só sai quando alguém instala."),
    ...(admin ? [] : [inst(c, "nota-inspector", `${name} · só admin`, { tom: "info", texto: "Só um admin do time anuncia ou retira. Peça para Leonardo (admin)." })]),
    announced(c, `${name} · Marca`, { title: "Marca Paprika · v3", detail: "Anunciada · ui, marca · CC-BY-4.0 · último anúncio há 2 h", action: "Retirar", disabled: !admin }),
    announced(c, `${name} · Ícones`, { title: "Ícones Paprika · v1", detail: "Só neste Paprika", action: "Anunciar", disabled: !admin }),
    announced(c, `${name} · Rascunho`, { title: "Rascunho de botões", detail: "Sem versão publicada: publique uma versão antes", action: "Anunciar", disabled: true }),
  ];
}
function yoursPage(c) {
  return row("Suas · página", { gap: 0, fill: c.bg, radius: 12, stroke: { color: c.line, width: 1 }, align: "start", clip: true }, [
    sidebar(c, "Suas · lateral", { active: "explorar", explore: "ligado", federation: "ligada", h: 520 }),
    col("Suas · conteúdo", { w: 700, gap: 14, pad: 24 }, [
      row("Suas · topo", { w: "fill", gap: 8 }, [
        T("Suas · título", "Explorar", { width: "fill", fontSize: 22, fontWeight: 700, color: c.ink }),
        status(c, "Suas · estado", "14 pares · atualizado há 2 min", true),
      ]),
      ...yours(c, "Suas"),
    ]),
  ]);
}
function tagChip(c, name, text) {
  return row(`${name} (novo: tag removível)`, { gap: 4, pad: [3, 6, 3, 10], radius: 999, fill: c.code, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · texto`, text, { fontSize: 12, fontWeight: 600, color: c.ink }),
    icon(c, `${name} · remover`, X, 12, c.muted),
  ]);
}
function announceDialog(c) {
  return col("Anunciar", { w: "fill", gap: 16 }, [
    { ...dialog(c, "Anunciar · diálogo", "Anunciar Ícones Paprika no Explorar", [
      note(c, "Anunciar · texto", "Quem está no tópico passa a ver esta biblioteca e pode instalá-la, só leitura. Cada versão nova é anunciada sozinha, e o anúncio se repete todo dia.", { fontSize: 13, color: c.ink }),
      label(c, "Anunciar · tags · rótulo", "TAGS (ATÉ 8)"),
      col("Anunciar · tags (novo: campo de tags)", { w: "fill", gap: 8 }, [
        row("Anunciar · tags · lista", { gap: 6 }, [tagChip(c, "Anunciar · tag ícones", "ícones"), tagChip(c, "Anunciar · tag traço", "traço")]),
        inst(c, "campo-busca", "Anunciar · tags · campo", { estado: "foco", conteudo: "valor", valor: "marca", atalho: false }, { width: "fill" }),
        muted(c, "Anunciar · tags · dica", "Letras minúsculas, números e hífen. Enter adiciona.", { width: "fill" }),
      ]),
      label(c, "Anunciar · licença · rótulo", "LICENÇA"),
      inst(c, "select", "Anunciar · licença", { valor: "CC-BY-4.0" }),
      kv(c, "Anunciar · chave", "Chave", "ed25519 · 3F9A 21C0 … 7BC2", 12),
      inst(c, "nota-inspector", "Anunciar · aviso", { tom: "aviso", texto: "Retirar para de anunciar, mas o que já saiu continua visível por até 7 dias." }),
      slack("Anunciar · diálogo"),
    ], [button(c, "Anunciar · Cancelar", "Cancelar", "secundario"), button(c, "Anunciar · Anunciar", "Anunciar", "primario")]), height: 600 },
    inst(c, "toast-status", "Anunciar · toast", { status: "info", titulo: "Ícones Paprika anunciada", descricao: "Vai para o tópico em instantes.", comDescricao: true, fechar: true }),
    slack("Anunciar"),
  ]);
}
function withdraw(c) {
  return col("Retirar", { w: "fill", gap: 16 }, [
    dialog(c, "Retirar · diálogo", "Retirar Marca Paprika do Explorar?", [
      note(c, "Retirar · texto", "Este Paprika para de anunciar a biblioteca agora. O gossip não desfaz anúncios: o que já saiu expira em até 7 dias. Quem instalou fica com a cópia.", { fontSize: 13, color: c.ink }),
    ], [button(c, "Retirar · Cancelar", "Cancelar", "secundario"), button(c, "Retirar · Retirar", "Retirar", "destrutivo")]),
    slack("Retirar"),
  ]);
}
function memberView(c) {
  return col("Membro", { w: "fill", h: 420, gap: 12, pad: 16, radius: 12, fill: c.bg, stroke: { color: c.line, width: 1 } }, [...yours(c, "Membro", { admin: false }), slack("Membro")]);
}

function scenarios(c) {
  return [
    [
      { w: 956, title: "1 · Suas bibliotecas", text: "Nova aba na página Explorar, ao lado da galeria. Lista as bibliotecas locais: anunciada (tags, licença, último anúncio), só aqui, ou sem versão publicada.", node: yoursPage(c) },
      { w: 480, title: "2 · Anunciar", text: "Tags (até 8) e licença SPDX, como a CLI. Mostra a chave do publicador. Anunciar fecha e avisa num toast.", node: announceDialog(c) },
    ],
    [
      { w: 480, title: "3 · Retirar", text: "Pede confirmação porque não dá para desfazer o que já saiu: os anúncios expiram em até 7 dias.", node: withdraw(c) },
      { w: 700, title: "4 · Membro que não é admin", text: "Vê o que está anunciado, mas Anunciar e Retirar ficam desabilitados, com o motivo.", node: memberView(c) },
    ],
  ];
}

const board = (c) =>
  boardRoot(c, {
    page: PAGE,
    label: "ADR 0020 · PAP-A-174",
    title: "Anunciar no Explorar",
    text: "Anunciar uma biblioteca no Explorar pelo app, sem a CLI: aba Suas bibliotecas na página Explorar, diálogo com tags e licença, Retirar com confirmação. Só admin no modo time; agentes nunca. Controles do guia (p.07): Campo de busca, Item de navegação, Perfil, Botão, Pílula, Cabeçalho de seção, Alternador, Nota do inspector, Toast de status e Menu dropdown. Novos: linha de biblioteca anunciada e campo de tags.",
  }, scenarios(c));

await drawBoard(call, { page: PAGE, ticket: TICKET, png: args.png, file: "anunciar-explorar" }, Object.values(THEMES), board);
await close();
