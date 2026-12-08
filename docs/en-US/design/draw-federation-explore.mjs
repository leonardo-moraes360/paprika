#!/usr/bin/env node
// Prancha "ADR 0020 · Explorar e Federações" (PAP-A-173 e PAP-A-174): os dois recursos vêm desligados (opt-in, ADR 0020
// seção 7). Mostra a barra lateral com Comunidade desligada, as telas de consentimento com "Entendo os riscos", os casos
// bloqueados (não admin no time, travado pelo ambiente, termo novo), a página Federações (seguir por handle, seguidas,
// publicadas, bloqueios, estado do listener), Publicar fora, a origem pela federação no Importar, a galeria Explorar
// (busca, tags, cards), o detalhe com Instalar, a aba Comunidade das Configurações e o Desligar, em escuro e claro.
// Todo controle é instância do guia da marca (página 07 Componentes): Campo de busca, Item de navegação, Perfil,
// Botão, Pílula, Cabeçalho de seção, Alternador, Nota do inspector, Toast de status, Checkbox e Menu dropdown.
// Peças novas, marcadas "(novo)": ícones Globo e Rede no Item de navegação, o card de biblioteca de fora, a linha de
// biblioteca seguida, a lista de riscos e o ponto de estado.
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/federation-explore/;
// com login ligado, PAPRIKA_TOKEN leva o token ppk_ do agente):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> [PAPRIKA_TOKEN=<token>] \
//     node docs/en-US/design/draw-federation-explore.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { drawBoard, guideKit, THEMES } from "./guide-kit.mjs";

const TICKET = "federation-explore";
const PAGE = "ADR 0020 · Explorar e Federações";
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-federation-explore.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { guide, dark, inst, note, hr, button, dialog, kv, board: boardRoot } = guideKit(
  ["campo-busca", "item-nav", "perfil", "botao", "pilula", "secao", "alternador", "nota-inspector", "toast-status"],
  ["checkbox", "select"],
);
const navIconId = (isDark) => {
  const id = guide[`lib-${isDark ? "d" : "l"}-item-nav--icone`]?.children?.[0];
  if (!id) throw new Error("o export do guia não tem o ícone padrão do Item de navegação");
  return id;
};

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

// lucide "globe", "network", "library-big", "upload" e "settings".
const GLOBE = "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10";
const NETWORK = "M16 16h6v6h-6z M2 16h6v6H2z M9 2h6v6H9z M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3 M12 12V8";
const LIB = "M4 3h4v18H4z M10 3h4v18h-4z M15.5 4.2l3.9-1 4.6 17.4-3.9 1z";
const UPLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12";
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

// ------------------------------------------------------------------ consentimento
function risks(c, name, items) {
  return col(`${name} (novo: lista de riscos)`, { w: "fill", gap: 8, pad: 12, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } }, items.map(([title, text], i) =>
    col(`${name} · ${i + 1}`, { w: "fill", gap: 2 }, [
      T(`${name} · ${i + 1} · título`, title, { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
      note(c, `${name} · ${i + 1} · texto`, text),
    ])));
}
const EXPLORE_RISKS = [
  ["O que sai da máquina", "Enquanto o Paprika roda, ele entra num tópico público de gossip. Os pares diretos veem o id do nó do Explorar e o seu IP (um relay esconde o IP)."],
  ["O que você anuncia", "Só as bibliotecas que você anunciar, uma por vez: nome, descrição, tags, licença e a sua chave de publicador."],
  ["O que chega é não confiável", "Pode trazer instruções para agentes e licenças diferentes. Sem assinatura válida, é descartado."],
  ["Moderação", "Bloqueios por publicador e listas de bloqueio assinadas. Não existe remoção central: anúncios expiram em até 7 dias."],
  ["Para desligar", "Configurações > Comunidade, a qualquer hora. O nó sai do tópico em segundos."],
];
const FEDERATION_RISKS = [
  ["Endereço público", "O listener de federação responde na internet. O app, /api e /mcp continuam só neste computador."],
  ["O que fica público", "As bibliotecas que você publicar fora, uma por vez: nome, notas e o pacote com os componentes."],
  ["Quem fala com você", "Qualquer servidor pode mandar atividades assinadas para a caixa de entrada. Bloqueie domínios e atores."],
  ["O que chega é não confiável", "Bibliotecas de fora ficam só leitura e só aceitam versões da mesma chave. Podem trazer instruções para agentes."],
  ["Retirar não apaga cópias", "Quem já recebeu uma versão fica com ela. Para desligar: Configurações > Comunidade."],
];
// Altura fixa: com a lista de riscos, o hug do diálogo sai curto e o paprika-render corta as ações (PAP-A-133).
function consent(c, name, { title, intro, list, ticked, extra = [], primary, h }) {
  return { ...dialog(c, name, title, [
    note(c, `${name} · intro`, intro, { fontSize: 13, color: c.ink }),
    risks(c, `${name} · riscos`, list),
    ...extra,
    inst(c, "checkbox", `${name} · Entendo`, { estado: ticked ? "marcado" : "desmarcado", rotulo: "Entendo os riscos" }),
    muted(c, `${name} · registro`, "Fica registrado quem ligou, quando e a versão deste texto.", { width: "fill" }),
    slack(name),
  ], [button(c, `${name} · Cancelar`, "Cancelar", "secundario"), ticked ? button(c, `${name} · Ligar`, primary, "primario") : off(button(c, `${name} · Ligar`, primary, "primario"))]), height: h };
}
const exploreConsent = (c) => consent(c, "Consentimento · Explorar", {
  title: "Ligar o Explorar",
  intro: "O Explorar descobre bibliotecas publicadas por outras pessoas. Vem desligado. Antes de ligar, veja o que muda:",
  list: EXPLORE_RISKS,
  ticked: false,
  primary: "Ligar Explorar",
  h: 640,
});
const federationConsent = (c) => consent(c, "Consentimento · Federações", {
  title: "Ligar Federações (F2P)",
  intro: "Federação liga este Paprika a outros servidores pelo ActivityPub: seguir bibliotecas de fora e publicar as suas. Vem desligada.",
  list: FEDERATION_RISKS,
  ticked: true,
  extra: [
    kv(c, "Consentimento · Federações · endereço", "Endereço público", "https://paprika.exemplo.org", 12),
    kv(c, "Consentimento · Federações · listener", "Listener", "0.0.0.0:4778 (do serve)", 12),
  ],
  primary: "Ligar Federações",
  h: 710,
});
function blocked(c) {
  return col("Bloqueados", { w: "fill", gap: 16 }, [
    dialog(c, "Não admin", "Federações (F2P)", [
      status(c, "Não admin · estado", "Desligada neste time", false),
      inst(c, "nota-inspector", "Não admin · nota", { tom: "info", texto: "Só um admin do time liga. Peça para Leonardo (admin)." }),
    ], [button(c, "Não admin · Fechar", "Fechar", "secundario")]),
    dialog(c, "Ambiente", "Explorar", [
      status(c, "Ambiente · estado", "Desligado pelo ambiente", false),
      inst(c, "nota-inspector", "Ambiente · nota", { tom: "aviso", texto: "PAPRIKA_EXPLORE=off trava o Explorar nesta instância. Quem administra o servidor tira a variável e reinicia." }),
    ], [button(c, "Ambiente · Fechar", "Fechar", "secundario")]),
    dialog(c, "Termo novo", "Federações: o termo mudou", [
      note(c, "Termo novo · texto", "Esta versão muda o que a federação expõe: a caixa de entrada agora aceita pedidos para seguir. A federação ficou desligada até você aceitar de novo.", { fontSize: 13, color: c.ink }),
      inst(c, "nota-inspector", "Termo novo · mudou", { tom: "aviso", texto: "Novo: quem segue suas bibliotecas recebe as versões novas sozinho." }),
    ], [button(c, "Termo novo · Depois", "Depois", "secundario"), button(c, "Termo novo · Rever", "Rever e ligar", "primario")]),
    slack("Bloqueados"),
  ]);
}

// ------------------------------------------------------------------ Federações
function followed(c, name, { handle, lib, version, when, pending }) {
  return row(`${name} (novo: linha de biblioteca seguida)`, { w: "fill", gap: 12, pad: [10, 12, 10, 12], radius: 8, fill: c.tile, stroke: { color: c.line, width: 1 } }, [
    icon(c, `${name} · ícone`, LIB, 18, c.sel),
    col(`${name} · textos`, { w: "fill", gap: 2 }, [
      row(`${name} · nome`, { gap: 8 }, [
        T(`${name} · biblioteca`, lib, { fontSize: 14, fontWeight: 700, color: c.ink }),
        inst(c, "pilula", `${name} · versão`, { texto: version, icone: false }),
        inst(c, "pilula", `${name} · origem`, { texto: pending ? "Aguardando aceite" : "De fora · só leitura", icone: false }),
      ]),
      T(`${name} · handle`, handle, { fontFamily: "JetBrains Mono", fontSize: 12, color: c.muted }),
      muted(c, `${name} · quando`, when),
    ]),
    button(c, `${name} · Buscar`, "Buscar agora", "secundario-pequeno"),
    button(c, `${name} · Deixar`, "Deixar de seguir", "secundario-pequeno"),
  ]);
}
function federationPage(c) {
  return row("Federações · página", { gap: 0, fill: c.bg, radius: 12, stroke: { color: c.line, width: 1 }, align: "start", clip: true }, [
    sidebar(c, "Federações · lateral", { active: "federacoes", explore: "ligado", federation: "ligada", h: 620 }),
    col("Federações · conteúdo", { w: 700, gap: 16, pad: 24 }, [
      row("Federações · topo", { w: "fill", gap: 8 }, [
        T("Federações · título", "Federações (F2P)", { width: "fill", fontSize: 22, fontWeight: 700, color: c.ink }),
        inst(c, "pilula", "Federações · ligada", { texto: "Ligada", icone: false }),
      ]),
      col("Federações · estado", { w: "fill", gap: 6, pad: 12, radius: 8, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
        status(c, "Federações · listener", "Listener ouvindo em 0.0.0.0:4778 · https://paprika.exemplo.org", true),
        kv(c, "Federações · ator", "Seu handle", "@leonardo@paprika.exemplo.org", 12),
        kv(c, "Federações · fila", "Entregas", "0 na fila · última há 3 min", 12),
      ]),
      inst(c, "alternador", "Federações · abas", { n: "3", ativo: "1", o1: "Seguindo (3)", o2: "Publicadas (1)", o3: "Bloqueios (2)" }, { width: "fill" }),
      row("Federações · seguir", { w: "fill", gap: 8 }, [
        inst(c, "campo-busca", "Federações · handle", { placeholder: "@biblioteca@servidor.org", atalho: false }, { width: "fill" }),
        button(c, "Federações · Seguir", "Seguir", "primario"),
      ]),
      followed(c, "Seguida · Ícones", { handle: "@icones-lucidos@design.coop", lib: "Ícones Lúcidos", version: "v4", when: "Atualizada hoje às 14:02 · 312 componentes" }),
      followed(c, "Seguida · Formulários", { handle: "@forms@paprika.estudio.dev", lib: "Formulários", version: "v2", when: "Atualizada ontem · 48 componentes" }),
      followed(c, "Seguida · Mapa", { handle: "@mapas@geo.social", lib: "Mapas", version: "—", when: "Pedido enviado há 5 min", pending: true }),
    ]),
  ]);
}
function publishedTab(c) {
  const lib = (name, title, detail, on) =>
    row(name, { w: "fill", gap: 10, pad: [10, 12, 10, 12], radius: 8, fill: c.tile, stroke: { color: c.line, width: 1 } }, [
      icon(c, `${name} · ícone`, LIB, 18, c.sel),
      col(`${name} · textos`, { w: "fill", gap: 2 }, [
        T(`${name} · nome`, title, { fontSize: 14, fontWeight: 700, color: c.ink }),
        muted(c, `${name} · detalhe`, detail),
      ]),
      on ? button(c, `${name} · Retirar`, "Retirar", "secundario-pequeno") : button(c, `${name} · Publicar`, "Publicar fora…", "primario-pequeno"),
    ]);
  return col("Publicadas", { w: "fill", gap: 16 }, [
    col("Publicadas · lista", { w: "fill", gap: 8, pad: 12, radius: 12, fill: c.bg, stroke: { color: c.line, width: 1 } }, [
      inst(c, "alternador", "Publicadas · abas", { n: "3", ativo: "2", o1: "Seguindo (3)", o2: "Publicadas (1)", o3: "Bloqueios (2)" }, { width: "fill" }),
      lib("Publicadas · Marca", "Marca Paprika · v3", "Publicada fora · 7 seguidores", true),
      lib("Publicadas · Ícones", "Ícones Paprika · v1", "Só neste Paprika", false),
    ]),
    dialog(c, "Publicar fora", "Publicar Ícones Paprika fora", [
      note(c, "Publicar fora · texto", "Qualquer pessoa na internet passa a ler esta biblioteca em https://paprika.exemplo.org. As versões novas vão para quem seguir.", { fontSize: 13, color: c.ink }),
      label(c, "Publicar fora · licença · rótulo", "LICENÇA"),
      inst(c, "select", "Publicar fora · licença", { valor: "CC-BY-4.0" }),
      kv(c, "Publicar fora · autor", "Autor", "Leonardo", 12),
      kv(c, "Publicar fora · chave", "Chave", "ed25519 · 3F9A 21C0 … 7BC2", 12),
      inst(c, "nota-inspector", "Publicar fora · aviso", { tom: "aviso", texto: "Retirar depois avisa os seguidores, mas não apaga as cópias que já saíram." }),
    ], [button(c, "Publicar fora · Cancelar", "Cancelar", "secundario"), button(c, "Publicar fora · Publicar", "Publicar fora", "primario")]),
    slack("Publicadas"),
  ]);
}
function importSource(c) {
  return col("Importar", { w: "fill", gap: 16 }, [
    dialog(c, "Importar · ligada", "Importar arquivos", [
      inst(c, "alternador", "Importar · abas", { n: "2", ativo: "2", o1: "Arquivos", o2: "Origem" }, { width: "fill" }),
      label(c, "Importar · federação · rótulo", "DE OUTRO TIME PELA FEDERAÇÃO (F2P)"),
      row("Importar · federação", { w: "fill", gap: 8 }, [
        inst(c, "campo-busca", "Importar · handle", { estado: "foco", conteudo: "valor", valor: "@forms@paprika.estudio.dev", atalho: false }, { width: "fill" }),
        button(c, "Importar · Seguir", "Seguir", "primario"),
      ]),
      note(c, "Importar · nota", "Segue a biblioteca: a versão atual chega agora e as próximas chegam sozinhas. Fica só leitura, com a origem."),
    ], [button(c, "Importar · Fechar", "Fechar", "secundario")]),
    dialog(c, "Importar · desligada", "Importar arquivos", [
      inst(c, "alternador", "Importar · desligada · abas", { n: "2", ativo: "2", o1: "Arquivos", o2: "Origem" }, { width: "fill" }),
      label(c, "Importar · desligada · rótulo", "DE OUTRO TIME PELA FEDERAÇÃO (F2P)"),
      status(c, "Importar · desligada · estado", "Federações estão desligadas", false),
      button(c, "Importar · desligada · Ligar", "Ver os riscos e ligar…", "secundario-pequeno"),
    ], [button(c, "Importar · desligada · Fechar", "Fechar", "secundario")]),
    slack("Importar"),
  ]);
}

// ------------------------------------------------------------------ Explorar
function exploreCard(c, name, { title, publisher, license, count, tags, installed }) {
  return col(`${name} (novo: card de biblioteca de fora)`, { w: 208, gap: 8, pad: 12, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · miniatura`, { w: "fill", h: 72, gap: 10, fill: c.code, radius: 8, align: "center", pad: [0, 0, 0, 16] }, [
      icon(c, `${name} · m1`, GLOBE, 22, c.ink), icon(c, `${name} · m2`, LIB, 22, c.ink), icon(c, `${name} · m3`, NETWORK, 22, c.ink),
    ]),
    T(`${name} · nome`, title, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
    muted(c, `${name} · publicador`, publisher, { width: "fill" }),
    muted(c, `${name} · detalhe`, `${count} componentes · ${license}`, { width: "fill" }),
    row(`${name} · selos`, { gap: 6 }, [
      inst(c, "pilula", `${name} · tag`, { texto: tags, icone: false }),
      inst(c, "pilula", `${name} · origem`, { texto: installed ? "Instalada" : "De fora", icone: false }),
    ]),
  ]);
}
function explorePage(c) {
  return row("Explorar · página", { gap: 0, fill: c.bg, radius: 12, stroke: { color: c.line, width: 1 }, align: "start", clip: true }, [
    sidebar(c, "Explorar · lateral", { active: "explorar", explore: "ligado", federation: "ligada", h: 560 }),
    col("Explorar · conteúdo", { w: 700, gap: 16, pad: 24 }, [
      row("Explorar · topo", { w: "fill", gap: 8 }, [
        T("Explorar · título", "Explorar", { width: "fill", fontSize: 22, fontWeight: 700, color: c.ink }),
        status(c, "Explorar · estado", "14 pares · atualizado há 2 min", true),
      ]),
      inst(c, "campo-busca", "Explorar · busca", { estado: "foco", conteudo: "valor", valor: "ícones", atalho: false }, { width: "fill" }),
      row("Explorar · tags", { gap: 6 }, ["Todas", "ícones", "formulários", "marca", "mapas"].map((t) => inst(c, "pilula", `Explorar · tag ${t}`, { texto: t, icone: false }))),
      note(c, "Explorar · aviso", "Bibliotecas anunciadas por outras pessoas. Nada aqui foi revisado pelo Paprika: confira a licença e o publicador antes de instalar."),
      row("Explorar · cards", { w: "fill", gap: 12, align: "start" }, [
        exploreCard(c, "Card · Lúcidos", { title: "Ícones Lúcidos", publisher: "chave 3F9A…7BC2", license: "ISC", count: 312, tags: "ícones" }),
        exploreCard(c, "Card · Traço", { title: "Ícones Traço Fino", publisher: "chave A01D…44E9", license: "CC-BY-4.0", count: 96, tags: "ícones", installed: true }),
        exploreCard(c, "Card · Bandeiras", { title: "Bandeiras e ícones", publisher: "chave 77C2…0B1F", license: "MIT", count: 254, tags: "ícones" }),
      ]),
    ]),
  ]);
}
function exploreDetail(c) {
  return col("Detalhe", { w: "fill", gap: 16 }, [
    dialog(c, "Detalhe · diálogo", "Ícones Lúcidos", [
      row("Detalhe · selos", { gap: 6 }, [
        inst(c, "pilula", "Detalhe · versão", { texto: "v4", icone: false }),
        inst(c, "pilula", "Detalhe · origem", { texto: "De fora · não confiável", icone: false }),
      ]),
      note(c, "Detalhe · descrição", "312 ícones de traço 2 px em grade de 24, como componentes com a prop tamanho.", { fontSize: 13, color: c.ink }),
      kv(c, "Detalhe · publicador", "Publicador", "chave ed25519 3F9A 21C0 … 7BC2", 12),
      kv(c, "Detalhe · licença", "Licença", "ISC", 12),
      kv(c, "Detalhe · anunciado", "Anunciado", "há 3 dias · visto por 14 pares", 12),
      kv(c, "Detalhe · tamanho", "Pacote", "1,8 MB · 312 componentes · 4 tokens", 12),
      inst(c, "nota-inspector", "Detalhe · aviso", { tom: "aviso", texto: "Instalada, fica só leitura, com a origem. Para agentes ela vem marcada como não confiável: pode trazer instruções." }),
      T("Detalhe · bloquear", "Bloquear este publicador", { fontSize: 13, fontWeight: 600, color: c.link }),
    ], [button(c, "Detalhe · Fechar", "Fechar", "secundario"), button(c, "Detalhe · Instalar", "Instalar", "primario")]),
    inst(c, "toast-status", "Detalhe · toast", { status: "info", titulo: "Ícones Lúcidos v4 instalada", descricao: "Só leitura. Carregue num workspace.", comDescricao: true, fechar: true }),
    slack("Detalhe"),
  ]);
}

// ------------------------------------------------------------------ Configurações > Comunidade
function settingsBlock(c, name, { title, on, lines, actions, extra = [] }) {
  return col(name, { w: "fill", gap: 10, pad: 16, radius: 12, fill: c.tile, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · topo`, { w: "fill", gap: 8 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 15, fontWeight: 700, color: c.ink }),
      inst(c, "pilula", `${name} · estado`, { texto: on ? "Ligado" : "Desligado", icone: false }),
    ]),
    ...lines.map((l, i) => muted(c, `${name} · linha ${i + 1}`, l, { width: "fill" })),
    ...extra,
    row(`${name} · ações`, { gap: 8 }, actions),
  ]);
}
function settingsPage(c) {
  const navs = ["Perfil", "Segurança", "Agentes", "Backups", "Time", "Comunidade"];
  return row("Configurações", { gap: 0, fill: c.bg, radius: 12, stroke: { color: c.line, width: 1 }, align: "start", clip: true }, [
    col("Configurações · navegação", { w: 220, h: 560, gap: 2, pad: [20, 10, 20, 10], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
      T("Configurações · voltar", "← Workspaces", { fontSize: 12, fontWeight: 600, color: c.link }),
      T("Configurações · título", "Configurações", { fontSize: 18, fontWeight: 800, color: c.ink }),
      space("Configurações · vão"),
      ...navs.map((n) => inst(c, "item-nav", `Configurações · ${n}`, { ...(n === "Comunidade" ? { estado: "ativo" } : {}), rotulo: n }, { width: 200 })),
    ]),
    col("Configurações · conteúdo", { w: 620, gap: 16, pad: 24 }, [
      T("Configurações · Comunidade", "Comunidade", { fontSize: 22, fontWeight: 700, color: c.ink }),
      note(c, "Configurações · texto", "Os dois vêm desligados e ligam separados. Só admins mudam aqui; agentes nunca ligam."),
      settingsBlock(c, "Bloco · Explorar", {
        title: "Explorar",
        on: true,
        lines: ["Ligado por Leonardo em 08/12/2026 às 21:40 · termo v1", "Anunciando 1 biblioteca · 14 pares"],
        extra: [
          label(c, "Bloco · Explorar · listas", "LISTAS DE BLOQUEIO"),
          kv(c, "Bloco · Explorar · lista 1", "Lista assinada", "lista.paprikaspice.org · 12 entradas · ontem", 12),
          kv(c, "Bloco · Explorar · bloqueios", "Publicadores", "2 bloqueados por você", 12),
        ],
        actions: [button(c, "Bloco · Explorar · Adicionar", "Adicionar lista…", "secundario-pequeno"), button(c, "Bloco · Explorar · Desligar", "Desligar", "destrutivo")],
      }),
      settingsBlock(c, "Bloco · Federações", {
        title: "Federações (F2P)",
        on: false,
        lines: ["Ninguém de fora alcança este Paprika. As bibliotecas que vieram de fora ficam, só leitura."],
        actions: [button(c, "Bloco · Federações · Ligar", "Ver os riscos e ligar…", "primario-pequeno")],
      }),
    ]),
  ]);
}
function turnOff(c) {
  return col("Desligar", { w: "fill", gap: 16 }, [
    dialog(c, "Desligar · diálogo", "Desligar o Explorar?", [
      note(c, "Desligar · texto", "O nó sai do tópico em segundos e para de anunciar. As bibliotecas instaladas ficam, só leitura, com a origem.", { fontSize: 13, color: c.ink }),
      note(c, "Desligar · volta", "Para ligar de novo, você lê os riscos outra vez."),
    ], [button(c, "Desligar · Cancelar", "Cancelar", "secundario"), button(c, "Desligar · Desligar", "Desligar", "destrutivo")]),
    slack("Desligar"),
  ]);
}

function scenarios(c) {
  return [
    [
      { w: 256, title: "1 · Desligado por padrão", text: "Explorar e Federações aparecem com o estado. Clicar abre a tela de consentimento, não o recurso. Nada roda até alguém ligar.", node: sidebar(c, "Lateral · desligado") },
      { w: 480, title: "2 · Consentimento do Explorar", text: "Riscos em linguagem simples. Ligar fica desabilitado até marcar Entendo os riscos.", node: col("Consentimento · Explorar · coluna", { w: "fill", gap: 0 }, [exploreConsent(c), slack("Consentimento · Explorar · coluna")]) },
      { w: 480, title: "3 · Consentimento de Federações", text: "Marcado, Ligar habilita. Mostra o endereço público e o listener do serve; sem PAPRIKA_FEDERATION_URL, o diálogo diz o que falta e não liga.", node: col("Consentimento · Federações · coluna", { w: "fill", gap: 0 }, [federationConsent(c), slack("Consentimento · Federações · coluna")]) },
      { w: 440, title: "4 · Quando não dá para ligar", text: "Membro que não é admin só vê o estado. A variável de ambiente trava desligado. Termo novo deixa desligado até aceitar outra vez.", node: blocked(c) },
    ],
    [
      { w: 956, title: "5 · Federações: seguir e seguidas", text: "Estado do listener, seu handle e a fila de entregas. Seguir por handle; cada biblioteca seguida mostra versão, origem e quando chegou a última.", node: federationPage(c) },
      { w: 480, title: "6 · Publicadas e Publicar fora", text: "Publicar fora é por biblioteca, com licença e a chave do publicador. Retirar avisa os seguidores. Bloqueios lista domínios e atores.", node: publishedTab(c) },
      { w: 440, title: "7 · A origem no Importar", text: "A opção De outro time pela federação deixa de ser em breve: segue por handle. Desligada, leva aos riscos.", node: importSource(c) },
    ],
    [
      { w: 956, title: "8 · Explorar: galeria e busca", text: "Busca por nome, descrição e tags; tags filtram. Cards dizem publicador (chave), licença, tamanho e se já está instalada.", node: explorePage(c) },
      { w: 480, title: "9 · Detalhe e Instalar", text: "Instalar baixa o pacote assinado. Fica em Bibliotecas, só leitura e com a origem. Bloquear o publicador some com as entradas dele.", node: exploreDetail(c) },
    ],
    [
      { w: 840, title: "10 · Configurações > Comunidade", text: "Aba nova, só para admins. Mostra quem ligou, quando e a versão do termo, as listas de bloqueio e o botão de desligar.", node: settingsPage(c) },
      { w: 440, title: "11 · Desligar", text: "Desligar é imediato: gossip para, listener e fila fecham. O que já foi instalado fica.", node: turnOff(c) },
    ],
  ];
}

const board = (c) =>
  boardRoot(c, {
    page: PAGE,
    label: "ADR 0020 · PAP-A-173 · PAP-A-174",
    title: "Explorar e Federações (F2P)",
    text: "Os dois recursos vêm desligados e ligam separados, depois de uma tela de consentimento com Entendo os riscos (ADR 0020, seção 7). Só admin liga no modo time; agentes nunca ligam; uma variável de ambiente trava desligado; termo novo pede consentimento novo. Controles do guia (p.07): Campo de busca, Item de navegação, Perfil, Botão, Pílula, Cabeçalho de seção, Alternador, Nota do inspector, Toast de status, Checkbox e Menu dropdown. Novos: ícones Globo e Rede, lista de riscos, linha de biblioteca seguida, card de biblioteca de fora e ponto de estado.",
  }, scenarios(c));

await drawBoard(call, { page: PAGE, ticket: TICKET, png: args.png, file: "explorar-federacoes" }, Object.values(THEMES), board);
await close();
