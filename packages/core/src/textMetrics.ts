import { FONT_METRICS } from "./fontMetrics.js";

export const FONT_AVG = 0.552;
export const MONO_ADVANCE = 0.6;

interface Face {
  advances: Map<number, number>;
  left: Map<number, number>;
  right: Map<number, number>;
  kern: Map<number, number>;
  classes: number;
}

export type TextFace =
  | { kind: "inter"; face: Face }
  | { kind: "mono" }
  | { kind: "estimate"; weight: number };

const decoded = new Map<number, Face>();

function decodeFace(weight: number): Face {
  const hit = decoded.get(weight);
  if (hit) return hit;
  const raw = FONT_METRICS.faces[weight]!;
  const advances = new Map<number, number>();
  for (const segment of raw.advances.split(";")) {
    const [start, values] = segment.split("=") as [string, string];
    let cp = Number.parseInt(start, 36);
    for (const v of values.split("."))
      advances.set(cp++, Number.parseInt(v, 36));
  }
  const chars = raw.chars.split(".").map((c) => Number.parseInt(c, 36));
  const leftOf = raw.left.split(".").map((c) => Number.parseInt(c, 36));
  const rightOf = raw.right.split(".").map((c) => Number.parseInt(c, 36));
  const left = new Map<number, number>();
  const right = new Map<number, number>();
  chars.forEach((cp, i) => {
    left.set(cp, leftOf[i]!);
    right.set(cp, rightOf[i]!);
  });
  const classes = Math.max(...rightOf) + 1;
  const kern = new Map<number, number>();
  if (raw.values) {
    for (const entry of raw.values.split(";")) {
      const [l, r, v] = entry.split(".").map((c) => Number.parseInt(c, 36)) as [
        number,
        number,
        number,
      ];
      kern.set(l * classes + r, v);
    }
  }
  const face = { advances, left, right, kern, classes };
  decoded.set(weight, face);
  return face;
}

export function matchInterWeight(weight: number): number {
  if (weight >= 650) return 700;
  if (weight >= 500) return 600;
  return 400;
}

function primaryFamily(family: string | undefined): string {
  if (!family) return "";
  const first = family.split(",")[0] ?? "";
  return first
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase();
}

export function textFace(family: string | undefined, weight: number): TextFace {
  const name = primaryFamily(family);
  if (
    name === "" ||
    name === "inter" ||
    name === "sans-serif" ||
    name === "system-ui"
  )
    return { kind: "inter", face: decodeFace(matchInterWeight(weight)) };
  if (
    name === "monospace" ||
    name.includes("mono") ||
    name === "menlo" ||
    name === "consolas" ||
    name === "courier" ||
    name === "courier new"
  )
    return { kind: "mono" };
  return { kind: "estimate", weight };
}

export function charAdvance(
  face: TextFace,
  cp: number,
  prev: number | undefined,
  fontSize: number,
): number {
  if (face.kind === "mono") return MONO_ADVANCE * fontSize;
  if (face.kind === "estimate")
    return FONT_AVG * fontSize * (1 + (face.weight - 400) / 4000);
  const f = face.face;
  const adv = f.advances.get(cp);
  if (adv === undefined) return FONT_AVG * fontSize;
  let units = adv;
  if (prev !== undefined) {
    const l = f.left.get(prev);
    const r = f.right.get(cp);
    if (l !== undefined && r !== undefined)
      units += f.kern.get(l * f.classes + r) ?? 0;
  }
  return (units * fontSize) / FONT_METRICS.upm;
}

export interface TextStyleAt {
  face: TextFace;
  fontSize: number;
}

export interface MeasuredLine {
  width: number;
  maxSize: number;
  glyphs?: number[];
}

export interface MeasuredLines {
  width: number;
  lines: MeasuredLine[];
}

export const INTER_ASCENT = FONT_METRICS.ascent / FONT_METRICS.upm;
export const INTER_DESCENT = FONT_METRICS.descent / FONT_METRICS.upm;

const SPACE = 0x20;
const EPS = 0.01;

export function breakLines(
  text: string,
  styleAt: (unitIndex: number) => TextStyleAt,
  letterSpacing: number,
  maxWidth: number | undefined,
  baseSize: number,
  withGlyphs = false,
): MeasuredLines {
  const lines: MeasuredLine[] = [];
  let width = 0;
  let unit = 0;
  const wrap = maxWidth !== undefined && maxWidth > 0;
  for (const para of text.split("\n")) {
    const cps: number[] = [];
    const styles: TextStyleAt[] = [];
    for (let i = 0; i < para.length; ) {
      const cp = para.codePointAt(i)!;
      const n = cp > 0xffff ? 2 : 1;
      cps.push(cp);
      styles.push(styleAt(unit + i));
      i += n;
    }
    unit += para.length + 1;
    const own = (i: number, start: number) => {
      const st = styles[i]!;
      const prev =
        i > start &&
        styles[i - 1]!.face === st.face &&
        styles[i - 1]!.fontSize === st.fontSize
          ? cps[i - 1]
          : undefined;
      return charAdvance(st.face, cps[i]!, prev, st.fontSize) + letterSpacing;
    };
    const emit = (start: number, end: number) => {
      let last = end;
      while (last > start && cps[last - 1] === SPACE) last--;
      let w = 0;
      let maxSize = baseSize;
      for (let i = start; i < end; i++)
        maxSize = Math.max(maxSize, styles[i]!.fontSize);
      const glyphs: number[] | undefined = withGlyphs ? [] : undefined;
      for (let i = start; i < last; i++) {
        if (glyphs && cps[i] !== SPACE) glyphs.push(cps[i]!, w);
        w += own(i, start);
      }
      lines.push(
        glyphs ? { width: w, maxSize, glyphs } : { width: w, maxSize },
      );
      width = Math.max(width, w);
    };
    if (cps.length === 0) {
      lines.push(
        withGlyphs
          ? { width: 0, maxSize: baseSize, glyphs: [] }
          : { width: 0, maxSize: baseSize },
      );
      continue;
    }
    let start = 0;
    let lineW = 0;
    let lastBreak = -1;
    for (let i = 0; i < cps.length; i++) {
      const isSpace = cps[i] === SPACE;
      let w = own(i, start);
      if (wrap && !isSpace && i > start && lineW + w > maxWidth! + EPS) {
        if (lastBreak > start) {
          emit(start, lastBreak);
          start = lastBreak;
          lineW = 0;
          for (let j = start; j < i; j++) lineW += own(j, start);
          w = own(i, start);
        }
        if (i > start && lineW + w > maxWidth! + EPS) {
          emit(start, i);
          start = i;
          lineW = 0;
          w = own(i, start);
        }
        lastBreak = -1;
      }
      lineW += w;
      if (isSpace) lastBreak = i + 1;
    }
    emit(start, cps.length);
  }
  return { width, lines };
}
