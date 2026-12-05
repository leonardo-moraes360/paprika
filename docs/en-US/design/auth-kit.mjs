import { col, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, STATUS, THEMES } from "./board-kit.mjs";
import { button as baseButton, toast as baseToast, page, wrapped } from "./settings-kit.mjs";

export const h2 = (c, name, text) => T(name, text, { fontSize: 16, fontWeight: 700, color: c.ink });

export const button = (c, name, label, kind = "primary", w = "fill") => baseButton(c, name, label, kind, w, 36);

export const field = (c, name, label, value, opts = {}) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixa`, { w: "fill", h: 38, gap: 8, pad: [0, 12, 0, 12], radius: 8, fill: c.surface, stroke: { color: opts.error ? STATUS.perigo : opts.focus ? c.select : c.line, width: opts.focus || opts.error ? 1.5 : 1 } }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: opts.placeholder ? c.muted : c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono" } : {}) }),
      ...(opts.eye ? [T(`${name} · mostrar`, "Mostrar", { fontSize: 12, fontWeight: 600, color: c.link })] : []),
    ]),
    ...(opts.hint ? [T(`${name} · dica`, opts.hint, { width: "fill", fontSize: 11, lineHeight: 1.4, color: opts.error ? c.danger : c.muted })] : []),
  ]);

export const toast = (c, name, status, title, text, chars = 40) => baseToast(c, name, status, title, text, chars);

export const mark = (c, name) =>
  row(name, { gap: 8 }, [
    row(`${name} · ícone`, { w: 26, h: 26, radius: 7, fill: c.accent, align: "center" }, [
      T(`${name} · letra`, "p", { width: "fill", textAlign: "center", fontSize: 16, fontWeight: 800, color: "#FFFFFF" }),
    ]),
    T(`${name} · nome`, "paprika", { fontSize: 17, fontWeight: 800, color: c.ink }),
  ]);

export function steps(c, name, list, current) {
  return row(name, { w: "fill", gap: 8 }, list.map((label, i) => {
    const done = i < current;
    const here = i === current;
    return row(`${name} · ${label}`, { gap: 6 }, [
      row(`${name} · ${label} · bolinha`, { w: 20, h: 20, radius: 999, align: "center", fill: done || here ? c.accent : c.surface, ...(done || here ? {} : { stroke: { color: c.line, width: 1 } }) }, [
        T(`${name} · ${label} · número`, done ? "✓" : String(i + 1), { width: "fill", textAlign: "center", fontSize: 11, fontWeight: 700, color: done || here ? "#FFFFFF" : c.muted }),
      ]),
      T(`${name} · ${label} · rótulo`, label, { fontSize: 12, fontWeight: here ? 700 : 500, color: here ? c.ink : c.muted }),
    ]);
  }));
}

export function screen(c, name, kids, w = 400) {
  return col(name, { w: w + 80, gap: 0, pad: 40, fill: c.canvas, radius: 14, align: "center" }, [
    col(`${name} · cartão`, { w, gap: 18, pad: 28, fill: c.panel, radius: 14, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, kids),
  ]);
}

export const claimLine = (c, name, text) =>
  row(name, { w: "fill", gap: 8, pad: [8, 10, 8, 10], radius: 8, fill: c.selectSoft }, [
    { type: "ellipse", name: `${name} · ponto`, width: 7, height: 7, fill: c.select },
    T(`${name} · texto`, text, { width: "fill", fontSize: 11, lineHeight: 1.4, color: c.ink }),
  ]);

export function progress(c, name, items) {
  const mark = { done: ["✓", STATUS.sucesso], now: ["…", c.select], next: ["", c.line], fail: ["!", STATUS.perigo] };
  return col(name, { w: "fill", gap: 10 }, items.map(([state, label, sub], i) =>
    row(`${name} · ${i + 1}`, { w: "fill", gap: 10, align: "start" }, [
      row(`${name} · ${i + 1} · bolinha`, { w: 20, h: 20, radius: 999, align: "center", ...(state === "next" ? { fill: c.surface, stroke: { color: c.line, width: 1 } } : { fill: mark[state][1] }) }, [
        T(`${name} · ${i + 1} · sinal`, mark[state][0], { width: "fill", textAlign: "center", fontSize: 11, fontWeight: 800, color: "#FFFFFF" }),
      ]),
      col(`${name} · ${i + 1} · textos`, { w: "fill", gap: 2 }, [
        T(`${name} · ${i + 1} · rótulo`, label, { width: "fill", fontSize: 13, fontWeight: state === "now" ? 700 : 500, color: state === "next" ? c.muted : c.ink }),
        ...(sub ? [T(`${name} · ${i + 1} · sub`, sub, { width: "fill", fontSize: 11, lineHeight: 1.4, color: state === "fail" ? c.danger : c.muted })] : []),
      ]),
    ])));
}


export const authBoard = (c, name, title, text, kids) =>
  col(`${name} · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", title, { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", text, { width: 1560, fontSize: 13, color: c.muted, chars: 230 }),
    ]),
    ...kids,
  ]);

export const rules = (c, subtitle, list, w = 380) =>
  card(c, "Regras", "Regras", subtitle, list.map((text, i) => note(c, `Regra ${i + 1}`, `${i + 1}. ${text}`)), w);

export async function publishBoards(call, close, { page, label, ticket, board, png, lint = 1500 }) {
  const { pageId, roots } = await redrawBoardPage(
    call,
    page,
    ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `${label} ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
  );
  console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })).slice(0, lint));
  if (png === "sim") await saveBoardShots(call, ticket, roots, (r) => `${ticket}-${r.suffix}.png`);
  console.log(JSON.stringify({ pageId, roots }));
  await close();
}

export const intro = (c, name, title, text, list, current) => [
  mark(c, `${name} · marca`),
  ...(list ? [steps(c, `${name} · passos`, list, current)] : []),
  col(`${name} · textos`, { w: "fill", gap: 6 }, [
    T(`${name} · título`, title, { fontSize: 20, fontWeight: 700, color: c.ink }),
    note(c, `${name} · texto`, text),
  ]),
];

export const securityPage = (c, name, kids, w) =>
  page(c, name, "Segurança", "Segurança", "Senha, códigos de recuperação, verificação em duas etapas e sessões abertas.", kids, w, []);
