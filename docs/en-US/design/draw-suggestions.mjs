#!/usr/bin/env node
// Prancha "Enviar sugestão": ponto de entrada na barra lateral do overview (seção Comunidade) e no diálogo Sobre,
// diálogo que mostra o que vai junto e abre um issue form do GitHub pré-preenchido, em escuro e claro, com instâncias
// dos componentes do guia "Interface · marca (nov/2026)" (página 07): Cabeçalho de seção, Item de navegação, Perfil,
// Seletor de tema, Pílula, Alternador, Área de texto, Checkbox, Nota do inspector e Botão.
// Peças novas, marcadas "(novo)": a lista "O que vai junto", o X de fechar e a ilustração do formulário do GitHub.
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/suggestions/):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> \
//     node docs/en-US/design/draw-suggestions.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { readFileSync } from "node:fs";
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const TICKET = "suggestions";
const PAGE = "Enviar sugestão";
const guidePath = process.env.PAPRIKA_GUIDE_EXPORT;
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-suggestions.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
if (!guidePath) {
  console.error("PAPRIKA_GUIDE_EXPORT é obrigatório (export do guia .paprika.json)");
  process.exit(2);
}

const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
const LIB = ["secao", "item-nav", "perfil", "tema", "pilula", "botao", "alternador", "area-texto", "nota-inspector"];
const P7 = ["checkbox"];
const compId = (dark, key) => (LIB.includes(key) ? `lib-${dark ? "d" : "l"}-${key}` : `${dark ? "p7d" : "p7l"}-${key}`);
for (const key of [...LIB, ...P7])
  for (const dark of [true, false]) if (!guide[compId(dark, key)]) throw new Error(`o export do guia não tem ${compId(dark, key)}`);
const navIconId = (dark) => {
  const icon = guide[`lib-${dark ? "d" : "l"}-item-nav--icone`];
  const id = icon?.children?.[0];
  if (!id) throw new Error("o export do guia não tem o ícone padrão do Item de navegação");
  return id;
};

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

const THEMES = {
  dark: { suffix: "escuro", bg: "#141827", panel: "#191E2F", tile: "#1E2336", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", sel: "#4CC7D8", code: "#10131F", link: "#4CC7D8", shadow: "rgba(0,0,0,0.45)", gh: "#0D1117", ghLine: "#30363D", ghInk: "#E6EDF3", ghMuted: "#9198A1", ghField: "#010409" },
  light: { suffix: "claro", bg: "#FBF4E6", panel: "#F6EDDC", tile: "#FFFFFF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", sel: "#177A87", code: "#F4EBDA", link: "#0F5F6A", shadow: "rgba(42,26,20,0.16)", gh: "#FFFFFF", ghLine: "#D1D9E0", ghInk: "#1F2328", ghMuted: "#59636E", ghField: "#F6F8FA" },
};
const dark = (c) => c.suffix !== "claro";
const inst = (c, key, name, props, extra = {}) => ({ type: "frame", name, instanceOf: compId(dark(c), key), ...(props ? { propValues: props } : {}), ...extra });
const note = (c, name, text, o = {}) => T(name, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted, ...o });
const hr = (c, name) => ({ type: "rect", name, width: "fill", height: 1, fill: c.line });
const button = (c, name, rotulo, estilo = "primario") => inst(c, "botao", name, { estilo, rotulo });

// lucide "lightbulb" e "upload"
const LIGHTBULB = "M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5 M9 18h6 M10 22h4";
const UPLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12";
const GLOBE = "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10";

// A instância não aceita override de `d`: esconde o ícone padrão do Item de navegação e põe o path por cima.
function navItem(c, name, props, d, { width = 234, tone } = {}) {
  return {
    type: "frame", name, width, height: 32,
    children: [
      inst(c, "item-nav", `${name} · item`, props, { x: 0, y: 0, width, overrides: { [navIconId(dark(c))]: { visible: false } } }),
      { type: "path", name: `${name} · ícone`, x: 10, y: 8, width: 16, height: 16, viewBox: [0, 0, 24, 24], d, stroke: { color: tone ?? c.muted, width: 2 }, strokeCap: "round", strokeJoin: "round" },
    ],
  };
}

// ------------------------------------------------------------------ barra lateral do overview
function sidebar(c, name, { hover } = {}) {
  return col(name, { w: 256, h: 600, gap: 0, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    col(`${name} · topo`, { w: "fill", gap: 2, pad: 10 }, [
      inst(c, "item-nav", `${name} · Workspaces`, { estado: "ativo", rotulo: "Workspaces", comContagem: true, contagem: "12" }),
      inst(c, "item-nav", `${name} · Arquivados`, { rotulo: "Arquivados", comContagem: true, contagem: "2" }),
    ]),
    hr(c, `${name} · divisória`),
    inst(c, "secao", `${name} · Comunidade`, { titulo: "COMUNIDADE", acoes: false }),
    col(`${name} · comunidade`, { w: "fill", gap: 2, pad: [0, 10, 8, 10] }, [
      navItem(c, `${name} · Explorar`, { rotulo: "Explorar", comContagem: true, contagem: "em breve" }, GLOBE),
      inst(c, "item-nav", `${name} · Federações`, { rotulo: "Federações", comContagem: true, contagem: "em breve" }),
      navItem(c, `${name} · Enviar sugestão (novo item)`, { estado: hover ? "hover" : "normal", rotulo: "Enviar sugestão" }, LIGHTBULB, { tone: hover ? c.sel : undefined }),
    ]),
    { type: "frame", name: `${name} · espaço`, width: "fill", height: "fill" },
    hr(c, `${name} · divisória do rodapé`),
    col(`${name} · rodapé`, { w: "fill", gap: 6, pad: 10 }, [
      navItem(c, `${name} · Importar`, { rotulo: "Importar…" }, UPLOAD),
      inst(c, "perfil", `${name} · Perfil`, { nome: "Leonardo", detalhe: "Local" }),
      row(`${name} · linha final`, { w: "fill", gap: 8 }, [
        inst(c, "pilula", `${name} · Idioma`, { texto: "PT", icone: false }),
        T(`${name} · Versão`, "v0.3.0", { width: "fill", fontSize: 12, fontWeight: 600, color: c.muted, textAlign: "center" }),
        inst(c, "tema", `${name} · Tema`, { valor: "Sistema", compacto: "sim" }),
      ]),
    ]),
  ]);
}

// ------------------------------------------------------------------ diálogos
const closeButton = (c, name) => ({
  type: "frame", name: `${name} (novo: ícone X)`, width: 32, height: 32, radius: 8,
  layout: { mode: "row", gap: 0, padding: 7, align: "center", justify: "center", wrap: false },
  children: [{ type: "path", name: `${name} · X`, width: 18, height: 18, viewBox: [0, 0, 24, 24], d: "M18 6 L6 18 M6 6 L18 18", stroke: { color: c.muted, width: 2 } }],
});
function dialog(c, name, title, body, actions) {
  return col(name, { w: 440, gap: 16, pad: 24, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, [
    row(`${name} · topo`, { w: "fill", gap: 8 }, [T(`${name} · título`, title, { fontSize: 17, fontWeight: 700, color: c.ink, width: "fill" }), closeButton(c, `${name} · Fechar`)]),
    ...body,
    row(`${name} · ações`, { w: "fill", gap: 8 }, [{ type: "frame", name: `${name} · ações · espaço`, width: "fill", height: 1 }, ...actions]),
  ]);
}
const kv = (c, name, k, v, size = 13) => row(name, { w: "fill", gap: 8 }, [T(`${name} · chave`, k, { width: 120, fontSize: size, color: c.muted }), T(`${name} · valor`, v, { width: "fill", fontSize: size, fontWeight: 600, color: c.ink })]);

function about(c) {
  return dialog(c, "Sobre", "Sobre o Paprika", [
    kv(c, "Sobre · versão", "Versão", "0.3.0"),
    hr(c, "Sobre · divisória"),
    inst(c, "checkbox", "Sobre · Avisar", { estado: "desmarcado", rotulo: "Avisar quando houver versão nova" }),
    note(c, "Sobre · privacidade", "Ligado, o Paprika consulta a lista de versões do GitHub uma vez por dia. Não envia nada seu."),
    hr(c, "Sobre · divisória 2"),
    row("Sobre · sugestões (novo bloco)", { w: "fill", gap: 12 }, [
      col("Sobre · sugestões · textos", { w: "fill", gap: 2 }, [
        T("Sobre · sugestões · título", "Ideias e problemas", { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
        note(c, "Sobre · sugestões · texto", "Abra um issue no GitHub com a versão já preenchida."),
      ]),
      button(c, "Sobre · Enviar sugestão", "Enviar sugestão", "secundario-pequeno"),
    ]),
  ], [button(c, "Sobre · Fechar botão", "Fechar", "secundario")]);
}

const ENV = [
  ["Versão", "Paprika 0.3.0"],
  ["Instalação", "Docker Compose"],
  ["Navegador", "Chrome 131"],
  ["Sistema", "Linux"],
  ["Idioma", "pt-BR"],
];
const envList = (c, name, on) =>
  col(`${name} (novo: lista do que vai junto)`, { w: "fill", gap: 4, pad: 12, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } },
    on
      ? ENV.map(([k, v], i) => kv(c, `${name} · ${i + 1}`, k, v, 12))
      : [note(c, `${name} · vazio`, "Nada além do que você escrever. Você pode colar a versão depois no GitHub.")]);

function suggestDialog(c, kind, { env = true } = {}) {
  const bug = kind === "problema";
  const name = `Sugestão · ${kind}${env ? "" : " · sem ambiente"}`;
  return dialog(c, name, "Enviar sugestão", [
    inst(c, "alternador", `${name} · Tipo`, { n: "2", ativo: bug ? "2" : "1", o1: "Ideia", o2: "Problema" }, { width: "fill" }),
    col(`${name} · resumo`, { w: "fill", gap: 6 }, [
      T(`${name} · resumo · rótulo`, bug ? "O que deu errado? (vira o título)" : "Qual é a ideia? (vira o título)", { width: "fill", fontSize: 12, fontWeight: 600, color: c.ink }),
      inst(c, "area-texto", `${name} · resumo · campo`, bug
        ? { estado: "foco", conteudo: "valor", valor: "Exportar SVG perde a sombra do frame", placeholder: "Em uma frase", contador: "37/120" }
        : { estado: "foco", conteudo: "valor", valor: "Atalho para duplicar a página atual", placeholder: "Em uma frase", contador: "35/120" }, { height: 72 }),
    ]),
    inst(c, "checkbox", `${name} · Incluir`, { estado: env ? "marcado" : "desmarcado", rotulo: "Incluir versão e ambiente" }),
    envList(c, `${name} · ambiente`, env),
    inst(c, "nota-inspector", `${name} · aviso`, { tom: bug ? "aviso" : "info", texto: bug
      ? "O issue é público. Não cole nomes de clientes, chaves ou arquivos privados; descreva os passos no GitHub."
      : "O Paprika não envia nada. O botão abre o GitHub numa aba nova; você revisa e publica com a sua conta." }),
  ], [button(c, `${name} · Cancelar`, "Cancelar", "secundario"), button(c, `${name} · Continuar`, "Continuar no GitHub ↗", "primario")]);
}

// ------------------------------------------------------------------ ilustração do issue form do GitHub
function ghField(c, name, label, value, { h = 32, hint } = {}) {
  return col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { width: "fill", fontSize: 13, fontWeight: 600, color: c.ghInk }),
    ...(hint ? [T(`${name} · dica`, hint, { width: "fill", fontSize: 12, color: c.ghMuted })] : []),
    col(`${name} · caixa`, { w: "fill", h, gap: 2, pad: [7, 10, 7, 10], fill: c.ghField, radius: 6, stroke: { color: c.ghLine, width: 1 } },
      (Array.isArray(value) ? value : [value]).map((v, i) => T(`${name} · valor ${i + 1}`, v, { width: "fill", fontSize: 12, lineHeight: 1.45, color: v.startsWith("…") ? c.ghMuted : c.ghInk, ...(Array.isArray(value) ? { fontFamily: "JetBrains Mono" } : {}) }))),
  ]);
}
function github(c) {
  return col("GitHub (novo: ilustração, não é UI do Paprika)", { w: 440, gap: 0, fill: c.gh, radius: 10, stroke: { color: c.ghLine, width: 1 }, clip: true }, [
    row("GitHub · barra", { w: "fill", gap: 8, pad: [8, 12, 8, 12], fill: c.ghField }, [
      T("GitHub · url", "github.com/leonardo-moraes360/paprika/issues/new?template=idea.yml&…", { width: "fill", fontSize: 12, fontFamily: "JetBrains Mono", color: c.ghMuted }),
    ]),
    col("GitHub · corpo", { w: "fill", gap: 14, pad: 16 }, [
      T("GitHub · cabeçalho", "Idea", { width: "fill", fontSize: 16, fontWeight: 700, color: c.ghInk }),
      ghField(c, "GitHub · título", "Add a title *", "[Idea]: Atalho para duplicar a página atual"),
      ghField(c, "GitHub · problema", "What problem would this solve? *", "…", { h: 56, hint: "Describe the situation, not the solution." }),
      ghField(c, "GitHub · proposta", "What would you like to happen?", "…", { h: 56 }),
      ghField(c, "GitHub · área", "Area", "Canvas and editing"),
      ghField(c, "GitHub · ambiente", "Version and environment", ["Paprika 0.3.0 · Docker Compose", "Chrome 131 · Linux · pt-BR"], { h: 54, hint: "Filled in by the app. Edit or delete freely." }),
      row("GitHub · ações", { w: "fill", gap: 8 }, [
        { type: "frame", name: "GitHub · ações · espaço", width: "fill", height: 1 },
        row("GitHub · enviar", { gap: 0, pad: [6, 14, 6, 14], fill: "#1F883D", radius: 6 }, [T("GitHub · enviar · rótulo", "Create", { fontSize: 13, fontWeight: 600, color: "#FFFFFF" })]),
      ]),
    ]),
  ]);
}

const TEMPLATE = [
  ".github/ISSUE_TEMPLATE/",
  "  idea.yml        label: idea   título \"[Idea]: \"",
  "  bug_report.yml  label: bug    título \"[Bug]: \"",
  "  config.yml      blank_issues_enabled: true",
  "                  link: Discussions / docs",
  "",
  "Ideia: problem*, proposal, alternatives, area, environment",
  "Bug: what-happened*, steps*, expected*, area, environment",
  "",
  "URL: issues/new?template=idea.yml",
  "  &title=[Idea]: <resumo>",
  "  &environment=<5 linhas acima, se marcado>",
];
function templateCard(c) {
  return col("Template (novo: bloco de código)", { w: 440, gap: 4, pad: 14, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } }, [
    T("Template · rótulo", "ISSUE FORMS NO REPOSITÓRIO", { width: "fill", fontSize: 12, fontWeight: 700, color: c.muted, letterSpacing: 1 }),
    ...TEMPLATE.map((l, i) => (l
      ? T(`Template · linha ${i + 1}`, l, { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, lineHeight: 1.5, color: c.ink })
      : { type: "frame", name: `Template · espaço ${i + 1}`, width: "fill", height: 8 })),
  ]);
}

function scenarios(c) {
  return [
    { title: "1 · Entrada na barra lateral", text: "Item Enviar sugestão na seção Comunidade, junto de Explorar e Federações. É o único item ativo da seção hoje. Abre o diálogo; não sai do app direto.", node: sidebar(c, "Lateral · sugestão", { hover: true }) },
    { title: "2 · Entrada no Sobre", text: "O Sobre (aberto pela versão no rodapé) ganha um bloco curto com o mesmo destino. Útil para quem chega pela versão ao relatar um problema.", node: about(c) },
    { title: "3 · Ideia (padrão)", text: "Ideia é a aba padrão. O resumo vira o título do issue. A lista mostra exatamente o que vai na URL; nada é enviado pelo Paprika.", node: suggestDialog(c, "ideia") },
    { title: "4 · Problema", text: "Mesma tela com o template de bug. O aviso fica em tom de alerta porque o issue é público. Os passos e capturas são escritos no GitHub, que aceita imagens.", node: suggestDialog(c, "problema") },
    { title: "5 · Sem ambiente", text: "Desmarcar tira o bloco de ambiente da URL. Continuar no GitHub segue disponível; o resumo também é opcional.", node: suggestDialog(c, "ideia", { env: false }) },
    { title: "6 · Chega no GitHub assim", text: "Issue form com título e ambiente preenchidos pela URL. Labels e campos em inglês (idioma principal do repositório); texto em português é aceito.", node: col("Cenário 6 · pilha", { w: 440, gap: 16 }, [github(c), templateCard(c)]) },
  ];
}

function board(c) {
  return col(`${PAGE} · ${c.suffix}`, { w: "hug", gap: 28, pad: 48, fill: c.bg }, [
    col("Cabeçalho", { w: 1400, gap: 8 }, [
      T("Cabeçalho · rótulo", `SUGESTÕES · ${c.suffix.toUpperCase()}`, { fontSize: 12, fontWeight: 700, color: c.sel, letterSpacing: 1 }),
      T("Cabeçalho · título", "Enviar sugestão pelo GitHub", { fontSize: 28, fontWeight: 700, color: c.ink }),
      note(c, "Cabeçalho · texto", "O app só monta uma URL de issue form e abre numa aba nova: sem servidor, sem conta do Paprika, sem telemetria. Vai junto só versão, tipo de instalação, navegador e sistema (nome e versão maior), e idioma; nunca nomes de workspace, caminhos, chaves do time, nome do perfil ou IP. Componentes do guia (p.07): Cabeçalho de seção, Item de navegação, Perfil, Seletor de tema, Pílula, Alternador, Área de texto, Checkbox, Nota do inspector e Botão. Novos: lista do que vai junto, X de fechar e a ilustração do GitHub."),
    ]),
    row("Cenários", { gap: 40, align: "start" }, scenarios(c).map((s, i) =>
      col(`Cenário ${i + 1}`, { w: 440, gap: 12 }, [
        T(`Cenário ${i + 1} · título`, s.title, { fontSize: 14, fontWeight: 700, color: c.ink, width: "fill" }),
        note(c, `Cenário ${i + 1} · texto`, s.text),
        s.node,
      ]),
    )),
  ]);
}

const { pageId, roots } = await redrawBoardPage(call, PAGE, Object.values(THEMES).map((c) => ({ tree: board(c), label: `${PAGE} ${c.suffix}`, suffix: c.suffix })));
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id) })).slice(0, 3000));
if (args.png === "sim") await saveBoardShots(call, TICKET, roots, (r) => `enviar-sugestao-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
