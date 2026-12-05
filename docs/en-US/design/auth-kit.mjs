import { col, row, T } from "./board-mcp.mjs";
import { STATUS, THEMES } from "./board-kit.mjs";

const ACTION = { dark: "#CC3A27", light: "#C4321F" };

export const h2 = (c, name, text) => T(name, text, { fontSize: 16, fontWeight: 700, color: c.ink });

export const button = (c, name, label, kind = "primary", w = "fill") => {
  const style =
    kind === "primary"
      ? { fill: c.accent, color: "#FFFFFF" }
      : kind === "danger"
        ? { fill: c.panel, color: c.danger, stroke: c.danger }
        : kind === "off"
          ? { fill: c.surface, color: c.muted, stroke: c.line }
          : kind === "link"
            ? { fill: "rgba(0,0,0,0)", color: c.link }
            : { fill: c.surface, color: c.ink, stroke: c.line };
  return row(name, { w, h: 36, pad: [0, 14, 0, 14], radius: 8, fill: style.fill, align: "center", ...(style.stroke ? { stroke: { color: style.stroke, width: 1 } } : {}) }, [
    T(`${name} · rótulo`, label, { fontSize: 13, fontWeight: 700, color: style.color, ...(w === "fill" ? { width: "fill", textAlign: "center" } : {}) }),
  ]);
};

export const field = (c, name, label, value, opts = {}) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixa`, { w: "fill", h: 38, gap: 8, pad: [0, 12, 0, 12], radius: 8, fill: c.surface, stroke: { color: opts.error ? STATUS.perigo : opts.focus ? c.select : c.line, width: opts.focus || opts.error ? 1.5 : 1 } }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: opts.placeholder ? c.muted : c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono" } : {}) }),
      ...(opts.eye ? [T(`${name} · mostrar`, "Mostrar", { fontSize: 12, fontWeight: 600, color: c.link })] : []),
    ]),
    ...(opts.hint ? [T(`${name} · dica`, opts.hint, { width: "fill", fontSize: 11, lineHeight: 1.4, color: opts.error ? c.danger : c.muted })] : []),
  ]);

export const toast = (c, name, status, title, text, chars = 40) =>
  row(name, { w: "fill", gap: 10, pad: 12, radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 }, align: "start", shadow: { x: 0, y: 6, blur: 18, color: c.shadow } }, [
    { type: "rect", name: `${name} · barra`, width: 4, height: 40, radius: 2, fill: STATUS[status] },
    col(`${name} · textos`, { w: "fill", gap: 4 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
      T(`${name} · descrição`, text, { width: "fill", height: Math.ceil(text.length / chars) * 17, fontSize: 12, lineHeight: 1.4, color: c.muted }),
    ]),
  ]);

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

for (const key of ["dark", "light"]) THEMES[key].accent = ACTION[key];
Object.assign(THEMES.dark, { link: "#4CC7D8", danger: "#F27D72" });
Object.assign(THEMES.light, { link: "#0B6F7C", danger: "#B3342A" });
