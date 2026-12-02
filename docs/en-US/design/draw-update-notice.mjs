#!/usr/bin/env node
// Prancha "Aviso de nova versão": barra lateral do overview, diálogo Sobre (liga a checagem, que vem desligada) e
// diálogo de atualizar, em escuro e claro, com instâncias dos componentes do guia "Interface · marca (nov/2026)"
// (página 07): Campo de busca, Item de navegação, Perfil, Seletor de tema, Pílula, Checkbox, Botão e Alternador.
// Peças novas, marcadas "(novo)": o bloco de código com comandos e o X de fechar (o guia não tem esses dois).
//
// Uso (o export do guia vem do ambiente; com --png sim, os PNGs vão para docs/en-US/assets/boards/update-notice/):
//   PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> \
//     node docs/en-US/design/draw-update-notice.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
//
// Escreve só no workspace indicado; nunca troca o workspace ativo. Redesenhar apaga a página da prancha e a refaz.
import { readFileSync } from "node:fs";
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";

const TICKET = "update-notice";
const PAGE = "Aviso de nova versão";
const guidePath = process.env.PAPRIKA_GUIDE_EXPORT;
const args = boardArgs("PAPRIKA_GUIDE_EXPORT=<export do guia .paprika.json> draw-update-notice.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
if (!guidePath) {
  console.error("PAPRIKA_GUIDE_EXPORT é obrigatório (export do guia .paprika.json)");
  process.exit(2);
}

const guide = JSON.parse(readFileSync(guidePath, "utf8")).nodes;
const LIB = ["campo-busca", "item-nav", "perfil", "tema", "pilula", "botao", "alternador"];
const P7 = ["checkbox"];
const compId = (dark, key) => (LIB.includes(key) ? `lib-${dark ? "d" : "l"}-${key}` : `${dark ? "p7d" : "p7l"}-${key}`);
for (const key of [...LIB, ...P7])
  for (const dark of [true, false]) if (!guide[compId(dark, key)]) throw new Error(`o export do guia não tem ${compId(dark, key)}`);

const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

const THEMES = {
  dark: { suffix: "escuro", bg: "#141827", panel: "#191E2F", tile: "#1E2336", line: "#2C3350", ink: "#EEF0F7", muted: "#9AA3BF", sel: "#4CC7D8", code: "#10131F", shadow: "rgba(0,0,0,0.45)" },
  light: { suffix: "claro", bg: "#FBF4E6", panel: "#F6EDDC", tile: "#FFFFFF", line: "#EADFC9", ink: "#2A1A14", muted: "#6B5A50", sel: "#177A87", code: "#F4EBDA", shadow: "rgba(42,26,20,0.16)" },
};
const dark = (c) => c.suffix !== "claro";
const inst = (c, key, name, props, extra = {}) => ({ type: "frame", name, instanceOf: compId(dark(c), key), ...(props ? { propValues: props } : {}), ...extra });
const note = (c, name, text, o = {}) => T(name, text, { width: "fill", fontSize: 12, lineHeight: 1.45, color: c.muted, ...o });
const hr = (c, name) => ({ type: "rect", name, width: "fill", height: 1, fill: c.line });

// ------------------------------------------------------------------ barra lateral do overview
function sidebar(c, name, { update } = {}) {
  return col(name, { w: 256, h: 560, gap: 0, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    col(`${name} · topo`, { w: "fill", gap: 2, pad: 10 }, [
      inst(c, "campo-busca", `${name} · Busca`, { placeholder: "Buscar workspaces", atalho: true }),
      inst(c, "item-nav", `${name} · Workspaces`, { estado: "ativo", rotulo: "Workspaces", comContagem: true, contagem: "12" }),
      inst(c, "item-nav", `${name} · Arquivados`, { rotulo: "Arquivados", comContagem: true, contagem: "2" }),
    ]),
    hr(c, `${name} · divisória`),
    { type: "frame", name: `${name} · espaço`, width: "fill", height: "fill" },
    hr(c, `${name} · divisória do rodapé`),
    col(`${name} · rodapé`, { w: "fill", gap: 6, pad: 10 }, [
      inst(c, "item-nav", `${name} · Importar arquivos`, { rotulo: "Importar arquivos" }),
      ...(update ? [inst(c, "item-nav", `${name} · Atualização disponível`, { rotulo: "Atualização disponível", comContagem: true, contagem: update })] : []),
      inst(c, "perfil", `${name} · Perfil`, { nome: "Leonardo", detalhe: "Local" }),
      row(`${name} · linha final`, { w: "fill", gap: 8 }, [
        inst(c, "pilula", `${name} · Idioma`, { texto: "PT", icone: false }),
        T(`${name} · Versão`, "Paprika 0.1.0", { width: "fill", fontSize: 12, fontWeight: 600, color: c.muted, textAlign: "center", textDecoration: "underline" }),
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
const button = (c, name, rotulo, estilo = "primario") => inst(c, "botao", name, { estilo, rotulo });
const code = (c, name, lines) =>
  col(`${name} (novo: bloco de código)`, { w: "fill", gap: 4, pad: 12, fill: c.code, radius: 8, stroke: { color: c.line, width: 1 } }, [
    row(`${name} · topo`, { w: "fill", gap: 8 }, [
      T(`${name} · rótulo`, "Terminal", { width: "fill", fontSize: 11, fontWeight: 700, color: c.muted, letterSpacing: 1 }),
      T(`${name} · copiar`, "Copiar", { fontSize: 12, fontWeight: 600, color: c.sel }),
    ]),
    ...lines.map((l, i) => T(`${name} · linha ${i + 1}`, l, { width: "fill", fontFamily: "JetBrains Mono", fontSize: 12, lineHeight: 1.5, color: c.ink })),
  ]);
const kv = (c, name, k, v) => row(name, { w: "fill", gap: 8 }, [T(`${name} · chave`, k, { width: 120, fontSize: 13, color: c.muted }), T(`${name} · valor`, v, { width: "fill", fontSize: 13, fontWeight: 600, color: c.ink })]);
const status = (c, name, text, tone) =>
  row(name, { w: "fill", gap: 8 }, [
    { type: "ellipse", name: `${name} · ponto`, width: 8, height: 8, fill: tone },
    T(`${name} · texto`, text, { width: "fill", fontSize: 13, color: c.ink }),
  ]);

const PRIVACY = "Ligado, o Paprika consulta a lista de versões do GitHub uma vez por dia. Não envia nada seu: sem id, sem dados dos workspaces. Desligado, nenhuma conexão é feita.";

function aboutOff(c) {
  return dialog(c, "Sobre · desligado", "Sobre o Paprika", [
    kv(c, "Sobre · versão", "Versão", "0.1.0"),
    hr(c, "Sobre · divisória"),
    inst(c, "checkbox", "Sobre · Avisar", { estado: "desmarcado", rotulo: "Avisar quando houver versão nova" }),
    note(c, "Sobre · privacidade", PRIVACY),
  ], [button(c, "Sobre · Fechar botão", "Fechar", "secundario")]);
}
function aboutOn(c) {
  return dialog(c, "Sobre · ligado", "Sobre o Paprika", [
    kv(c, "Sobre · versão", "Versão", "0.1.0"),
    hr(c, "Sobre · divisória"),
    inst(c, "checkbox", "Sobre · Avisar", { estado: "marcado", rotulo: "Avisar quando houver versão nova" }),
    note(c, "Sobre · privacidade", PRIVACY),
    status(c, "Sobre · situação", "Você está na versão mais nova. Verificado hoje às 18:04.", "#3FB37F"),
  ], [button(c, "Sobre · Verificar agora", "Verificar agora", "secundario"), button(c, "Sobre · Fechar botão", "Fechar", "primario")]);
}
function updateDialog(c, tab) {
  const tabs = { compose: 1, imagem: 2, fonte: 3 };
  const cmds = {
    compose: ["cd paprika", "git pull", "docker compose up -d --build"],
    imagem: ["docker pull ghcr.io/leonardo-moraes360/paprika:0.2.0", "docker rm -f paprika", "docker run -d --name paprika -p 127.0.0.1:4777:4777 \\", "  -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:0.2.0"],
  }[tab];
  const name = `Atualizar · ${tab}`;
  return dialog(c, name, "Paprika 0.2.0 está disponível", [
    note(c, `${name} · corpo`, "Você usa a 0.1.0. Atualizar não apaga nada: seus workspaces ficam no volume de dados.", { fontSize: 13, color: c.ink }),
    inst(c, "alternador", `${name} · Como você instalou`, { n: "3", ativo: String(tabs[tab]), o1: "Docker Compose", o2: "Imagem pronta", o3: "Código-fonte" }, { width: "fill" }),
    code(c, `${name} · comandos`, cmds),
    T(`${name} · novidades`, "O que mudou na 0.2.0 (GitHub) ↗", { fontSize: 13, fontWeight: 600, color: c.sel, textDecoration: "underline" }),
  ], [button(c, `${name} · Pular`, "Pular esta versão", "secundario"), button(c, `${name} · Fechar botão`, "Entendi", "primario")]);
}

function scenarios(c) {
  return [
    { title: "1 · Padrão: checagem desligada", text: "Nada sai da máquina. O rodapé mostra a versão; clicar nela abre Sobre o Paprika, onde a pessoa liga o aviso. Sem item de atualização.", node: sidebar(c, "Lateral · padrão") },
    { title: "2 · Sobre o Paprika (desligado)", text: "Uma caixa liga a checagem, gravada no servidor (vale para todos os navegadores). Com PAPRIKA_UPDATE_CHECK definido, a caixa fica desabilitada e diz que veio do ambiente. Em build dev ela fica desabilitada: não há versão para comparar.", node: aboutOff(c) },
    { title: "3 · Sobre o Paprika (ligado, em dia)", text: "Mostra o resultado da última consulta. Verificar agora consulta na hora. Sem rede, a linha diz que não deu para verificar e o app segue normal.", node: aboutOn(c) },
    { title: "4 · Versão nova encontrada", text: "Aparece um item no rodapé com o número da versão nova. Nada pisca e nada abre sozinho. O editor não muda.", node: sidebar(c, "Lateral · versão nova", { update: "0.2.0" }) },
    { title: "5 · Como atualizar (Docker Compose)", text: "O item abre este diálogo. A aba inicial segue a instalação detectada (container ou não). Pular esta versão esconde o item até sair a seguinte (preferência deste navegador).", node: updateDialog(c, "compose") },
    { title: "6 · Como atualizar (imagem pronta)", text: "Para quem usa a imagem publicada (GHCR ou Docker Hub). Código-fonte mostra git pull, pnpm install, pnpm build e paprika serve.", node: updateDialog(c, "imagem") },
  ];
}

function board(c) {
  return col(`${PAGE} · ${c.suffix}`, { w: "hug", gap: 28, pad: 48, fill: c.bg }, [
    col("Cabeçalho", { w: 1400, gap: 8 }, [
      T("Cabeçalho · rótulo", `AVISO DE VERSÃO · ${c.suffix.toUpperCase()}`, { fontSize: 12, fontWeight: 700, color: c.sel, letterSpacing: 1 }),
      T("Cabeçalho · título", "Avisar quando houver versão nova", { fontSize: 28, fontWeight: 700, color: c.ink }),
      note(c, "Cabeçalho · texto", "Checagem desligada por padrão (opt-in). O servidor consulta a última release do GitHub uma vez por dia e o app só mostra o aviso; nada se atualiza sozinho. Componentes do guia (p.07): Campo de busca, Item de navegação, Perfil, Seletor de tema, Pílula, Checkbox, Botão e Alternador. Novos: bloco de código e X de fechar."),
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
console.log(textOf(await call("lint_design", { rootId: roots[0].id })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, TICKET, roots, (r) => `aviso-de-versao-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
