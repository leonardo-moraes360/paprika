import { col, row, T } from "./board-mcp.mjs";
import { STATUS, THEMES } from "./board-kit.mjs";

const ACTION = { dark: "#CC3A27", light: "#C4321F" };
export const W = 1040;
export const NAV = ["Perfil", "Segurança", "Agentes", "Backups", "Time"];

export const wrapped = (name, text, { chars = 60, ...o } = {}) => {
  const perLine = Math.floor(chars * (12 / (o.fontSize ?? 12)));
  const lines = Math.max(1, Math.ceil(text.length / perLine));
  return T(name, text, { width: "fill", height: lines * Math.ceil((o.fontSize ?? 12) * 1.45), fontSize: 12, lineHeight: 1.45, ...o });
};

export const toast = (c, name, status, title, text, chars = 52) =>
  row(name, { w: "fill", gap: 10, pad: 12, radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 }, align: "start", shadow: { x: 0, y: 6, blur: 18, color: c.shadow } }, [
    { type: "rect", name: `${name} · barra`, width: 4, height: 40, radius: 2, fill: STATUS[status] },
    col(`${name} · textos`, { w: "fill", gap: 4 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
      wrapped(`${name} · descrição`, text, { color: c.muted, chars }),
    ]),
  ]);

export const button = (c, name, label, kind = "primary", w, h = 32) => {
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
  return row(name, { ...(w ? { w } : {}), h, pad: [0, 14, 0, 14], radius: 8, fill: style.fill, align: "center", ...(style.stroke ? { stroke: { color: style.stroke, width: 1 } } : {}) }, [
    T(`${name} · rótulo`, label, { fontSize: 13, fontWeight: 700, color: style.color, ...(w === "fill" ? { width: "fill", textAlign: "center" } : {}) }),
  ]);
};

export const field = (c, name, label, value, opts = {}) =>
  col(name, { w: opts.w ?? "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixa`, { w: "fill", h: 36, gap: 8, pad: [0, 12, 0, 12], radius: 8, fill: opts.readOnly ? c.panel : c.surface, stroke: { color: opts.focus ? c.select : c.line, width: opts.focus ? 1.5 : 1 } }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: opts.placeholder ? c.muted : c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono", fontSize: 12 } : {}) }),
      ...(opts.action ? [T(`${name} · ação`, opts.action, { fontSize: 12, fontWeight: 600, color: c.link })] : []),
    ]),
    ...(opts.hint ? [wrapped(`${name} · dica`, opts.hint, { fontSize: 11, color: c.muted, chars: opts.hintChars ?? 70 })] : []),
  ]);

export const pill = (c, name, text, tone = "neutral") => {
  const tones = {
    neutral: { fill: c.surface, color: c.muted },
    ok: { fill: c.okSoft, color: c.okInk },
    warn: { fill: c.warnSoft, color: c.warnInk },
    off: { fill: c.surface, color: c.muted },
  };
  const t = tones[tone];
  return row(name, { h: 22, pad: [0, 8, 0, 8], radius: 999, fill: t.fill, align: "center" }, [T(`${name} · texto`, text, { fontSize: 11, fontWeight: 700, color: t.color })]);
};

export const segmented = (c, name, label, items, on) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · grupo`, { w: "fill", h: 34, gap: 2, pad: 2, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, items.map((it, i) =>
      row(`${name} · ${it}`, { w: "fill", h: 28, radius: 6, align: "center", ...(i === on ? { fill: c.panel, stroke: { color: c.line, width: 1 } } : {}) }, [
        T(`${name} · ${it} · texto`, it, { width: "fill", textAlign: "center", fontSize: 12, fontWeight: i === on ? 700 : 500, color: i === on ? c.ink : c.muted }),
      ])),
    ),
  ]);

export const nav = (c, name, active, soon = ["Backups"]) =>
  col(name, { w: 220, h: "fill", gap: 4, pad: [20, 12, 20, 12], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · voltar`, "← Workspaces", { fontSize: 12, fontWeight: 600, color: c.link }),
    T(`${name} · título`, "Configurações", { fontSize: 18, fontWeight: 800, color: c.ink }),
    { type: "rect", name: `${name} · vão`, width: "fill", height: 8, fill: "rgba(0,0,0,0)" },
    ...NAV.map((label) =>
      row(`${name} · ${label}`, { w: "fill", h: 34, gap: 8, pad: [0, 10, 0, 10], radius: 8, ...(label === active ? { fill: c.selectSoft } : {}) }, [
        { type: "rect", name: `${name} · ${label} · marca`, width: 3, height: 16, radius: 2, fill: label === active ? c.accent : "rgba(0,0,0,0)" },
        T(`${name} · ${label} · texto`, label, { width: "fill", fontSize: 13, fontWeight: label === active ? 700 : 500, color: label === active ? c.ink : c.muted }),
        ...(soon.includes(label) ? [pill(c, `${name} · ${label} · breve`, "em breve")] : []),
      ]),
    ),
  ]);

export const block = (c, name, title, text, kids, opts = {}) =>
  col(name, { w: "fill", gap: 14, pad: 20, radius: 12, fill: c.panel, stroke: { color: opts.danger ? c.danger : c.line, width: 1 } }, [
    row(`${name} · cabeça`, { w: "fill", gap: 8 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 15, fontWeight: 700, color: c.ink }),
      ...(opts.right ?? []),
    ]),
    ...(text ? [wrapped(`${name} · texto`, text, { color: c.muted, chars: opts.chars ?? 110 })] : []),
    ...kids,
  ]);

export function page(c, name, active, title, intro, kids, h = 640, soon) {
  return row(name, { w: W, h, gap: 0, fill: c.bg, radius: 14, clip: true, stroke: { color: c.line, width: 1 }, align: "start" }, [
    nav(c, `${name} · menu`, active, soon),
    col(`${name} · conteúdo`, { w: "fill", gap: 16, pad: [28, 32, 28, 32] }, [
      T(`${name} · título`, title, { fontSize: 22, fontWeight: 800, color: c.ink }),
      wrapped(`${name} · intro`, intro, { fontSize: 13, color: c.muted, chars: 100 }),
      ...kids,
    ]),
  ]);
}

for (const key of ["dark", "light"]) {
  THEMES[key].accent = ACTION[key];
}
Object.assign(THEMES.dark, { link: "#4CC7D8", danger: "#F27D72", okSoft: "#1E3B33", okInk: "#7FD8B0", warnSoft: "#3D3220", warnInk: "#F2C46D", overlay: "#0B0E18" });
Object.assign(THEMES.light, { link: "#0B6F7C", danger: "#B3342A", okSoft: "#DFF3E8", okInk: "#1F6B47", warnSoft: "#FBEBC8", warnInk: "#7A4E0A", overlay: "#E9DFCC" });
