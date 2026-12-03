#!/usr/bin/env node
// Prancha "ADR 0007 · Bibliotecas" (PAP-A-148): Bibliotecas na barra lateral do overview, a biblioteca aberta no canvas,
// Carregar biblioteca… e o painel Bibliotecas, a linha De: <biblioteca> com Abrir na biblioteca e o aviso de somente
// leitura, a barra Voltar para <workspace>, Publicar versão e Atualização disponível, em escuro e claro. Todo controle é
// instância do guia da marca (página 07 Componentes): Campo de busca, Item de navegação, Perfil, Botão, Pílula, Caminho,
// Cabeçalho de seção, Item de página, Item de menu, Checkbox, Menu dropdown, Toast de status, Nota do inspector, Área de
// texto e Dica. Peças novas, marcadas "(novo)": o ícone de biblioteca, o card de biblioteca, a linha De:, a barra de
// voltar, o selo Compartilhado na moldura do componente e a linha de mudança.
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/libraries/):
//   PAPRIKA_GUIDE_EXPORT=<export do workspace com o guia .paprika.json> \
//     node docs/en-US/design/draw-libraries.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { drawBoard, guideKit, THEMES } from "./guide-kit.mjs";

const TICKET = "libraries";
const PAGE = "ADR 0007 · Bibliotecas";
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-libraries.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { dark, inst, note, hr, button, dialog, kv, board: boardRoot } = guideKit(
  ["campo-busca", "item-nav", "perfil", "botao", "pilula", "caminho", "secao", "item-pagina", "toast-status", "nota-inspector", "area-texto", "dica"],
  ["menu-item", "checkbox", "select"],
);

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

// lucide "library-big" (biblioteca) e "arrow-left" (voltar).
const LIB_ICON = "M4 3h4v18H4z M10 3h4v18h-4z M15.5 4.2l3.9-1 4.6 17.4-3.9 1z";
const BACK_ICON = "M12 19l-7-7 7-7 M19 12H5";
const tone = (c) => (dark(c) ? { add: "#3FB27F", change: "#E0A43B", remove: "#F07A6F" } : { add: "#1F7A4D", change: "#8A5A00", remove: "#B23A2F" });
const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 700, letterSpacing: 0.8, color: c.muted });
const space = (name) => ({ type: "frame", name, width: "fill", height: 1 });
const icon = (c, name, d, size = 16, color = c.muted) => ({ type: "path", name: `${name} (novo: ícone)`, width: size, height: size, viewBox: [0, 0, 24, 24], d, stroke: { color, width: 2 }, strokeCap: "round", strokeJoin: "round" });

/** Item de navegação do guia com o ícone padrão escondido e o ícone de biblioteca por cima. */
function navLib(c, name, props, w) {
  return {
    type: "frame", name, width: w, height: 32,
    children: [
      inst(c, "item-nav", `${name} · item`, props, { x: 0, y: 0, width: w, overrides: { [dark(c) ? "swsg5fh62u" : "zmmpeefbod"]: { visible: false } } }),
      { ...icon(c, `${name} · ícone`, LIB_ICON, 16, props.estado === "ativo" ? c.ink : c.muted), x: 10, y: 8 },
    ],
  };
}

// ------------------------------------------------------------------ 1 · overview
function sidebar(c, name) {
  return col(name, { w: 256, h: 520, gap: 0, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    col(`${name} · topo`, { w: "fill", gap: 2, pad: 10 }, [
      inst(c, "campo-busca", `${name} · Busca`, { placeholder: "Buscar", atalho: true }),
      inst(c, "item-nav", `${name} · Workspaces`, { rotulo: "Workspaces", comContagem: true, contagem: "1" }),
      navLib(c, `${name} · Bibliotecas`, { estado: "ativo", rotulo: "Bibliotecas", comContagem: true, contagem: "2" }, 236),
      inst(c, "item-nav", `${name} · Arquivados`, { rotulo: "Arquivados", comContagem: true, contagem: "8" }),
    ]),
    hr(c, `${name} · divisória`),
    { type: "frame", name: `${name} · espaço`, width: "fill", height: "fill" },
    col(`${name} · rodapé`, { w: "fill", gap: 6, pad: 10 }, [inst(c, "perfil", `${name} · Perfil`, { nome: "Leonardo", detalhe: "Local" })]),
  ]);
}
function libCard(c, name, lib) {
  return col(`${name} (novo: card de biblioteca)`, { w: 280, gap: 10, pad: 12, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · miniatura`, { w: "fill", h: 110, gap: 8, pad: 14, fill: c.code, radius: 8, align: "center" }, lib.thumb),
    row(`${name} · título`, { w: "fill", gap: 8 }, [
      icon(c, `${name} · ícone`, LIB_ICON, 16, c.sel),
      T(`${name} · nome`, lib.name, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
      inst(c, "pilula", `${name} · versão`, { texto: lib.version, icone: false }),
    ]),
    T(`${name} · componentes`, lib.count, { fontSize: 12, color: c.muted }),
    T(`${name} · uso`, lib.used, { fontSize: 12, color: c.muted }),
  ]);
}
function overview(c) {
  return row("Overview", { gap: 0, fill: c.bg, radius: 12, stroke: { color: c.line, width: 1 }, align: "start", clip: true }, [
    sidebar(c, "Overview · lateral"),
    col("Overview · conteúdo", { w: 640, gap: 16, pad: 24 }, [
      row("Overview · topo", { w: "fill", gap: 8 }, [
        T("Overview · título", "Bibliotecas", { width: "fill", fontSize: 22, fontWeight: 700, color: c.ink }),
        button(c, "Overview · Nova", "Nova biblioteca", "primario"),
      ]),
      note(c, "Overview · texto", "Componentes para usar em qualquer workspace. Uma biblioteca abre no canvas como um workspace; nos workspaces que a carregam, os componentes dela são só leitura."),
      row("Overview · cards", { w: "fill", gap: 16, align: "start" }, [
        libCard(c, "Card · Marca", { name: "Marca Paprika", version: "v3", count: "25 componentes · 41 tokens", used: "Carregada em 5 workspaces", thumb: [button(c, "Card · Marca · botão", "Publicar", "primario"), inst(c, "pilula", "Card · Marca · pílula", { texto: "2 abertos", icone: false })] }),
        libCard(c, "Card · Ícones", { name: "Ícones Paprika", version: "v1", count: "16 componentes", used: "Carregada em 2 workspaces", thumb: [icon(c, "Card · Ícones · 1", LIB_ICON, 28, c.ink), icon(c, "Card · Ícones · 2", BACK_ICON, 28, c.ink), icon(c, "Card · Ícones · 3", "M12 5v14 M5 12h14", 28, c.ink)] }),
      ]),
    ]),
  ]);
}

// ------------------------------------------------------------------ 2 · biblioteca aberta
function compTile(c, name, node, { hidden = false, selected = false } = {}) {
  return col(`${name} (novo: moldura do componente)`, { gap: 6, pad: 12, radius: 8, ...(selected ? { stroke: { color: c.sel, width: 1.5 } } : {}) }, [
    row(`${name} · topo`, { gap: 6 }, [
      T(`${name} · nome`, `◆ ${name.replace(/^.* · /, "")}`, { fontSize: 12, fontWeight: 700, color: c.link }),
      inst(c, "pilula", `${name} · selo`, { texto: hidden ? "Oculto (rascunho)" : "Compartilhado", icone: false }),
    ]),
    node,
  ]);
}
function libTopBar(c, name, extra = []) {
  return row(name, { w: "fill", h: 48, gap: 10, pad: [0, 14, 0, 14], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    icon(c, `${name} · ícone`, LIB_ICON, 16, c.sel),
    inst(c, "caminho", `${name} · caminho`, { n: "2", n1: "Bibliotecas", n2: "Marca Paprika" }),
    inst(c, "pilula", `${name} · selo`, { texto: "Biblioteca", icone: false }),
    space(`${name} · espaço`),
    ...extra,
  ]);
}
function libPages(c, name, active) {
  return col(name, { w: 200, h: "fill", gap: 2, pad: [4, 8, 8, 8], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    inst(c, "secao", `${name} · Páginas`, { titulo: "PÁGINAS", acoes: true }),
    ...["Botões", "Campos", "Navegação", "Rascunhos"].map((p) => inst(c, "item-pagina", `${name} · ${p}`, { estado: p === active ? "ativa" : "normal", nome: p })),
  ]);
}
function libraryOpen(c) {
  return col("Biblioteca aberta", { w: "fill", gap: 0, fill: c.code, radius: 12, stroke: { color: c.line, width: 1 }, clip: true }, [
    libTopBar(c, "Biblioteca · barra", [
      T("Biblioteca · mudanças", "4 mudanças desde a v3", { fontSize: 12, color: c.muted }),
      button(c, "Biblioteca · Publicar", "Publicar versão", "primario-pequeno"),
    ]),
    row("Biblioteca · corpo", { w: "fill", h: 320, gap: 0, align: "start" }, [
      libPages(c, "Biblioteca · páginas", "Botões"),
      col("Biblioteca · canvas", { w: "fill", gap: 12, pad: 20 }, [
        row("Biblioteca · canvas · linha 1", { gap: 12, align: "start" }, [
          compTile(c, "Comp · Botão", button(c, "Comp · Botão · inst", "Publicar", "primario"), { selected: true }),
          compTile(c, "Comp · Botão secundário", button(c, "Comp · Botão secundário · inst", "Cancelar", "secundario")),
        ]),
        row("Biblioteca · canvas · linha 2", { gap: 12, align: "start" }, [
          compTile(c, "Comp · Botão destrutivo", button(c, "Comp · Botão destrutivo · inst", "Excluir", "destrutivo")),
          compTile(c, "Comp · Botão rascunho", button(c, "Comp · Botão rascunho · inst", "Novo", "primario-pequeno"), { hidden: true }),
        ]),
      ]),
    ]),
  ]);
}

// ------------------------------------------------------------------ 3 · carregar e painel Bibliotecas
// Item de menu do guia sem atalho. O rótulo do guia tem 100 px fixos e uma cópia não aceita override de largura: a
// parte "atalho" some, o rótulo fica transparente e um texto com a largura da linha vai por cima (ids das partes).
const MENU_PARTS = { d: { rotulo: "wyjps33jr0", atalho: "ynxz323b2z" }, l: { rotulo: "l4l7rh67s2", atalho: "46jrce00zq" } };
const menuItem = (c, name, rotulo) => {
  const p = MENU_PARTS[dark(c) ? "d" : "l"];
  return {
    type: "frame", name, width: 208, height: 32,
    children: [
      inst(c, "menu-item", `${name} · item`, { rotulo, combinacao: false }, { x: 0, y: 0, overrides: { [p.atalho]: { visible: false }, [p.rotulo]: { opacity: 0 } } }),
      T(`${name} · rótulo largo`, rotulo, { x: 8, y: 6, width: 192, fontSize: 14, lineHeight: 1.4, color: c.ink }),
    ],
  };
};
function loadMenu(c) {
  return col("Carregar · menu", { w: 220, gap: 2, pad: 6, fill: c.panel, radius: 10, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 8, blur: 24, color: c.shadow } }, [
    menuItem(c, "Carregar · menu · página", "Nova página"),
    menuItem(c, "Carregar · menu · carregar", "Carregar biblioteca…"),
    menuItem(c, "Carregar · menu · atualizar", "Ver atualizações"),
  ]);
}
function loadDialog(c) {
  const lib = (name, rotulo, estado, detail) =>
    col(`Carregar · ${name}`, { w: "fill", gap: 2 }, [
      inst(c, "checkbox", `Carregar · ${name} · caixa`, { estado, rotulo }),
      T(`Carregar · ${name} · detalhe`, detail, { fontSize: 12, color: c.muted }),
    ]);
  return dialog(c, "Carregar biblioteca", "Carregar biblioteca", [
    inst(c, "campo-busca", "Carregar · busca", { placeholder: "Buscar bibliotecas", atalho: false }),
    lib("Marca", "Marca Paprika · v3", "marcado", "25 componentes · 41 tokens"),
    lib("Ícones", "Ícones Paprika · v1", "desmarcado", "16 componentes"),
    inst(c, "nota-inspector", "Carregar · conflito", { tom: "aviso", texto: "2 tokens com o mesmo nome e valor diferente (red, line). Escolha: prefixar (brand/red) ou manter o local." }),
    inst(c, "select", "Carregar · conflito · escolha", { valor: "Prefixar: brand/" }),
  ], [button(c, "Carregar · Cancelar", "Cancelar", "secundario"), button(c, "Carregar · Carregar", "Carregar", "primario")]);
}
function resultRow(c, name, comp, lib, node) {
  return row(name, { w: "fill", gap: 10, pad: 6, radius: 8 }, [
    row(`${name} · miniatura`, { w: 92, h: 44, fill: c.code, radius: 6, align: "center", pad: [0, 0, 0, 8] }, [node]),
    col(`${name} · textos`, { w: "fill", gap: 2 }, [
      T(`${name} · nome`, comp, { fontSize: 13, fontWeight: 600, color: c.ink }),
      T(`${name} · biblioteca`, lib, { fontSize: 12, color: c.muted }),
    ]),
  ]);
}
function libPanel(c) {
  return col("Painel Bibliotecas", { w: 300, gap: 6, pad: [4, 10, 12, 10], fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    inst(c, "secao", "Painel · seção", { titulo: "BIBLIOTECAS", acoes: true }),
    inst(c, "campo-busca", "Painel · busca", { estado: "foco", conteudo: "valor", valor: "botão", atalho: false }),
    label(c, "Painel · grupo", "MARCA PAPRIKA · V3"),
    resultRow(c, "Painel · Botão", "Botão", "5 variantes · 28 usos aqui", button(c, "Painel · Botão · mini", "Publicar", "primario-pequeno")),
    resultRow(c, "Painel · Botão de menu", "Botão de menu", "2 variantes", button(c, "Painel · Botão de menu · mini", "Menu", "secundario-pequeno")),
    label(c, "Painel · grupo local", "DESTE WORKSPACE"),
    resultRow(c, "Painel · Botão local", "Botão do checkout", "local", button(c, "Painel · Botão local · mini", "Pagar", "primario-pequeno")),
  ]);
}
function dragCanvas(c) {
  return col("Arrastar · canvas", { w: "fill", h: 300, gap: 12, pad: 20, fill: c.code, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T("Arrastar · frame", "Checkout", { fontSize: 12, fontWeight: 600, color: c.muted }),
    col("Arrastar · frame · corpo", { w: "fill", h: 180, gap: 12, pad: 16, fill: c.tile, radius: 8, stroke: { color: c.line, width: 1 } }, [
      T("Arrastar · frame · título", "Pagamento", { fontSize: 16, fontWeight: 700, color: c.ink }),
      { ...row("Arrastar · fantasma", { gap: 0, pad: 4, radius: 8 }, [button(c, "Arrastar · fantasma · botão", "Pagar", "primario")]), opacity: 0.8, outline: { color: c.sel, width: 1.5, style: "dashed" } },
      inst(c, "dica", "Arrastar · dica", { texto: "Solte para criar uma instância", seta: "nenhuma" }),
    ]),
  ]);
}
function loadAndPanel(c) {
  return row("Carregar e painel", { gap: 20, align: "start" }, [
    col("Carregar · coluna", { gap: 16 }, [loadMenu(c), loadDialog(c), slack("Carregar")]),
    libPanel(c),
    col("Arrastar · coluna", { w: 300, gap: 0 }, [dragCanvas(c)]),
  ]);
}

// ------------------------------------------------------------------ 4 · instância selecionada
function originRow(c, name) {
  return col(`${name} (novo: linha De:)`, { w: "fill", gap: 8, pad: 10, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · linha`, { w: "fill", gap: 8 }, [
      icon(c, `${name} · ícone`, LIB_ICON, 16, c.sel),
      T(`${name} · texto`, "De: Marca Paprika v3", { width: "fill", fontSize: 13, fontWeight: 600, color: c.ink }),
    ]),
    button(c, `${name} · Abrir`, "Abrir na biblioteca", "secundario-pequeno"),
  ]);
}
function inspector(c) {
  return col("Instância · inspector", { w: "fill", gap: 8, pad: [4, 12, 14, 12], fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    inst(c, "secao", "Instância · seção", { titulo: "PROPRIEDADES", estilo: "inspector", acoes: false }),
    kv(c, "Instância · nome", "Instância", "Botão · Pagar", 12),
    originRow(c, "Instância · origem"),
    label(c, "Instância · estilo · rótulo", "ESTILO"),
    inst(c, "select", "Instância · estilo", { valor: "primario" }),
    note(c, "Instância · props", "Props, overrides e slots continuam livres na instância."),
  ]);
}
// Folga no fim das colunas com texto quebrado: o paprika-render estima a altura hug curta e corta o fim (PAP-A-133).
const slack = (name) => ({ type: "frame", name: `${name} · folga`, width: 1, height: 24 });
function inspectorCol(c) {
  return col("Instância · coluna", { w: "fill", gap: 0 }, [inspector(c), slack("Instância")]);
}
function readOnly(c) {
  return col("Cópia · coluna", { w: "fill", gap: 12 }, [
    col("Cópia · inspector", { w: "fill", gap: 8, pad: [4, 12, 14, 12], fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
      inst(c, "secao", "Cópia · seção", { titulo: "COMPONENTE", estilo: "inspector", acoes: false }),
      originRow(c, "Cópia · origem"),
      inst(c, "nota-inspector", "Cópia · nota", { tom: "aviso", texto: "Cópia vinculada: só leitura. O Botão muda só em Marca Paprika." }),
    ]),
    inst(c, "toast-status", "Cópia · toast", { status: "aviso", titulo: "Não dá para editar o Botão aqui", descricao: "Ele vem de Marca Paprika.", comDescricao: true, fechar: true }),
    slack("Cópia"),
  ]);
}

// ------------------------------------------------------------------ 5 · voltar
function backBar(c) {
  return row("Voltar (novo: barra de voltar)", { w: "fill", h: 40, gap: 10, pad: [0, 12, 0, 12], fill: c.tile, stroke: { color: c.sel, width: 1 } }, [
    row("Voltar · botão", { gap: 6, h: 28, pad: [0, 10, 0, 8], radius: 6, fill: c.code, stroke: { color: c.line, width: 1 } }, [
      icon(c, "Voltar · seta", BACK_ICON, 14, c.ink),
      T("Voltar · rótulo", "Voltar para Paprika", { fontSize: 12, fontWeight: 700, color: c.ink }),
    ]),
    T("Voltar · origem", "Você veio de App · Editor, com 1 seleção", { width: "fill", fontSize: 12, color: c.muted }),
  ]);
}
function backToWorkspace(c) {
  return col("Biblioteca pelo link", { w: "fill", gap: 0, fill: c.code, radius: 12, stroke: { color: c.line, width: 1 }, clip: true }, [
    libTopBar(c, "Link · barra"),
    backBar(c),
    row("Link · corpo", { w: "fill", h: 220, gap: 0, align: "start" }, [
      libPages(c, "Link · páginas", "Botões"),
      row("Link · canvas", { w: "fill", gap: 16, pad: 24, align: "start" }, [
        compTile(c, "Link · Botão", button(c, "Link · Botão · inst", "Publicar", "primario"), { selected: true }),
        compTile(c, "Link · Botão secundário", button(c, "Link · Botão secundário · inst", "Cancelar", "secundario")),
      ]),
    ]),
  ]);
}

// ------------------------------------------------------------------ 6 · publicar e atualizar
function change(c, name, kind, text) {
  const k = { add: ["+", "adicionado"], change: ["~", "alterado"], remove: ["−", "removido"] }[kind];
  return row(`${name} (novo: linha de mudança)`, { w: "fill", gap: 8 }, [
    T(`${name} · sinal`, k[0], { width: 14, fontFamily: "JetBrains Mono", fontSize: 13, fontWeight: 700, color: tone(c)[kind] }),
    T(`${name} · texto`, text, { width: "fill", fontSize: 13, color: c.ink }),
    T(`${name} · tipo`, k[1], { fontSize: 12, fontWeight: 600, color: tone(c)[kind] }),
  ]);
}
function publish(c) {
  return dialog(c, "Publicar", "Publicar versão 4 de Marca Paprika", [
    label(c, "Publicar · mudou", "O QUE MUDOU DESDE A V3"),
    change(c, "Publicar · Campo de data", "add", "Campo de data"),
    change(c, "Publicar · Botão", "change", "Botão: raio 8 → 10"),
    change(c, "Publicar · Item de navegação", "change", "Item de navegação: prop contagem"),
    change(c, "Publicar · Etiqueta", "remove", "Etiqueta antiga"),
    change(c, "Publicar · token", "change", "Token red.strong: #CC3A27 → #C4321F"),
    hr(c, "Publicar · divisória"),
    label(c, "Publicar · notas · rótulo", "NOTAS DA VERSÃO"),
    inst(c, "area-texto", "Publicar · notas", { estado: "foco", conteudo: "valor", valor: "Botão mais arredondado e o novo Campo de data.", contador: "46/500" }),
    note(c, "Publicar · aviso", "A versão é imutável. Os 5 workspaces que carregam a biblioteca veem Atualização disponível; nada muda neles sem aceitar."),
  ], [button(c, "Publicar · Cancelar", "Cancelar", "secundario"), button(c, "Publicar · Publicar", "Publicar v4", "primario")]);
}
function beforeAfter(c, name) {
  return row(name, { w: "fill", gap: 12 }, [
    col(`${name} · antes`, { w: "fill", gap: 6, pad: 12, fill: c.code, radius: 8, align: "center" }, [
      T(`${name} · antes · rótulo`, "v3 · agora", { fontSize: 12, color: c.muted }),
      button(c, `${name} · antes · botão`, "Pagar", "primario"),
    ]),
    col(`${name} · depois`, { w: "fill", gap: 6, pad: 12, fill: c.code, radius: 8, align: "center", stroke: { color: c.sel, width: 1 } }, [
      T(`${name} · depois · rótulo`, "v4 · depois (raio 10)", { fontSize: 12, color: c.muted }),
      inst(c, "botao", `${name} · depois · botão`, { estilo: "primario", rotulo: "Pagar" }, { radius: 10 }),
    ]),
  ]);
}
function update(c) {
  return dialog(c, "Atualizar", "Atualização: Marca Paprika v4", [
    note(c, "Atualizar · resumo", "Você usa a v3. 3 componentes mudaram; 41 instâncias em 7 páginas deste workspace.", { fontSize: 13, color: c.ink }),
    label(c, "Atualizar · botão · rótulo", "BOTÃO · 28 INSTÂNCIAS"),
    beforeAfter(c, "Atualizar · Botão"),
    kv(c, "Atualizar · nav", "Item de navegação", "13 instâncias · prop nova", 12),
    kv(c, "Atualizar · etiqueta", "Etiqueta antiga", "removida · fica marcada aqui", 12),
    inst(c, "nota-inspector", "Atualizar · perdas", { tom: "aviso", texto: "1 override se perde: Botão › ícone (a parte saiu na v4). Ids das instâncias ficam." }),
  ], [button(c, "Atualizar · Pular", "Pular esta versão", "secundario"), button(c, "Atualizar · Atualizar", "Atualizar", "primario")]);
}

function scenarios(c) {
  return [
    [
      { w: 900, title: "1 · Bibliotecas no overview", text: "Bibliotecas entra na barra lateral, abaixo de Workspaces. Cada card diz quantos componentes, a versão publicada e quantos workspaces a carregam.", node: overview(c) },
      { w: 900, title: "2 · Biblioteca aberta no canvas", text: "O mesmo editor, com o selo Biblioteca no topo e Publicar versão. Todo componente é compartilhado, menos os marcados Oculto (libraryHidden: rascunhos e peças internas).", node: libraryOpen(c) },
    ],
    [
      { w: 1080, title: "3 · Carregar biblioteca… e o painel Bibliotecas", text: "Carregar biblioteca… vem do menu da lista de páginas; conflitos de token são resolvidos ao carregar. O painel Bibliotecas busca nas carregadas e no workspace; arrastar um resultado cria a instância.", node: loadAndPanel(c) },
      { w: 300, title: "4a · Instância de biblioteca", text: "Propriedades mostra De: <biblioteca> com a versão e Abrir na biblioteca (também no menu do canvas e das camadas).", node: inspectorCol(c) },
      { w: 360, title: "4b · Cópia vinculada é só leitura", text: "Selecionar a cópia (na página de sistema Bibliotecas) mostra o aviso. Uma edição pelo canvas ou pelo MCP é recusada com o link para a biblioteca.", node: readOnly(c) },
    ],
    [
      { w: 760, title: "5 · Biblioteca aberta pelo link", text: "Abrir na biblioteca leva ao componente com from= na URL. A barra Voltar para Paprika restaura página, seleção e viewport; o Voltar do navegador faz o mesmo.", node: backToWorkspace(c) },
      { title: "6a · Publicar versão", text: "Na biblioteca: o que mudou desde a última versão (componentes e tokens) e notas. Publicar cria uma versão imutável.", node: publish(c) },
      { title: "6b · Atualização disponível", text: "No workspace que carrega: antes e depois por componente, instâncias afetadas e overrides que se perdem. Atualizar é um passo de desfazer; Pular esta versão fica lembrado até a próxima.", node: update(c) },
    ],
  ];
}

const board = (c) =>
  boardRoot(c, {
    page: PAGE,
    label: "ADR 0007 · PAP-A-148",
    title: "Bibliotecas de componentes",
    text: "Uma biblioteca é uma entidade própria: abre no canvas como um workspace, mas o foco é compartilhar componentes. Um workspace carrega bibliotecas e usa os componentes como cópias vinculadas, só leitura. Mudanças chegam por versão publicada, que cada workspace aceita ou pula. Controles do guia (p.07): Campo de busca, Item de navegação, Perfil, Botão, Pílula, Caminho, Cabeçalho de seção, Item de página, Item de menu, Checkbox, Menu dropdown, Toast de status, Nota do inspector, Área de texto e Dica. Novos: ícone de biblioteca, card de biblioteca, moldura do componente com selo, linha De:, barra de voltar e linha de mudança.",
  }, scenarios(c));

await drawBoard(call, { page: PAGE, ticket: TICKET, png: args.png, file: "bibliotecas" }, Object.values(THEMES), board);
await close();
