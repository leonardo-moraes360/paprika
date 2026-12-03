#!/usr/bin/env node
// Prancha "ADR 0019 · Página de design system" (PAP-A-143): a entrada Design system fixa no topo da lista de páginas,
// a página virtual aberta no canvas (Tokens, Componentes, Regras), editar uma regra no lugar e um aviso do lint que cita
// a regra, em escuro e claro. Emenda de 2026-12-03 do ADR 0019: o design system mora na biblioteca, com extras locais;
// a página separa o que veio de "Marca Paprika v3" (só leitura, Abrir na biblioteca) do que é só deste workspace. Todo controle é instância do guia da marca (página 07 Componentes): Cabeçalho de seção,
// Item de página, Botão, Pílula, Campo de busca, Campo numérico, Menu dropdown, Item de navegação, Alternador, Área de
// texto, Radio, Checkbox e Nota do inspector. Peças novas, marcadas "(novo)": o ícone do design system, as amostras de
// token, a linha de regra e o bloco de código.
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/design-system/):
//   PAPRIKA_GUIDE_EXPORT=<export do workspace com o guia .paprika.json> \
//     node docs/en-US/design/draw-design-system.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { drawBoard, guideKit, THEMES } from "./guide-kit.mjs";

const TICKET = "design-system";
const PAGE = "ADR 0019 · Página de design system";
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-design-system.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { dark, inst, note, hr, button, dialog, board: boardRoot } = guideKit(
  ["secao", "item-pagina", "botao", "pilula", "campo-busca", "item-nav", "alternador", "area-texto", "nota-inspector"],
  ["numero", "select", "radio", "checkbox"],
);

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

// Tons de aviso e de ok por tema (o claro escurece para passar 4.5:1 sobre o branco).
const STATUS = (c) => (dark(c) ? { aviso: "#E0A43B", ok: "#3FB27F" } : { aviso: "#8A5A00", ok: "#1F7A4D" });
// lucide "component": o ícone próprio da entrada Design system.
const DS_ICON = "M5.5 8.5 9 12l-3.5 3.5L2 12l3.5-3.5Z M12 2l3.5 3.5L12 9 8.5 5.5 12 2Z M18.5 8.5 22 12l-3.5 3.5L15 12l3.5-3.5Z M12 15l3.5 3.5L12 22l-3.5-3.5L12 15Z";

const t = (c) => (dark(c) ? "d" : "l");
const label = (c, name, text) => T(name, text, { fontSize: 12, fontWeight: 700, letterSpacing: 0.8, color: c.muted });
const h3 = (c, name, text) => T(name, text, { fontSize: 14, fontWeight: 700, color: c.ink });

// ------------------------------------------------------------------ lista de páginas
/** Item de página do guia com o ícone trocado pelo do design system (o ícone padrão fica transparente e o novo vai por cima). */
function dsEntry(c, name, estado, w) {
  return {
    type: "frame", name, width: w, height: 28,
    children: [
      inst(c, "item-pagina", `${name} · item`, { estado, nome: "Design system" }, {
        x: 0, y: 0, width: w,
        overrides: { [`lib-${t(c)}-item-pagina--icone`]: { opacity: 0 }, [`lib-${t(c)}-item-pagina--icone-ativa`]: { opacity: 0 } },
      }),
      { type: "path", name: `${name} · ícone (novo)`, x: 12, y: 7, width: 14, height: 14, viewBox: [0, 0, 24, 24], d: DS_ICON, stroke: { color: c.sel, width: 2 }, strokeCap: "round", strokeJoin: "round" },
    ],
  };
}
function pageList(c, name, { active = "App · Editor", w = 256 } = {}) {
  const pages = ["Marca · Capa", "Marca · Cores", "Marca · Componentes", "App · Editor", "App · Tokens", "Site · Landing page"];
  return col(name, { w, gap: 2, pad: [4, 8, 10, 8], fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
    inst(c, "secao", `${name} · Páginas`, { titulo: "PÁGINAS", acoes: true }),
    dsEntry(c, `${name} · Design system`, active === "Design system" ? "ativa" : "normal", w - 16),
    hr(c, `${name} · divisória`),
    ...pages.map((p, i) => inst(c, "item-pagina", `${name} · ${p}`, { estado: p === active ? "ativa" : i === 1 && active !== "Design system" ? "hover" : "normal", nome: p })),
    T(`${name} · mais`, "+ 36 páginas", { fontSize: 12, color: c.muted }),
  ]);
}

// ------------------------------------------------------------------ página aberta: tokens
const swatch = (c, name, token, size = 28) => ({ type: "rect", name: `${name} (novo: amostra)`, width: size, height: size, radius: 6, fill: `$${token}`, stroke: { color: c.line, width: 1 } });
function colorTable(c) {
  const rows = ["bg", "surface", "ink", "muted", "line", "select", "red"];
  const head = row("Cores · cabeçalho", { w: "fill", gap: 8 }, [
    T("Cores · cabeçalho · token", "token", { width: "fill", fontSize: 12, color: c.muted }),
    T("Cores · cabeçalho · escuro", "Escuro", { width: 44, fontSize: 12, color: c.muted }),
    T("Cores · cabeçalho · claro", "Claro", { width: 44, fontSize: 12, color: c.muted }),
  ]);
  return col("Tokens · Docs", { w: 230, gap: 6, pad: 14, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    h3(c, "Tokens · Docs · título", "Cores · coleção docs"),
    note(c, "Tokens · Docs · modos", "2 modos · 18 tokens"),
    head,
    ...rows.map((r) =>
      row(`Cores · ${r}`, { w: "fill", gap: 8 }, [
        T(`Cores · ${r} · nome`, r, { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, color: c.ink }),
        row(`Cores · ${r} · e`, { w: 44 }, [swatch(c, `Cores · ${r} · escuro`, `docs.dark.${r}`, 24)]),
        row(`Cores · ${r} · c`, { w: 44 }, [swatch(c, `Cores · ${r} · claro`, `docs.light.${r}`, 24)]),
      ]),
    ),
  ]);
}
function brandColors(c) {
  const tokens = ["red", "yellow", "green", "stem", "select", "paper"];
  return col("Tokens · Marca", { w: 230, gap: 10, pad: 14, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    h3(c, "Tokens · Marca · título", "Cores · coleção marca"),
    note(c, "Tokens · Marca · modos", "1 modo · 23 tokens"),
    ...[0, 2, 4].map((i) =>
      row(`Tokens · Marca · linha ${i / 2 + 1}`, { w: "fill", gap: 8, align: "start" }, tokens.slice(i, i + 2).map((k) =>
        row(`Marca · ${k}`, { w: "fill", gap: 8 }, [swatch(c, `Marca · ${k}`, k, 32), T(`Marca · ${k} · nome`, k, { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, color: c.ink })]),
      )),
    ),
  ]);
}
function spacing(c) {
  const steps = [4, 8, 12, 16, 24, 32, 48];
  return col("Tokens · Espaçamento", { w: 180, gap: 8, pad: 14, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    h3(c, "Espaçamento · título", "Espaçamento"),
    note(c, "Espaçamento · escala", "escala space.*"),
    ...steps.map((s) =>
      row(`Espaçamento · ${s}`, { w: "fill", gap: 8 }, [
        T(`Espaçamento · ${s} · nome`, `space.${s}`, { width: 70, fontFamily: "JetBrains Mono", fontSize: 12, color: c.ink }),
        { type: "rect", name: `Espaçamento · ${s} · barra (novo)`, width: s * 1.5, height: 10, radius: 2, fill: c.sel },
      ]),
    ),
  ]);
}
function typeScale(c) {
  const steps = [["type.title", "Inter 28 · 700", 28, 700, "Inter"], ["type.h2", "Inter 16 · 700", 16, 700, "Inter"], ["type.body", "Inter 13 · 400", 13, 400, "Inter"], ["type.code", "JetBrains Mono 12", 12, 400, "JetBrains Mono"]];
  return col("Tokens · Tipografia", { w: 260, gap: 10, pad: 14, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    h3(c, "Tipografia · título", "Tipografia"),
    ...steps.map(([k, spec, size, weight, family]) =>
      col(`Tipografia · ${k}`, { w: "fill", gap: 2 }, [
        T(`Tipografia · ${k} · amostra`, size > 20 ? "Tempero" : "Jogue um pouco de tempero", { width: "fill", fontFamily: family, fontSize: size, fontWeight: weight, color: c.ink }),
        T(`Tipografia · ${k} · spec`, `${k} · ${spec}`, { fontFamily: "JetBrains Mono", fontSize: 12, color: c.muted }),
      ]),
    ),
  ]);
}

// ------------------------------------------------------------------ página aberta: componentes
function group(c, name, count, nodes, w = "fill") {
  return col(`Grupo · ${name}`, { w, gap: 10, pad: 14, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    row(`Grupo · ${name} · topo`, { w: "fill", gap: 8 }, [
      T(`Grupo · ${name} · título`, name, { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
      T(`Grupo · ${name} · contagem`, count, { fontSize: 12, color: c.muted }),
    ]),
    ...nodes,
  ]);
}
function components(c) {
  return row("Componentes · grupos", { w: "fill", gap: 12, align: "start" }, [
    group(c, "Botões", "5 componentes", [
      row("Botões · linha 1", { gap: 8 }, [button(c, "Botões · primário", "Publicar", "primario"), button(c, "Botões · secundário", "Cancelar", "secundario")]),
      row("Botões · linha 2", { gap: 8 }, [button(c, "Botões · destrutivo", "Excluir", "destrutivo"), button(c, "Botões · pequeno", "Editar", "secundario-pequeno")]),
    ], 250),
    group(c, "Campos", "7 componentes", [
      inst(c, "campo-busca", "Campos · busca", { placeholder: "Buscar…", atalho: true }),
      inst(c, "numero", "Campos · número", { prefixo: "L", valor: "1600", unidade: "px" }),
      inst(c, "select", "Campos · menu", { valor: "Escuro" }),
    ], 310),
    group(c, "Navegação", "6 componentes", [
      inst(c, "item-nav", "Navegação · item", { estado: "ativo", rotulo: "Workspaces", comContagem: true, contagem: "12" }),
      inst(c, "alternador", "Navegação · alternador", { n: "3", ativo: "1", o1: "Tokens", o2: "Componentes", o3: "Regras" }),
    ]),
  ]);
}

// ------------------------------------------------------------------ página aberta: regras
const LIB = "Marca Paprika v3";
const RULES = [
  { id: "r1", text: "Ações principais usam o Botão primário; uma por tela.", check: "prefer-component", hits: 2, lib: true },
  { id: "r2", text: "Cores vêm de tokens.", check: "token-only", hits: 1, lib: true },
  { id: "r4", text: "Texto em Inter; código em JetBrains Mono.", check: "font", hits: 0, lib: true },
  { id: "r3", text: "Espaçamentos seguem a escala space.*.", check: "scale", hits: 5 },
  { id: "r5", text: "Frases curtas, sem ponto de exclamação.", check: null, hits: null },
];
function ruleRow(c, r, hot = false) {
  const name = `Regra ${r.id}`;
  const count = r.hits === null ? [] : [T(`${name} · avisos`, r.hits ? `${r.hits} ${r.hits === 1 ? "aviso" : "avisos"}` : "sem avisos", { width: 80, fontSize: 12, fontWeight: 600, color: r.hits ? STATUS(c).aviso : STATUS(c).ok })];
  return row(`${name} (novo: linha de regra)`, { w: "fill", gap: 10, pad: [8, 10, 8, 12], radius: 8, ...(hot ? { fill: c.panel, stroke: { color: c.sel, width: 1 } } : {}) }, [
    T(`${name} · id`, r.id, { width: 24, fontFamily: "JetBrains Mono", fontSize: 12, color: c.muted }),
    T(`${name} · texto`, r.text, { width: "fill", fontSize: 13, color: c.ink }),
    inst(c, "pilula", `${name} · selo`, { texto: r.check ? `checado pelo lint · ${r.check}` : "só orientação", icone: false }),
    ...count,
    r.lib ? inst(c, "pilula", `${name} · biblioteca`, { texto: LIB, icone: false }) : button(c, `${name} · Editar`, "Editar", "secundario-pequeno"),
  ]);
}
function rules(c, lib, hot) {
  const list = RULES.filter((r) => !!r.lib === lib);
  const name = lib ? "Regras herdadas" : "Regras locais";
  return col(`${name} · lista`, { w: "fill", gap: 2, pad: 6, fill: c.tile, radius: 10, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · topo`, { w: "fill", pad: [6, 10, 2, 12] }, [h3(c, `${name} · título`, lib ? "Regras · da biblioteca" : "Regras · locais")]),
    ...list.map((r) => ruleRow(c, r, r.id === hot)),
    ...(lib ? [] : [row(`${name} · nova`, { w: "fill", pad: [6, 10, 6, 12] }, [button(c, `${name} · Nova regra`, "+ Nova regra", "secundario-pequeno")])]),
  ]);
}

function dsPage(c) {
  return col("Página Design system", { w: 1000, gap: 14, pad: 24, fill: c.bg, radius: 10, stroke: { color: c.line, width: 1 } }, [
    row("Página · topo", { w: "fill", gap: 10 }, [
      { type: "path", name: "Página · ícone (novo)", width: 22, height: 22, viewBox: [0, 0, 24, 24], d: DS_ICON, stroke: { color: c.sel, width: 2 }, strokeCap: "round", strokeJoin: "round" },
      T("Página · título", "Design system", { fontSize: 22, fontWeight: 700, color: c.ink }),
      inst(c, "pilula", "Página · versão", { texto: "versão 7", icone: false }),
      { type: "frame", name: "Página · espaço", width: "fill", height: 1 },
      T("Página · resumo", "41 tokens · 18 componentes · 5 regras (2 locais)", { fontSize: 12, color: c.muted }),
    ]),
    note(c, "Página · explica", "Vista do app, sem nós: lida de tokens, modes, tokenMeta, componentes e designSystem, somando as bibliotecas carregadas e o que é só deste workspace. É o que get_design_system devolve, com source em cada item."),
    inst(c, "secao", "Seção · Herdado", { titulo: `HERDADO DE ${LIB.toUpperCase()}`, acoes: false }),
    row("Herdado · origem", { w: "fill", gap: 10 }, [
      inst(c, "pilula", "Herdado · selo", { texto: `biblioteca · ${LIB}`, icone: false }),
      note(c, "Herdado · só leitura", "Somente leitura aqui: tokens, componentes e regras mudam na biblioteca e chegam numa nova versão."),
      { type: "frame", name: "Herdado · espaço", width: "fill", height: 1 },
      button(c, "Herdado · Abrir na biblioteca", "Abrir na biblioteca", "secundario-pequeno"),
    ]),
    row("Herdado · tokens", { w: "fill", gap: 12, align: "start" }, [colorTable(c), brandColors(c), typeScale(c)]),
    components(c),
    rules(c, true),
    inst(c, "secao", "Seção · Local", { titulo: "SÓ DESTE WORKSPACE", acoes: true }),
    row("Local", { w: "fill", gap: 12, align: "start" }, [spacing(c), rules(c, false)]),
  ]);
}

function editor(c) {
  return row("Editor · design system", { gap: 16, pad: 16, fill: c.code, radius: 12, stroke: { color: c.line, width: 1 }, align: "start" }, [
    pageList(c, "Editor · Páginas", { active: "Design system", w: 240 }),
    dsPage(c),
  ]);
}

// ------------------------------------------------------------------ editar uma regra no lugar
function editRule(c) {
  const kind = (k, detail, on) => inst(c, "radio", `Editar · ${k}`, { estado: on ? "ligado" : "desligado", rotulo: `${k} · ${detail}` });
  return col("Editar regra", { w: "fill", gap: 12, pad: 16, fill: c.tile, radius: 12, stroke: { color: c.sel, width: 1 }, shadow: { x: 0, y: 8, blur: 24, color: c.shadow } }, [
    row("Editar · topo", { w: "fill", gap: 8 }, [
      T("Editar · id", "r3", { fontFamily: "JetBrains Mono", fontSize: 12, color: c.muted }),
      T("Editar · título", "Editando regra", { width: "fill", fontSize: 14, fontWeight: 700, color: c.ink }),
      inst(c, "pilula", "Editar · selo", { texto: "5 avisos agora", icone: false }),
    ]),
    label(c, "Editar · texto · rótulo", "TEXTO"),
    inst(c, "area-texto", "Editar · texto", { estado: "foco", conteudo: "valor", valor: "Espaçamentos seguem a escala space.*.", contador: "38/500" }),
    label(c, "Editar · checagem · rótulo", "CHECAGEM DO LINT"),
    col("Editar · tipos", { w: "fill", gap: 6 }, [
      kind("nenhuma", "só orientação", false),
      kind("token-only", "props só com $token", false),
      kind("scale", "valor de uma escala", true),
      kind("font", "famílias permitidas", false),
      kind("prefer-component", "use o componente", false),
    ]),
    col("Editar · escala", { w: "fill", gap: 12 }, [
      col("Editar · escala · props", { w: "fill", gap: 6 }, [
        label(c, "Editar · props · rótulo", "PROPS"),
        inst(c, "checkbox", "Editar · gap", { estado: "marcado", rotulo: "gap" }),
        inst(c, "checkbox", "Editar · padding", { estado: "marcado", rotulo: "padding" }),
        inst(c, "checkbox", "Editar · radius", { estado: "desmarcado", rotulo: "radius" }),
      ]),
      col("Editar · escala · grupo", { w: "fill", gap: 6 }, [label(c, "Editar · grupo · rótulo", "ESCALA"), inst(c, "select", "Editar · grupo", { valor: "space.*" })]),
    ]),
    hr(c, "Editar · divisória"),
    row("Editar · ações", { w: "fill", gap: 8 }, [
      note(c, "Editar · nota", "Um passo de desfazer."),
      button(c, "Editar · Cancelar", "Cancelar", "secundario"),
      button(c, "Editar · Salvar", "Salvar regra", "primario"),
    ]),
  ]);
}

// ------------------------------------------------------------------ aviso do lint
const codeBlock = (c, name, lines) =>
  col(`${name} (novo: bloco de código)`, { w: "fill", gap: 4, pad: 12, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } }, [
    label(c, `${name} · rótulo`, "LINT_DESIGN · PARA AGENTES"),
    ...lines.map((l, i) => T(`${name} · linha ${i + 1}`, l, { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, lineHeight: 1.5, color: c.ink })),
  ]);
function lintWarning(c) {
  return col("Aviso do lint", { w: "fill", gap: 12 }, [
    col("Aviso · inspector", { w: "fill", gap: 8, pad: [4, 12, 14, 12], fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 } }, [
      inst(c, "secao", "Aviso · seção", { titulo: "Card · plano Pro", estilo: "inspector", acoes: false }),
      row("Aviso · preenchimento", { w: "fill", gap: 8 }, [
        T("Aviso · preenchimento · rótulo", "Preenchimento", { width: 110, fontSize: 12, color: c.muted }),
        { type: "rect", name: "Aviso · preenchimento · cor", width: 18, height: 18, radius: 4, fill: "#EE4A35" },
        T("Aviso · preenchimento · valor", "#EE4A35", { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, color: c.ink }),
      ]),
      inst(c, "nota-inspector", "Aviso · nota", { tom: "aviso", texto: "Regra r2 de Marca Paprika v3 · Cores vêm de tokens. #EE4A35 é uma cor crua; o token certo é $red." }),
      row("Aviso · ações", { w: "fill", gap: 8 }, [
        button(c, "Aviso · Trocar", "Usar $red", "primario-pequeno"),
        button(c, "Aviso · Ver regra", "Ver regra r2", "secundario-pequeno"),
      ]),
    ]),
    codeBlock(c, "Aviso · código", [
      "{ \"rule\": \"design-rule\", \"ruleId\": \"r2\",",
      "  \"check\": \"token-only\", \"prop\": \"fill\",",
      "  \"node\": \"Card · plano Pro\", \"value\": \"#EE4A35\",",
      "  \"source\": { \"libraryId\": \"marca-paprika\",",
      "              \"version\": 3 },",
      "  \"text\": \"Cores vêm de tokens.\",",
      "  \"suggest\": \"$red\" }",
    ]),
    // Folga: a altura hug do cenário sai ~17 px menor que os filhos quando a nota da instância quebra linha (feedback #333).
    { type: "frame", name: "Aviso · folga", width: "fill", height: 8 },
  ]);
}

function scenarios(c) {
  return [
    [
      { w: 300, title: "1 · Lista de páginas", text: "Design system fica fixo no topo, com ícone próprio, acima das páginas do workspace. Aparece quando o workspace tem tokens ou componentes. Não é um nó: não renomeia, não apaga, não arrasta.", node: pageList(c, "Lista") },
      { w: 1300, title: "2 · A página aberta no canvas", text: "Duas partes. Herdado de Marca Paprika v3: tokens, componentes e regras da biblioteca, só leitura, com o selo da biblioteca e Abrir na biblioteca; regras herdadas não têm Editar. Só deste workspace: tokens e regras locais, com Editar e + Nova regra. Cada regra mostra o selo de checagem e os avisos atuais.", node: editor(c) },
    ],
    [
      { title: "3 · Editar uma regra no lugar", text: "Só regras locais se editam aqui (r3 é deste workspace). Editar abre a linha ali mesmo: texto, tipo de checagem (token-only, scale, font, prefer-component ou nenhuma) e os campos do tipo escolhido. A contagem de avisos se refaz ao salvar.", node: editRule(c) },
      { title: "4 · Aviso do lint que cita a regra", text: "A checagem vira aviso no nó: diz qual regra e de onde ela vem (r2 é de Marca Paprika v3), o valor errado e o token certo, com a troca a um clique. Agentes recebem o mesmo pelo lint_design.", node: lintWarning(c) },
    ],
  ];
}

const board = (c) =>
  boardRoot(c, {
    page: PAGE,
    label: "ADR 0019 · PAP-A-143",
    title: "Página de design system (opção A, página virtual)",
    text: "A página Design system é desenhada pelo app a partir do documento: tokens, modos, componentes e o campo designSystem (grupos e regras). Não tem nós, não pesa no histórico nem no sync, e mostra o mesmo que get_design_system. Controles do guia (p.07): Cabeçalho de seção, Item de página, Botão, Pílula, Campo de busca, Campo numérico, Menu dropdown, Item de navegação, Alternador, Área de texto, Radio, Checkbox e Nota do inspector. Novos: ícone do design system, amostra de token, linha de regra e bloco de código. Emenda de 2026-12-03: o design system mora na biblioteca, com extras locais; a página mostra à parte o que veio da biblioteca (só leitura) e o que é só deste workspace, e o lint diz de onde vem cada regra.",
  }, scenarios(c));

await drawBoard(call, { page: PAGE, ticket: TICKET, png: args.png, file: "design-system" }, Object.values(THEMES), board);
await close();
