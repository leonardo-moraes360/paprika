// CSS Grid · etapa 3 (ADR 0011, seção Interface): prancha do inspector e das alças do grid.
// Desenha, no workspace passado por --workspace (o app é a4dsy2qnvp):
//   - 2 componentes novos na página "0 · Biblioteca (da marca)" (frames "novos (grade)", x = 9760);
//   - a página "Grid · inspector e alças" com duas pranchas por tema (inspector; alças no canvas).
// Re-executável: apaga e recria só o que é dele (ids com prefixo grd- e lib-{d|l}-{alca-espaco,rotulo-trilha}).
// Só escreve no workspace de --workspace (todas as chamadas levam workspaceId; nunca open_workspace).
// Uso:
//   node design/ui-app/grid/draw-grid.mjs --workspace a4dsy2qnvp            desenha
//   node design/ui-app/grid/draw-grid.mjs --workspace a4dsy2qnvp --png-only  só exporta os PNGs (render_screenshot)
import { writeFileSync, mkdirSync } from "node:fs";

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const WS = arg("workspace");
if (!WS) { console.error("uso: node draw-grid.mjs --workspace ID [--png-only] [--url http://127.0.0.1:4777/mcp]"); process.exit(2); }
const URL_ = arg("url") ?? process.env.PAPRIKA_MCP ?? "http://127.0.0.1:4777/mcp";
const PAGE_NAME = "Grid · inspector e alças";
const LIB_PAGE_NAME = "0 · Biblioteca (da marca)";
const BATCH = "Grid · inspector e alças (ADR 0011)";

let rid = 0;
async function rawCall(name, args = {}) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rid, method: "tools/call", params: { name, arguments: { workspaceId: WS, ...args } } }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${name}: ${JSON.stringify(body.error)}`);
  const r = body.result;
  if (r.isError) throw new Error(`${name}: ${r.content?.map((c) => c.text).join("\n")}`);
  return { ...(r.structuredContent ?? JSON.parse(r.content.find((c) => c.type === "text")?.text ?? "{}")), _content: r.content };
}
const call = (name, args) => rawCall(name, { batch: BATCH, ...args });
const read = rawCall;

// ---------- paleta (a mesma das pranchas PAP-A-069) ----------
const P = {
  d: {
    name: "escuro", bg: "#141827", surf: "#1E2336", line: "#2C3350", text: "#EEF0F7", muted: "#9AA3BF", active: "#272D45",
    field: "#141827", fieldBorder: "#686E84", canvas: "#0F1220", grid: "#20263D", accent: "#4CC7D8", onAccent: "#141827",
    redText: "#EF5743", item: "#272D45", itemSel: "#274456", libY: 0,
    spr: { link: "spr-d-i10zsq5c-9aa3bf-18-2", x: "spr-d-i9h4nr9-9aa3bf-18-2" },
    novo: { bg: "#423C36", fg: "#FFC233" },
  },
  l: {
    name: "claro", bg: "#FBF4E6", surf: "#FFFFFF", line: "#EADFC9", text: "#2A1A14", muted: "#6B5A50", active: "#F6EEDF",
    field: "#FBF4E6", fieldBorder: "#978A7B", canvas: "#F1E8D5", grid: "#E6DBC5", accent: "#1FA3B5", onAccent: "#2A1A14",
    redText: "#CC3A27", item: "#F6EEDF", itemSel: "#D9EEF0", libY: 6920.7,
    spr: { link: "spr-l-i10zsq5c-6b5a50-18-2", x: "spr-l-i9h4nr9-6b5a50-18-2" },
    novo: { bg: "#FDF2D6", fg: "#906707" },
  },
};

const DECO = { lintIgnore: ["non-text-contrast"] }; // bordas decorativas (cartões, painéis, canvas)
const text = (id, name, value, size, weight, color, extra = {}) => ({
  type: "text", id, name, text: value, fontSize: size, fontWeight: weight, color, fontFamily: "Inter", lineHeight: 1.45, ...extra,
});
const col = (id, name, gap, children, extra = {}) => ({
  type: "frame", id, name, width: "fill", height: "hug", clip: false, layout: { mode: "column", gap }, children, ...extra,
});
const row = (id, name, gap, children, extra = {}) => ({
  type: "frame", id, name, width: "fill", height: "hug", clip: false, layout: { mode: "row", gap, align: "center" }, children, ...extra,
});

// ---------- instâncias dentro da árvore ----------
// Um nó { inst: {...} } vira um frame-invólucro (para manter a ordem entre irmãos) e a instância é criada nele depois.
let pending = [];
function I(id, name, comp, propValues = {}, opts = {}) {
  return { inst: { id, name, comp, propValues, ...opts } };
}
function expand(node) {
  if (node.inst) {
    const s = node.inst;
    pending.push(s);
    return {
      type: "frame", id: `${s.id}-w`, name: `${s.name} · lugar`, width: s.w ?? "fill", height: "hug", clip: false,
      layout: { mode: "column", gap: 0, align: s.align ?? "start" }, children: [],
    };
  }
  if (node.children) return { ...node, children: node.children.map(expand) };
  return node;
}
const partCache = new Map();
async function part(t, key, name) {
  const k = `${t}|${key}|${name}`;
  if (partCache.has(k)) return partCache.get(k);
  let frontier = [`lib-${t}-${key}`];
  while (frontier.length) {
    const { nodes } = await read("get_nodes", { ids: frontier });
    for (const n of nodes) if (n.name === name) { partCache.set(k, n.id); return n.id; }
    frontier = nodes.flatMap((n) => n.children ?? []);
  }
  throw new Error(`parte "${name}" não achada em lib-${t}-${key}`);
}
async function flush(t) {
  const list = pending; pending = [];
  for (const s of list) {
    const overrides = {};
    for (const [pname, props] of Object.entries(s.parts ?? {})) overrides[await part(t, s.comp, pname)] = props;
    await call("create_instance", {
      componentId: `lib-${t}-${s.comp}`, parentId: `${s.id}-w`, id: s.id, name: s.name, propValues: s.propValues,
      ...(Object.keys(overrides).length ? { overrides } : {}), ...(s.slots ? { slots: s.slots } : {}), ...(s.scale ? { scale: s.scale } : {}),
    });
  }
}
async function create(parentId, nodes, t) {
  const r = await call("create_nodes", { parentId, place: "none", nodes: nodes.map(expand) });
  await flush(t);
  return r;
}

// ---------- componentes novos ----------
function alcaTree(t) {
  const c = P[t];
  const k = `lib-${t}-alca-espaco`;
  const bar = (o, e) => ({
    type: "rect", id: `${k}--${o}-${e}`, name: `Alça de espaçamento · ${o} · ${e}`,
    width: o === "vertical" ? 8 : 22, height: o === "vertical" ? 22 : 8, radius: 4,
    fill: e === "arrastando" ? c.accent : c.surf, stroke: { color: c.accent, width: 1.5 },
    // Mesma cor do app (--color-select-brand); no claro dá 2,6:1 contra a faixa: achado aberto para o app, não para a prancha.
    ...(t === "l" ? DECO : {}),
    bind: { variant: { orientacao: o, estado: e } },
  });
  return {
    type: "frame", id: k, name: "Alça de espaçamento", component: true, componentProps: ALCA_PROPS, width: "hug", height: "hug", clip: false,
    layout: { mode: "row", gap: 0, align: "center" },
    children: [bar("vertical", "normal"), bar("vertical", "arrastando"), bar("horizontal", "normal"), bar("horizontal", "arrastando")],
  };
}
const ALCA_PROPS = [
  { name: "orientacao", type: "variant", default: "vertical", options: ["vertical", "horizontal"] },
  { name: "estado", type: "variant", default: "normal", options: ["normal", "arrastando"] },
];

function rotuloTree(t) {
  const c = P[t];
  const k = `lib-${t}-rotulo-trilha`;
  const corpo = (e, bg, fg, stroke) => ({
    type: "frame", id: `${k}--${e}`, name: `Rótulo de trilha · ${e}`, width: "hug", height: 20, radius: 4, fill: bg,
    ...(stroke ? { stroke: { color: stroke, width: 1 }, ...DECO } : {}), clip: false, bind: { variant: { estado: e } },
    layout: { mode: "row", gap: 0, padding: [0, 6, 0, 6], align: "center", justify: "center" },
    children: [text(`${k}--${e}-t`, `Rótulo de trilha · ${e} · texto`, "1fr", 12, 600, fg, { bind: { text: "texto" }, lineHeight: 1.3 })],
  });
  return {
    type: "frame", id: k, name: "Rótulo de trilha", component: true, componentProps: ROTULO_PROPS, width: "hug", height: "hug", clip: false,
    layout: { mode: "row", gap: 0, align: "center" },
    children: [corpo("normal", c.surf, c.muted, c.line), corpo("ativo", c.accent, c.onAccent)],
  };
}
const ROTULO_PROPS = [
  { name: "texto", type: "text", default: "1fr" },
  { name: "estado", type: "variant", default: "normal", options: ["normal", "ativo"] },
];

const LIB_COMPS = [
  {
    key: "alca-espaco", name: "Alça de espaçamento", tree: alcaTree, w: 120,
    origem: "Origem: grade (ADR 0011, etapa 3). É a alça que o canvas já desenha para gap e padding (canvas/overlays/spacing-handles.tsx: barra 8 × 22, fundo do painel, anel 1,5 px da marca), agora como componente para as pranchas. Arrastando: preenchida com a cor da marca.\nNovo, não está no guia.\nProps: orientacao (vertical/horizontal), estado (normal/arrastando)",
  },
  {
    key: "rotulo-trilha", name: "Rótulo de trilha", tree: rotuloTree, w: 120,
    origem: "Origem: grade (ADR 0011, etapa 3). Valor declarado de uma trilha (1fr, 160, hug) no topo e à esquerda do frame em grade selecionado. Ativo: a trilha cuja alça ou linha do inspector está em uso.\nNovo, não está no guia.\nProps: texto, estado (normal/ativo)",
  },
];

function libFrame(t) {
  const c = P[t];
  const id = `grd-lib-${t}`;
  const card = (comp) => ({
    type: "frame", id: `${id}-card-${comp.key}`, name: `Card · ${comp.name}`, width: 352, height: "hug", fill: c.surf,
    stroke: { color: c.line, width: 1 }, radius: 12, clip: true, ...DECO, layout: { mode: "column", gap: 12, padding: 20 },
    children: [
      row(`${id}-card-${comp.key}-topo`, `Card · ${comp.name} · topo`, 8, [
        text(`${id}-card-${comp.key}-nome`, `Card · ${comp.name} · nome`, comp.name, 15, 700, c.text, { layoutGrow: 1, lineHeight: 1.4 }),
      ]),
      text(`${id}-card-${comp.key}-origem`, `Card · ${comp.name} · origem`, comp.origem, 12, 400, c.muted, { width: "fill" }),
      {
        type: "frame", id: `${id}-card-${comp.key}-amostra`, name: `Card · ${comp.name} · amostra`, width: "fill", height: "hug",
        fill: c.bg, radius: 8, clip: false, layout: { mode: "row", gap: 16, padding: 16, align: "center" },
        children: [{
          type: "frame", id: `${id}-slot-${comp.key}`, name: `${comp.name} · slot`, width: comp.w, height: "hug", clip: false,
          layout: { mode: "column", gap: 0 }, children: [comp.tree(t)],
        }],
      },
    ],
  });
  return {
    type: "frame", id, name: `0 · Biblioteca · novos (grade) · ${c.name}`, x: 9760, y: c.libY, width: 1440, height: "hug",
    fill: c.bg, clip: true, layout: { mode: "column", gap: 24, padding: [48, 64, 64, 64] },
    children: [
      col(`${id}-cab`, "Novos (grade) · cabeçalho", 8, [
        text(`${id}-secao`, "Novos (grade) · seção", "NOVOS (GRADE · ADR 0011 · ETAPA 3)", 12, 700, c.muted),
        text(`${id}-manchete`, "Novos (grade) · manchete", "Alça de espaçamento e rótulo de trilha.", 28, 700, c.text, { width: "fill", lineHeight: 1.3 }),
        text(`${id}-apoio`, "Novos (grade) · apoio",
          "Feitos por design/ui-app/grid/draw-grid.mjs, ao lado das pranchas da biblioteca (que não mudaram). Ids lib-{d|l}-chave; instâncias na página “Grid · inspector e alças”. Levar ao guia (m1nbvc1i13, página 07, seção Novos) quando aprovados.",
          14, 400, c.muted, { width: 1000, lineHeight: 1.5 }),
      ]),
      { ...row(`${id}-cards`, "Novos (grade) · cards", 24, LIB_COMPS.map(card)), layout: { mode: "row", gap: 24, align: "start" } },
    ],
  };
}

// ---------- inspector ----------
const PANEL_W = 320;
function panel(t, id, name, sections) {
  const c = P[t];
  return {
    type: "frame", id, name, width: PANEL_W, height: "hug", fill: c.surf, stroke: { color: c.line, width: 1 }, radius: 10, clip: true, ...DECO,
    layout: { mode: "column", gap: 0 }, children: sections,
  };
}
function section(t, id, titulo, content) {
  const c = P[t];
  return col(id, `Seção · ${titulo}`, 0, [
    { type: "rect", id: `${id}-borda`, name: `Seção · ${titulo} · borda`, width: "fill", height: 1, fill: c.line },
    I(`${id}-cab`, `Seção · ${titulo} · cabeçalho`, "secao", { titulo, estado: "aberta", estilo: "inspector", acoes: false }),
    { ...col(`${id}-cont`, `Seção · ${titulo} · conteúdo`, 8, content), layout: { mode: "column", gap: 8, padding: [0, 14, 14, 14] } },
  ]);
}
const label = (t, id, s, extra = {}) => text(id, `${s} · rótulo`, s, 12, 600, P[t].muted, { lineHeight: 1.4, ...extra });
const labeled = (t, id, s, field) => col(id, s, 6, [label(t, `${id}-r`, s), field]);
const num = (id, name, prefixo, valor, unidade, opts = {}) => I(id, name, "numero", { prefixo, valor, unidade }, opts);
const sel = (id, name, valor, opts = {}) => I(id, name, "select", { valor }, opts);
const iconBtn = (t, id, name, sprite, estado = "normal") =>
  I(id, name, "botao-icone-app", { estado, borda: estado !== "ativo" }, { slots: { icone: [P[t].spr[sprite]] }, scale: 1.125, w: "hug" });
const NOUNIT = { parts: { "Campo numérico · unidade": { visible: false } } };
const btn = (id, name, rotulo) => I(id, name, "botao", { estilo: "secundario-pequeno", rotulo }, { w: "hug" });

// Uma linha por trilha: índice, tipo (Menu dropdown), valor (Campo numérico; some no hug), remover.
function track(t, id, axis, i, tipo, valor, opts = {}) {
  const c = P[t];
  const kids = [
    text(`${id}-i`, `Trilha ${i} · índice`, String(i), 12, 600, c.muted, { width: 14, lineHeight: 1.4 }),
    sel(`${id}-tipo`, `Trilha ${i} · tipo`, tipo, { w: 76 }),
  ];
  if (tipo === "hug") {
    kids.push({
      type: "frame", id: `${id}-hug`, name: `Trilha ${i} · ajusta ao conteúdo`, width: "fill", height: 36, clip: false,
      layout: { mode: "row", align: "center", padding: [0, 4, 0, 4] },
      children: [text(`${id}-hug-t`, `Trilha ${i} · ajusta ao conteúdo · texto`, "ajusta ao conteúdo", 12, 400, c.muted, { lineHeight: 1.4 })],
    });
  } else {
    kids.push(num(`${id}-valor`, `Trilha ${i} · valor`, "#", valor, tipo, { parts: { "Campo numérico · prefixo": { visible: false } } }));
  }
  kids.push(iconBtn(t, `${id}-rem`, `Trilha ${i} · remover ${axis}`, "x", opts.remDisabled ? "desabilitado" : "normal"));
  return row(id, `Trilha · ${axis} ${i}`, 8, kids);
}
function tracksBlock(t, id, titulo, tracks, addLabel, extra = []) {
  return col(id, titulo, 6, [
    row(`${id}-cab`, `${titulo} · cabeçalho`, 8, [label(t, `${id}-r`, titulo, { layoutGrow: 1 }), ...extra]),
    ...tracks.map(([tipo, valor], i) => track(t, `${id}-${i + 1}`, titulo.toLowerCase(), i + 1, tipo, valor)),
    btn(`${id}-add`, `${titulo} · adicionar`, addLabel),
  ]);
}

function modoRow(t, id, modo = "grade") {
  return row(id, "Layout · modo", 8, [
    labeled(t, `${id}-modo`, "Modo", sel(`${id}-modo-m`, "Modo · menu", modo)),
    labeled(t, `${id}-rec`, "Recortar", sel(`${id}-rec-m`, "Recortar · menu", "sim")),
  ]);
}

function panelTracks(t, id, rowsDefined) {
  const c = P[t];
  const linhas = rowsDefined
    ? tracksBlock(t, `${id}-lin`, "Linhas", [["px", "120"], ["fr", "1"], ["hug"]], "+ linha",
      [btn(`${id}-lin-auto`, "Linhas · voltar ao automático", "Automático")])
    : col(`${id}-lin`, "Linhas", 6, [
      row(`${id}-lin-cab`, "Linhas · cabeçalho", 8, [
        label(t, `${id}-lin-r`, "Linhas", { layoutGrow: 1 }),
        I(`${id}-lin-auto`, "Linhas · automático", "pilula", { texto: "automático (hug)", icone: false }, { w: "hug" }),
      ]),
      I(`${id}-lin-nota`, "Linhas · nota", "nota-inspector", { tom: "info", texto: "Sem linhas definidas: cada linha nova ajusta ao conteúdo." }),
      btn(`${id}-lin-add`, "Linhas · adicionar", "+ linha"),
    ]);
  return panel(t, id, `Painel · ${rowsDefined ? "linhas definidas" : "linhas automáticas"}`, [
    section(t, `${id}-lay`, "Layout auto", [
      modoRow(t, `${id}-modo`),
      tracksBlock(t, `${id}-col`, "Colunas", [["fr", "1"], ["fr", "1"], ["fr", "1"]], "+ coluna"),
      linhas,
    ]),
  ]);
}

function modoMenu(t, id) {
  const c = P[t];
  return {
    type: "frame", id, name: "Modo · menu aberto", width: 160, height: "hug", fill: c.surf, stroke: { color: c.line, width: 1 }, radius: 8, ...DECO,
    clip: true, layout: { mode: "column", gap: 2, padding: 6 },
    children: [
      I(`${id}-1`, "Modo · livre", "item", { rotulo: "livre", marcado: false }),
      I(`${id}-2`, "Modo · linha", "item", { rotulo: "linha", marcado: false }),
      I(`${id}-3`, "Modo · coluna", "item", { rotulo: "coluna", marcado: false }),
      I(`${id}-4`, "Modo · grade", "item", { rotulo: "grade", marcado: true }),
    ],
  };
}

function gapRow(t, id, linked, gx, gy) {
  return row(id, `Espaço · ${linked ? "elo ligado" : "elo desligado"}`, 8, [
    labeled(t, `${id}-gx`, "Gap coluna", num(`${id}-gx-n`, "Gap coluna · campo", "↔", gx, "px", NOUNIT)),
    labeled(t, `${id}-gy`, "Gap linha", num(`${id}-gy-n`, "Gap linha · campo", "↕", gy, "px", NOUNIT)),
    col(`${id}-elo`, "Elo", 6, [
      label(t, `${id}-elo-r`, " ", { name: "Elo · rótulo (vazio)", lintIgnore: ["empty-text"] }),
      iconBtn(t, `${id}-elo-b`, linked ? "Elo · ligado (gap único)" : "Elo · desligado", "link", linked ? "ativo" : "normal"),
    ], { width: "hug" }),
  ], { layout: { mode: "row", gap: 8, align: "end" } });
}

function panelGaps(t, id) {
  const c = P[t];
  return panel(t, id, "Painel · espaços e distribuição", [
    section(t, `${id}-lay`, "Layout auto", [
      text(`${id}-sub1`, "Estado · elo ligado", "Elo ligado: um gap só", 12, 400, c.muted, { lineHeight: 1.4 }),
      gapRow(t, `${id}-g1`, true, "16", "16"),
      text(`${id}-sub2`, "Estado · elo desligado", "Elo desligado: coluna e linha", 12, 400, c.muted, { lineHeight: 1.4 }),
      gapRow(t, `${id}-g2`, false, "24", "16"),
      row(`${id}-pad`, "Layout · padding", 8, [
        labeled(t, `${id}-pad-p`, "Padding", num(`${id}-pad-n`, "Padding · campo", "P", "24", "px")),
      ]),
      btn(`${id}-pad-lados`, "Padding · por lado", "Padding por lado"),
      row(`${id}-dist`, "Layout · distribuição", 8, [
        labeled(t, `${id}-al`, "Alinhar item", sel(`${id}-al-m`, "Alinhar · menu", "esticar")),
        labeled(t, `${id}-ju`, "Distribuir grade", sel(`${id}-ju-m`, "Distribuir · menu", "início")),
      ]),
      I(`${id}-nota`, "Distribuição · nota", "nota-inspector", { tom: "info", texto: "Na grade, Alinhar põe cada item na célula; Distribuir move a grade no frame." }),
    ]),
  ]);
}

function cellBlock(t, id, colStart, colSpan, rowStart, rowSpan, aviso) {
  const c = P[t];
  const head = row(`${id}-h`, "Célula · cabeçalhos", 8, [
    text(`${id}-h0`, "Célula · cabeçalho vazio", " ", 12, 600, c.muted, { width: 52, lineHeight: 1.4, lintIgnore: ["empty-text"] }),
    label(t, `${id}-h1`, "Início", { width: "fill" }),
    label(t, `${id}-h2`, "Span", { width: "fill" }),
  ]);
  const line = (k, nome, start, span) => row(`${id}-${k}`, `Célula · ${nome}`, 8, [
    text(`${id}-${k}-r`, `Célula · ${nome} · rótulo`, nome, 12, 600, c.muted, { width: 52, lineHeight: 1.4 }),
    num(`${id}-${k}-ini`, `Célula · ${nome} · início`, "#", start ?? "auto", "-",
      start ? NOUNIT : { parts: { ...NOUNIT.parts, "Campo numérico · valor": { color: c.muted } } }),
    num(`${id}-${k}-span`, `Célula · ${nome} · span`, "×", span, "-", NOUNIT),
  ]);
  return col(id, "Célula na grade", 8, [
    label(t, `${id}-t`, "Célula na grade"),
    head,
    line("col", "Coluna", colStart, colSpan),
    line("lin", "Linha", rowStart, rowSpan),
    ...(aviso ? [I(`${id}-aviso`, "Célula · aviso span-overflow", "nota-inspector", { tom: "aviso", texto: aviso })] : []),
  ]);
}
function panelChild(t, id, cell, nome) {
  return panel(t, id, `Painel · filho · ${nome}`, [
    section(t, `${id}-pos`, "Posição e tamanho", [
      row(`${id}-tam`, "Tamanho", 8, [num(`${id}-l`, "L", "L", "fill", "-", NOUNIT), num(`${id}-a`, "A", "A", "fill", "-", NOUNIT)]),
      cellBlock(t, `${id}-cel`, ...cell),
    ]),
  ]);
}

const INSP_CARDS = [
  {
    key: "1", titulo: "(1) Modo grade e trilhas",
    apoio: "Modo ganha a quarta opção, “grade”. Uma linha por trilha: tipo (px, fr, hug), valor (some no hug) e remover. Bento 1fr 1fr 1fr.",
  },
  {
    key: "2", titulo: "(2) Gaps, alinhar e distribuir",
    apoio: "Gap de coluna e de linha com um elo que os mantém iguais (gap único). Padding como hoje. Alinhar = item na célula; Distribuir = grade no frame.",
  },
  {
    key: "3", titulo: "(3) Filho dentro da grade",
    apoio: "Célula: coluna e linha com início e span (início vazio = auto). Crescer não aparece. O aviso do lint grid-span-overflow fica no grupo.",
  },
];

const DECISOES = [
  "Modo continua no Menu dropdown (hoje layout-section.tsx usa um Select, não um segmentado) e ganha a quarta opção “grade”. Um segmentado de quatro não cabe ao lado de Recortar em 292 px; trocar o controle é outra mudança.",
  "Trilhas: tipo em menu (px, fr, hug) e valor em Campo numérico; hug esconde o valor. Trocar o tipo converte: px → fr vira 1fr, fr → px usa a largura medida, para nada pular. Trilha “$token” mostra o token no campo, como o padding. Máximo 24: “+ coluna” desabilita com dica; a última coluna não se remove (columns precisa de 1).",
  "Linhas sem rows: pílula “automático (hug)” e nota. “+ linha” escreve rows com as linhas que já existem (todas hug) mais a nova; “Automático” apaga rows.",
  "Elo do gap: ligado quando só gap está definido; editar escreve gap. Desligar copia gap para columnGap e rowGap. Ligar de novo com valores diferentes usa o da coluna nos dois, num passo de desfazer.",
  "Wrap: o inspector de hoje não mostra wrap (o campo existe só no schema), então não há o que esconder na grade. Trocar para grade mantém wrap guardado, ignorado, como o contourPath. Se o wrap entrar no painel, ele some na grade em vez de ficar desabilitado: não há como ligá-lo ali, e a nota de Distribuição já diz o que vale.",
  "Célula: início vazio mostra “auto” e apagar o número volta ao automático (nunca 0). Span vazio = 1. Escreve só o que difere do padrão: {start} ou {span}, e nada quando os dois são auto/1. Crescer e Ignorar layout seguem a regra de hoje: Crescer não aparece na grade.",
  "Aviso de span: Nota do inspector (aviso) dentro do grupo Célula, com as trilhas pedidas e as declaradas. O inspector não corta o span; quem decide é a pessoa.",
  "Criar grade a partir da seleção: fica para depois. Inferir colunas, spans e gaps de uma seleção solta é ambíguo, e Mod+Alt+G já envolve em frame. Proposta para a próxima etapa: item “Envolver em grade” no menu de contexto com 2+ irmãos (colunas pelos x distintos, rows automático, gap pela mediana), e o MCP primeiro (wrap_nodes com layout grid).",
];

function boardHead(t, id, titulo, apoio) {
  const c = P[t];
  return col(`${id}-cab`, "Cabeçalho", 8, [
    text(`${id}-secao`, "Cabeçalho · seção", "GRADE · ADR 0011 · ETAPA 3 · INTERFACE", 12, 700, c.muted),
    text(`${id}-manchete`, "Cabeçalho · manchete", titulo, 28, 700, c.text, { width: "fill", lineHeight: 1.3 }),
    text(`${id}-apoio`, "Cabeçalho · apoio", apoio, 14, 400, c.muted, { width: 1000, lineHeight: 1.5 }),
  ]);
}
function rulesCard(t, id, title, items) {
  const c = P[t];
  return {
    type: "frame", id, name: title, width: "fill", height: "hug", fill: c.surf, stroke: { color: c.line, width: 1 }, radius: 16, ...DECO,
    clip: true, layout: { mode: "column", gap: 10, padding: 24 },
    children: [
      text(`${id}-t`, `${title} · título`, title, 14, 700, c.text),
      ...items.map((s, i) => ({
        ...row(`${id}-${i + 1}`, `${title} · ${i + 1}`, 8, [
          text(`${id}-${i + 1}-n`, `${title} · ${i + 1} · nº`, String(i + 1), 13, 700, c.redText, { width: 16 }),
          text(`${id}-${i + 1}-x`, `${title} · ${i + 1} · texto`, s, 13, 400, c.text, { width: "fill" }),
        ]),
        layout: { mode: "row", gap: 8, align: "start" },
      })),
    ],
  };
}
function scenario(t, id, s, body) {
  const c = P[t];
  return {
    type: "frame", id, name: `Cenário ${s.titulo}`, width: "fill", height: "hug", clip: false, layout: { mode: "column", gap: 8 },
    children: [
      text(`${id}-t`, `Cenário ${s.key} · título`, s.titulo, 15, 700, c.text, { lineHeight: 1.4 }),
      text(`${id}-a`, `Cenário ${s.key} · apoio`, s.apoio, 13, 400, c.muted, { width: "fill", height: 57 }),
      ...body,
    ],
  };
}
const caption = (t, id, s) => text(id, `Legenda · ${s}`, s, 12, 600, P[t].muted, { lineHeight: 1.4 });

async function drawInspector(t, pageId, x, y) {
  const c = P[t];
  const id = `grd-${t}-insp`;
  const [s1, s2, s3] = INSP_CARDS;
  const board = {
    type: "frame", id, name: `Grid · inspector · ${c.name}`, x, y, width: 1440, height: "hug", fill: c.bg, clip: true,
    layout: { mode: "column", gap: 28, padding: [48, 40, 56, 40] },
    children: [
      boardHead(t, id, "Grade no inspector: trilhas, gaps e célula do filho",
        "Seção Layout auto com o modo grade (frame selecionado) e Posição e tamanho de um filho da grade. Só componentes da Biblioteca (da marca); nenhum novo nesta prancha."),
      {
        type: "frame", id: `${id}-cen`, name: "Cenários", width: "fill", height: "hug", clip: false, layout: { mode: "row", gap: 32, align: "start" },
        children: [
          scenario(t, `${id}-c1`, s1, [
            caption(t, `${id}-c1-l1`, "Linhas automáticas (sem rows)"), panelTracks(t, `${id}-c1-p1`, false),
            caption(t, `${id}-c1-l2`, "Menu Modo aberto"), modoMenu(t, `${id}-c1-menu`),
            caption(t, `${id}-c1-l3`, "Linhas definidas: 120 px, 1fr, hug"), panelTracks(t, `${id}-c1-p2`, true),
          ]),
          scenario(t, `${id}-c2`, s2, [panelGaps(t, `${id}-c2-p`)]),
          scenario(t, `${id}-c3`, s3, [
            caption(t, `${id}-c3-l1`, "Item 2 × 2 do bento"), panelChild(t, `${id}-c3-p1`, ["1", "2", "1", "2"], "2 × 2"),
            caption(t, `${id}-c3-l2`, "Linha automática (início vazio)"), panelChild(t, `${id}-c3-p2`, ["3", "1", null, "1"], "auto"),
            caption(t, `${id}-c3-l3`, "Span além da grade (grid-span-overflow)"),
            panelChild(t, `${id}-c3-p3`, ["2", "3", "1", "1", "Span além da grade: vai até a coluna 4 e a grade tem 3."], "span além"),
          ]),
        ],
      },
      rulesCard(t, `${id}-decisoes`, "Decisões propostas", DECISOES),
    ],
  };
  await create(pageId, [board], t);
}

// ---------- canvas ----------
const CV = { w: 652, h: 500 };
const BENTO = { x: 64, y: 72, w: 560, pad: 24, cols: ["1fr", "1fr", 160], rows: [120, 120, "hug"], hugH: 64 };
const ITEMS = [
  { k: "A", label: "A · 2 × 2", c: 1, cs: 2, r: 1, rs: 2 },
  { k: "B", label: "B", c: 3, r: 1 },
  { k: "C", label: "C", c: 3, r: 2 },
  { k: "D", label: "D", c: 1, r: 3 },
  { k: "E", label: "E", c: 2, r: 3 },
  { k: "F", label: "F", c: 3, r: 3 },
];
function tracks(sizes, inner, gap, hugH) {
  const fixed = sizes.reduce((a, s) => a + (typeof s === "number" ? s : s === "hug" ? hugH : 0), 0);
  const fr = sizes.reduce((a, s) => a + (typeof s === "string" && s.endsWith("fr") ? parseFloat(s) : 0), 0);
  const unit = fr ? (inner - fixed - gap * (sizes.length - 1)) / fr : 0;
  let p = 0;
  return sizes.map((s) => {
    const size = typeof s === "number" ? s : s === "hug" ? hugH : parseFloat(s) * unit;
    const t = { a: p, b: p + size, label: String(s) };
    p += size + gap;
    return t;
  });
}
function geo(colGap, rowGap) {
  const inner = BENTO.w - 2 * BENTO.pad;
  const cols = tracks(BENTO.cols, inner, colGap, 0);
  const rows = tracks(BENTO.rows, 0, rowGap, BENTO.hugH);
  const h = rows[rows.length - 1].b + 2 * BENTO.pad;
  const off = (t, o) => t.map((x) => ({ ...x, a: x.a + o, b: x.b + o }));
  return { cols: off(cols, BENTO.x + BENTO.pad), rows: off(rows, BENTO.y + BENTO.pad), h };
}
const covers = (it, axis, k) => {
  const s = axis === "c" ? it.c : it.r;
  const n = axis === "c" ? it.cs ?? 1 : it.rs ?? 1;
  return s <= k && k + 1 <= s + n - 1;
};
// Trechos livres de cada faixa de gap (um item com span cobre parte dela).
function bands(g) {
  const out = [];
  for (let k = 1; k < g.cols.length; k++) {
    const free = g.rows.map((_, ri) => !ITEMS.some((it) => covers(it, "c", k) && it.r <= ri + 1 && ri + 1 <= it.r + (it.rs ?? 1) - 1));
    runs(free).forEach(([a, b]) => out.push({ axis: "col", k, x: g.cols[k - 1].b, w: g.cols[k].a - g.cols[k - 1].b, y: g.rows[a].a, h: g.rows[b].b - g.rows[a].a }));
  }
  for (let k = 1; k < g.rows.length; k++) {
    const free = g.cols.map((_, ci) => !ITEMS.some((it) => covers(it, "r", k) && it.c <= ci + 1 && ci + 1 <= it.c + (it.cs ?? 1) - 1));
    runs(free).forEach(([a, b]) => out.push({ axis: "row", k, y: g.rows[k - 1].b, h: g.rows[k].a - g.rows[k - 1].b, x: g.cols[a].a, w: g.cols[b].b - g.cols[a].a }));
  }
  return out;
}
function runs(free) {
  const r = [];
  let s = -1;
  free.forEach((f, i) => { if (f && s < 0) s = i; if ((!f || i === free.length - 1) && s >= 0) { r.push([s, f ? i : i - 1]); s = -1; } });
  return r;
}
function longest(list) {
  const by = new Map();
  for (const b of list) {
    const key = `${b.axis}${b.k}`;
    const len = b.axis === "col" ? b.h : b.w;
    if (!by.has(key) || len > by.get(key).len) by.set(key, { ...b, len });
  }
  return [...by.values()];
}

function bentoNode(t, id, colGap, rowGap, selectedKey) {
  const c = P[t];
  const g = geo(colGap, rowGap);
  return {
    type: "frame", id, name: "Bento (grade 1fr 1fr 160)", x: BENTO.x, y: BENTO.y, width: BENTO.w, height: g.h, fill: c.surf, radius: 12, clip: true,
    // Sem stroke: a borda ocupa espaço como no CSS (border-box) e deslocaria as trilhas em 1 px das linhas do overlay.
    layout: { mode: "grid", columns: BENTO.cols, rows: BENTO.rows, columnGap: colGap, rowGap, padding: BENTO.pad, align: "stretch" },
    children: ITEMS.map((it) => ({
      type: "frame", id: `${id}-${it.k}`, name: `Item ${it.label}`, width: "fill", height: it.r === 3 ? BENTO.hugH : "fill",
      fill: it.k === selectedKey ? c.itemSel : c.item, radius: 8, clip: true,
      gridColumn: { start: it.c, ...(it.cs ? { span: it.cs } : {}) }, gridRow: { start: it.r, ...(it.rs ? { span: it.rs } : {}) },
      layout: { mode: "row", align: "center", justify: "center" },
      children: [text(`${id}-${it.k}-t`, `Item ${it.label} · rótulo`, it.label, 13, 600, it.k === selectedKey ? c.text : c.muted, { lineHeight: 1.4 })],
    })),
  };
}
const ABS = { layoutPositioning: "absolute" };
function canvasFrame(t, id, name) {
  const c = P[t];
  const { w, h } = CV;
  return {
    type: "frame", id, name, width: w, height: h, fill: c.canvas, stroke: { color: c.line, width: 1 }, radius: 10, clip: true, ...DECO,
    children: [{
      type: "path", id: `${id}-grade`, name: "Canvas · grade", viewBox: [0, 0, w, h], width: w, height: h, x: 0, y: 0, stroke: { color: c.grid, width: 1 }, ...DECO,
      d: Array.from({ length: Math.floor(w / 20) }, (_, i) => `M${(i + 1) * 20} 0V${h}`).join("") + Array.from({ length: Math.floor(h / 20) }, (_, i) => `M0 ${(i + 1) * 20}H${w}`).join(""),
    }],
  };
}
function trackLines(t, id, g, faint) {
  const c = P[t];
  const top = g.rows[0].a, bottom = g.rows[g.rows.length - 1].b, left = g.cols[0].a, right = g.cols[g.cols.length - 1].b;
  const o = { color: c.accent, width: 1, style: "dashed" };
  return [
    ...g.cols.map((k, i) => ({ type: "rect", id: `${id}-tc${i + 1}`, name: `Trilha · coluna ${i + 1}`, x: k.a, y: top, width: k.b - k.a, height: bottom - top, outline: o, opacity: faint ? 0.35 : 0.8 })),
    ...g.rows.map((k, i) => ({ type: "rect", id: `${id}-tr${i + 1}`, name: `Trilha · linha ${i + 1}`, x: left, y: k.a, width: right - left, height: k.b - k.a, outline: o, opacity: faint ? 0.35 : 0.8 })),
  ];
}

async function drawGridCanvas(t, cvId, mode) {
  // mode: "repouso" | "arrastando" | "filho"
  const c = P[t];
  const colGap = mode === "arrastando" ? 24 : 16;
  const g = geo(colGap, 16);
  const bentoId = `${cvId}-bento`;
  const nodes = [bentoNode(t, bentoId, colGap, 16, mode === "filho" ? "A" : null)];
  if (mode !== "filho") {
    const free = bands(g);
    nodes.push(...free.map((b, i) => ({
      type: "rect", id: `${cvId}-faixa${i + 1}`, name: `Faixa de gap · ${b.axis === "col" ? "coluna" : "linha"} ${b.k}`, x: b.x, y: b.y, width: b.w, height: b.h,
      fill: c.accent, opacity: mode === "arrastando" && b.axis === "col" && b.k === 2 ? 0.35 : 0.16,
    })));
    nodes.push(...trackLines(t, cvId, g, false));
    nodes.push({ type: "rect", id: `${cvId}-sel`, name: "Seleção do frame", x: BENTO.x, y: BENTO.y, width: BENTO.w, height: g.h, stroke: { color: c.accent, width: 1.5 } });
  } else {
    nodes.push(...trackLines(t, cvId, g, true));
    const a = ITEMS[0];
    const x0 = g.cols[a.c - 1].a, x1 = g.cols[a.c + a.cs - 2].b, y0 = g.rows[a.r - 1].a, y1 = g.rows[a.r + a.rs - 2].b;
    for (let ci = a.c; ci < a.c + a.cs; ci++) for (let ri = a.r; ri < a.r + a.rs; ri++) {
      const k = g.cols[ci - 1], r = g.rows[ri - 1];
      nodes.push({ type: "rect", id: `${cvId}-cel-${ci}-${ri}`, name: `Célula coberta · col ${ci} · lin ${ri}`, x: k.a, y: r.a, width: k.b - k.a, height: r.b - r.a,
        fill: c.accent, opacity: 0.12, outline: { color: c.accent, width: 1, style: "dashed" } });
    }
    nodes.push({ type: "rect", id: `${cvId}-area`, name: "Área do filho", x: x0, y: y0, width: x1 - x0, height: y1 - y0, stroke: { color: c.accent, width: 1.5 } });
  }
  await call("create_nodes", { parentId: cvId, place: "none", nodes: nodes.map((n) => ({ ...n })) });

  // Instâncias: rótulos de trilha, alças, selo.
  const made = [];
  const inst = async (comp, id, name, propValues, x, y) => {
    await call("create_instance", { componentId: `lib-${t}-${comp}`, parentId: cvId, id, name, propValues, x, y });
    made.push(id);
  };
  if (mode !== "filho") {
    for (const [i, k] of g.cols.entries())
      await inst("rotulo-trilha", `${cvId}-rc${i + 1}`, `Rótulo · coluna ${i + 1}`, { texto: k.label, estado: mode === "arrastando" && i >= 1 ? "ativo" : "normal" }, 0, 0);
    for (const [i, k] of g.rows.entries())
      await inst("rotulo-trilha", `${cvId}-rr${i + 1}`, `Rótulo · linha ${i + 1}`, { texto: k.label, estado: "normal" }, 0, 0);
    // Alças de gap (no meio do maior trecho livre de cada faixa) e de padding (como hoje).
    for (const b of longest(bands(g))) {
      const drag = mode === "arrastando" && b.axis === "col" && b.k === 2;
      const v = b.axis === "col";
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      await inst("alca-espaco", `${cvId}-alca-${b.axis}${b.k}`, `Alça · gap ${v ? "coluna" : "linha"} ${b.k}`,
        { orientacao: v ? "vertical" : "horizontal", estado: drag ? "arrastando" : "normal" }, Math.round(cx - (v ? 4 : 11)), Math.round(cy - (v ? 11 : 4)));
    }
    const p = BENTO.pad / 2;
    const pads = [
      ["topo", "horizontal", BENTO.x + BENTO.w / 2, BENTO.y + p], ["base", "horizontal", BENTO.x + BENTO.w / 2, BENTO.y + g.h - p],
      ["esquerda", "vertical", BENTO.x + p, BENTO.y + g.h / 2], ["direita", "vertical", BENTO.x + BENTO.w - p, BENTO.y + g.h / 2],
    ];
    for (const [side, o, cx, cy] of pads)
      await inst("alca-espaco", `${cvId}-pad-${side}`, `Alça · padding ${side}`, { orientacao: o, estado: "normal" },
        Math.round(cx - (o === "vertical" ? 4 : 11)), Math.round(cy - (o === "vertical" ? 11 : 4)));
    if (mode === "arrastando") {
      const b = longest(bands(g)).find((x) => x.axis === "col" && x.k === 2);
      await inst("medida", `${cvId}-selo`, "Selo · gap coluna durante o arraste", { medida: `gap coluna ${colGap}` }, Math.round(b.x + b.w / 2 + 12), Math.round(b.y + b.h / 2 - 11));
    }
  } else {
    await inst("medida", `${cvId}-selo`, "Selo · célula do filho", { medida: "col 1 / span 2 · lin 1 / span 2" }, BENTO.x, BENTO.y - 30);
  }
  // Posiciona os rótulos (centrados na trilha) com o tamanho medido.
  if (mode !== "filho") {
    const ids = made.filter((x) => x.includes("-rc") || x.includes("-rr"));
    const { boxes } = await read("get_bounds", { ids: [cvId, ...ids] });
    const cv = boxes[cvId];
    const ups = ids.map((lid) => {
      const b = boxes[lid];
      const i = Number(lid.match(/-(rc|rr)(\d+)$/)[2]) - 1;
      if (lid.includes("-rc")) { const k = g.cols[i]; return { id: lid, props: { x: Math.round((k.a + k.b) / 2 - b.width / 2), y: BENTO.y - b.height - 8 } }; }
      const k = g.rows[i]; return { id: lid, props: { x: BENTO.x - b.width - 8, y: Math.round((k.a + k.b) / 2 - b.height / 2) } };
    });
    void cv;
    await call("update_nodes", { updates: ups });
  }
}

const CANVAS_CARDS = [
  { key: "4a", titulo: "(4) Frame em grade selecionado", apoio: "Linhas tracejadas nas bordas de cada trilha, rótulos com o valor declarado (1fr, 160, hug) e uma alça por faixa de gap. Padding como hoje.", mode: "repouso" },
  { key: "4b", titulo: "(4) Arrastando o gap entre colunas", apoio: "Arrastar a alça muda columnGap (com o elo ligado, gap). A faixa e os rótulos das trilhas afetadas acendem; o selo mostra o valor.", mode: "arrastando" },
  { key: "5", titulo: "(5) Filho selecionado na grade", apoio: "Contorno da área que o filho ocupa, células cobertas tracejadas, trilhas apagadas e o selo com coluna, linha e span.", mode: "filho" },
];
const RULES_CANVAS = [
  "As trilhas aparecem só com o frame em grade selecionado e a ferramenta de seleção armada (a mesma regra das alças de hoje). Linha tracejada de 1 px na borda de cada trilha; o rótulo mostra o valor declarado, não o tamanho medido.",
  "Uma alça por faixa entre colunas e entre linhas, no meio do maior trecho livre da faixa: um item com span cobre parte dela (o A cobre a faixa 1–2 nas linhas 1 e 2, então a alça fica na linha 3).",
  "Arrastar muda columnGap ou rowGap; com o elo ligado muda gap (os dois eixos). Setas: 1 px, Shift: 10 px; Alt muda os dois eixos de uma vez, como Alt já iguala o padding. O selo segue o ponteiro só durante o arraste.",
  "Padding segue como hoje: quatro alças, Alt iguala os lados.",
  "Filho selecionado: contorno da área, células cobertas tracejadas e selo “col 1 / span 2 · lin 1 / span 2”; com início automático o selo diz “auto”. Arrastar o filho para outra célula fica para depois.",
  "Clicar num rótulo de trilha seleciona o frame e foca a linha da trilha no inspector.",
];

async function drawCanvasBoard(t, pageId, x, y) {
  const c = P[t];
  const id = `grd-${t}-canvas`;
  const cvs = CANVAS_CARDS.map((s) => ({ s, cv: `${id}-c${s.key}-cv` }));
  const card = ({ s, cv }) => ({
    type: "frame", id: `${id}-c${s.key}`, name: `Cenário ${s.titulo}`, width: CV.w, height: "hug", clip: false, layout: { mode: "column", gap: 8 },
    children: [
      text(`${id}-c${s.key}-t`, `Cenário ${s.key} · título`, s.titulo, 15, 700, c.text, { lineHeight: 1.4 }),
      text(`${id}-c${s.key}-a`, `Cenário ${s.key} · apoio`, s.apoio, 13, 400, c.muted, { width: "fill", height: 38 }),
      canvasFrame(t, cv, `Cenário ${s.key} · canvas`),
    ],
  });
  const board = {
    type: "frame", id, name: `Grid · alças no canvas · ${c.name}`, x, y, width: 1440, height: "hug", fill: c.bg, clip: true,
    layout: { mode: "column", gap: 28, padding: [48, 40, 56, 40] },
    children: [
      boardHead(t, id, "Grade no canvas: trilhas, alças de gap e célula do filho",
        "Bento de 3 colunas (1fr 1fr 160) e linhas 120, 120, hug, com o item A em 2 × 2. O bento é um frame em grade de verdade (layout.mode = grid). Alça de espaçamento e Rótulo de trilha são novos na Biblioteca."),
      { ...row(`${id}-l1`, "Cenários · linha 1", 56, [card(cvs[0]), card(cvs[1])]), layout: { mode: "row", gap: 56, align: "start" } },
      {
        ...row(`${id}-l2`, "Cenários · linha 2", 56, [card(cvs[2]), rulesCard(t, `${id}-regras`, "Regras das alças", RULES_CANVAS)]),
        layout: { mode: "row", gap: 56, align: "start" },
      },
    ],
  };
  await create(pageId, [board], t);
  for (const { s, cv } of cvs) await drawGridCanvas(t, cv, s.mode);
}

// ---------- limpeza, página, PNGs ----------
async function findPage(name) {
  const { nodes } = await read("find_nodes", { type: "page", name, exact: true });
  return nodes[0]?.id;
}
async function cleanup(pageId) {
  const ids = [];
  if (pageId) {
    const page = (await read("get_nodes", { ids: [pageId] })).nodes[0];
    ids.push(...(page.children ?? []).filter((k) => k.startsWith("grd-")));
  }
  for (const t of ["d", "l"]) ids.push(`grd-lib-${t}`);
  const existing = (await read("get_nodes", { ids }).catch(() => ({ nodes: [] }))).nodes.map((n) => n.id);
  const order = existing.filter((k) => !k.startsWith("grd-lib-")).concat(existing.filter((k) => k.startsWith("grd-lib-")));
  if (order.length) await call("delete_nodes", { ids: order });
}

const PNGS = [
  ["grd-d-insp", "grid-inspector-escuro"], ["grd-l-insp", "grid-inspector-claro"],
  ["grd-d-canvas", "grid-alcas-escuro"], ["grd-l-canvas", "grid-alcas-claro"],
  ["grd-lib-d", "grid-biblioteca-novos-escuro"], ["grd-lib-l", "grid-biblioteca-novos-claro"],
];
async function pngs() {
  const out = new URL("./", import.meta.url);
  mkdirSync(out, { recursive: true });
  for (const [nodeId, name] of PNGS) {
    const r = await read("render_screenshot", { rootId: nodeId, scale: 2 });
    const img = r._content.find((x) => x.type === "image");
    if (!img) throw new Error(`render_screenshot ${nodeId}: sem imagem (${JSON.stringify(r).slice(0, 300)})`);
    writeFileSync(new URL(`${name}.png`, out), Buffer.from(img.data, "base64"));
    console.log("png", name);
  }
}

async function main() {
  if (argv.includes("--png-only")) return pngs();
  const libPage = await findPage(LIB_PAGE_NAME);
  if (!libPage) throw new Error(`página "${LIB_PAGE_NAME}" não existe no workspace ${WS}`);
  const existingPage = await findPage(PAGE_NAME);
  await cleanup(existingPage);
  for (const t of ["d", "l"]) {
    await create(libPage, [libFrame(t)], t);
    for (const comp of LIB_COMPS) {
      await call("create_instance", {
        componentId: `lib-${t}-pilula`, parentId: `grd-lib-${t}-card-${comp.key}-topo`, id: `grd-lib-${t}-card-${comp.key}-tipo`,
        name: `Card · ${comp.name} · tipo`, propValues: { texto: "novo" },
        overrides: { [`lib-${t}-pilula--texto`]: { color: P[t].novo.fg }, [`lib-${t}-pilula`]: { fill: P[t].novo.bg } },
      });
    }
    // Amostras extras das variantes ao lado do componente.
    const am = `grd-lib-${t}-card-alca-espaco-amostra`;
    for (const [o, e] of [["horizontal", "normal"], ["vertical", "arrastando"], ["horizontal", "arrastando"]])
      await call("create_instance", { componentId: `lib-${t}-alca-espaco`, parentId: am, id: `${am}-${o}-${e}`, name: `Alça · ${o} · ${e}`, propValues: { orientacao: o, estado: e } });
    const ar = `grd-lib-${t}-card-rotulo-trilha-amostra`;
    for (const [tx, e] of [["160", "normal"], ["hug", "ativo"]])
      await call("create_instance", { componentId: `lib-${t}-rotulo-trilha`, parentId: ar, id: `${ar}-${tx}`, name: `Rótulo · ${tx} · ${e}`, propValues: { texto: tx, estado: e } });
  }
  const page = existingPage ?? (await call("create_page", { name: PAGE_NAME, ensure: true })).page;
  await drawInspector("d", page, 0, 0);
  await drawCanvasBoard("d", page, 1600, 0);
  const { boxes } = await read("get_bounds", { ids: ["grd-d-insp", "grd-d-canvas"] });
  const yL = Math.ceil(Math.max(...Object.values(boxes).map((b) => b.height)) + 160);
  await drawInspector("l", page, 0, yL);
  await drawCanvasBoard("l", page, 1600, yL);
  console.log(JSON.stringify({ page, yL }));
}

main().catch((e) => { console.error(e); process.exit(1); });
