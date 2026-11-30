import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / "server/internal/export/fonts"
FACES = [(400, "Inter-Regular.ttf"), (600, "Inter-SemiBold.ttf"), (700, "Inter-Bold.ttf")]
KERN_CHARS = list(range(0x20, 0x7F)) + list(range(0xA0, 0x180))


def b36(n: int) -> str:
    if n < 0:
        return "-" + b36(-n)
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        n, r = divmod(n, 36)
        out = digits[r] + out
        if n == 0:
            return out


def advances(tt: TTFont) -> str:
    cmap = tt.getBestCmap()
    hmtx = tt["hmtx"]
    cps = sorted(cmap)
    segments = []
    run = []
    start = prev = None
    for cp in cps:
        if prev is not None and cp != prev + 1:
            segments.append(b36(start) + "=" + ".".join(run))
            run = []
            start = None
        if start is None:
            start = cp
        run.append(b36(hmtx[cmap[cp]][0]))
        prev = cp
    segments.append(b36(start) + "=" + ".".join(run))
    return ";".join(segments)


def kerning(path: Path, tt: TTFont) -> dict:
    font = hb.Font(hb.Face(hb.Blob.from_file_path(str(path))))
    cmap = tt.getBestCmap()
    hmtx = tt["hmtx"]
    chars = [cp for cp in KERN_CHARS if cp in cmap]
    adv = {cp: hmtx[cmap[cp]][0] for cp in chars}
    matrix = {}
    for a in chars:
        row = []
        for b in chars:
            buf = hb.Buffer()
            buf.add_str(chr(a) + chr(b))
            buf.guess_segment_properties()
            hb.shape(font, buf, {})
            pos = buf.glyph_positions
            row.append(sum(p.x_advance for p in pos) - adv[a] - adv[b] if len(pos) == 2 else 0)
        matrix[a] = row
    left_rows, left = {}, []
    for a in chars:
        left.append(left_rows.setdefault(tuple(matrix[a]), len(left_rows)))
    right_cols, right = {}, []
    for j, _ in enumerate(chars):
        right.append(right_cols.setdefault(tuple(matrix[a][j] for a in chars), len(right_cols)))
    values = []
    for row, lc in left_rows.items():
        for col, rc in right_cols.items():
            v = row[next(j for j in range(len(chars)) if right[j] == rc)]
            if v:
                values.append(f"{b36(lc)}.{b36(rc)}.{b36(v)}")
    return {
        "chars": ".".join(b36(c) for c in chars),
        "left": ".".join(b36(c) for c in left),
        "right": ".".join(b36(c) for c in right),
        "values": ";".join(values),
    }


def main() -> None:
    faces = {}
    upm = None
    for weight, name in FACES:
        path = FONTS / name
        tt = TTFont(str(path))
        upm = tt["head"].unitsPerEm
        ascent, descent = tt["hhea"].ascent, -tt["hhea"].descent
        faces[weight] = {"advances": advances(tt), **kerning(path, tt)}
    data = {"upm": upm, "ascent": ascent, "descent": descent, "faces": faces}
    ts = ROOT / "packages/core/src/fontMetrics.ts"
    ts.write_text(
        "export const FONT_METRICS: { upm: number; ascent: number; descent: number; faces: Record<number, { advances: string; chars: string; left: string; right: string; values: string }> } = "
        + json.dumps(data, separators=(",", ":"))
        + ";\n"
    )
    go = ROOT / "server/internal/core/fontmetrics_data.go"
    lines = ["package core", "", "const (", f"\tfontUPM     = {upm}", f"\tfontAscent  = {ascent}", f"\tfontDescent = {descent}", ")", "", "var fontFaces = map[int]fontFaceData{"]
    for weight, f in faces.items():
        lines.append(f"\t{weight}: {{")
        for key in ("advances", "chars", "left", "right", "values"):
            lines.append(f"\t\t{(key + ':').ljust(10)}{json.dumps(f[key])},")
        lines.append("\t},")
    lines.append("}")
    go.write_text("\n".join(lines) + "\n")
    print(f"wrote {ts.relative_to(ROOT)} and {go.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
