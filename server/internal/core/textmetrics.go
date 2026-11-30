package core

import (
	"strconv"
	"strings"
	"sync"
	"unicode/utf16"
)

const MonoAdvance = 0.6

const (
	InterAscent  = float64(fontAscent) / fontUPM
	InterDescent = float64(fontDescent) / fontUPM
)

type fontFaceData struct {
	advances, chars, left, right, values string
}

type fontFace struct {
	advances    map[rune]int
	left, right map[rune]int
	kern        map[int]int
	classes     int
}

type TextFace struct {
	kind   string
	face   *fontFace
	weight float64
}

var (
	faceMu    sync.Mutex
	faceCache = map[int]*fontFace{}
)

func b36(s string) int {
	n, _ := strconv.ParseInt(s, 36, 32)
	return int(n)
}

func decodeFace(weight int) *fontFace {
	faceMu.Lock()
	defer faceMu.Unlock()
	if f, ok := faceCache[weight]; ok {
		return f
	}
	raw := fontFaces[weight]
	f := &fontFace{advances: map[rune]int{}, left: map[rune]int{}, right: map[rune]int{}, kern: map[int]int{}}
	for seg := range strings.SplitSeq(raw.advances, ";") {
		start, values, _ := strings.Cut(seg, "=")
		cp := rune(b36(start))
		for v := range strings.SplitSeq(values, ".") {
			f.advances[cp] = b36(v)
			cp++
		}
	}
	chars := strings.Split(raw.chars, ".")
	lefts := strings.Split(raw.left, ".")
	rights := strings.Split(raw.right, ".")
	for i, c := range chars {
		cp := rune(b36(c))
		f.left[cp] = b36(lefts[i])
		r := b36(rights[i])
		f.right[cp] = r
		if r+1 > f.classes {
			f.classes = r + 1
		}
	}
	if raw.values != "" {
		for entry := range strings.SplitSeq(raw.values, ";") {
			p := strings.Split(entry, ".")
			f.kern[b36(p[0])*f.classes+b36(p[1])] = b36(p[2])
		}
	}
	faceCache[weight] = f
	return f
}

func MatchInterWeight(weight float64) int {
	if weight >= 650 {
		return 700
	}
	if weight >= 500 {
		return 600
	}
	return 400
}

func primaryFamily(family string) string {
	first, _, _ := strings.Cut(family, ",")
	first = strings.TrimSpace(first)
	first = strings.TrimPrefix(strings.TrimPrefix(first, "\""), "'")
	first = strings.TrimSuffix(strings.TrimSuffix(first, "\""), "'")
	return strings.ToLower(first)
}

func TextFaceFor(family string, weight float64) TextFace {
	name := primaryFamily(family)
	switch {
	case name == "" || name == "inter" || name == "sans-serif" || name == "system-ui":
		return TextFace{kind: "inter", face: decodeFace(MatchInterWeight(weight))}
	case name == "monospace" || strings.Contains(name, "mono") || name == "menlo" || name == "consolas" || name == "courier" || name == "courier new":
		return TextFace{kind: "mono"}
	}
	return TextFace{kind: "estimate", weight: weight}
}

func CharAdvance(face TextFace, cp rune, prev rune, hasPrev bool, fontSize float64) float64 {
	switch face.kind {
	case "mono":
		return MonoAdvance * fontSize
	case "estimate":
		return FontAvg * fontSize * (1 + (face.weight-400)/4000)
	}
	f := face.face
	adv, ok := f.advances[cp]
	if !ok {
		return FontAvg * fontSize
	}
	units := adv
	if hasPrev {
		l, lok := f.left[prev]
		r, rok := f.right[cp]
		if lok && rok {
			units += f.kern[l*f.classes+r]
		}
	}
	return float64(units) * fontSize / fontUPM
}

type TextStyleAt struct {
	Face     TextFace
	FontSize float64
}

type MeasuredLine struct {
	Width, MaxSize float64
	Glyphs         []float64
}

const textEps = 0.01

func sameStyle(a, b TextStyleAt) bool {
	return a.Face.kind == b.Face.kind && a.Face.face == b.Face.face && a.Face.weight == b.Face.weight && a.FontSize == b.FontSize
}

func BreakLines(text string, styleAt func(unit int) TextStyleAt, letterSpacing float64, maxWidth float64, hasMax bool, baseSize float64, withGlyphs bool) (float64, []MeasuredLine) {
	var lines []MeasuredLine
	width := 0.0
	unit := 0
	wrap := hasMax && maxWidth > 0
	for para := range strings.SplitSeq(text, "\n") {
		runes := []rune(para)
		styles := make([]TextStyleAt, len(runes))
		off := 0
		for i, r := range runes {
			styles[i] = styleAt(unit + off)
			off += len(utf16.Encode([]rune{r}))
		}
		unit += off + 1
		own := func(i, start int) float64 {
			st := styles[i]
			hasPrev := i > start && sameStyle(styles[i-1], st)
			var prev rune
			if hasPrev {
				prev = runes[i-1]
			}
			return CharAdvance(st.Face, runes[i], prev, hasPrev, st.FontSize) + letterSpacing
		}
		emit := func(start, end int) {
			last := end
			for last > start && runes[last-1] == ' ' {
				last--
			}
			w := 0.0
			maxSize := baseSize
			for i := start; i < end; i++ {
				maxSize = max(maxSize, styles[i].FontSize)
			}
			var glyphs []float64
			if withGlyphs {
				glyphs = []float64{}
			}
			for i := start; i < last; i++ {
				if withGlyphs && runes[i] != ' ' {
					glyphs = append(glyphs, float64(runes[i]), w)
				}
				w += own(i, start)
			}
			lines = append(lines, MeasuredLine{w, maxSize, glyphs})
			width = max(width, w)
		}
		if len(runes) == 0 {
			var glyphs []float64
			if withGlyphs {
				glyphs = []float64{}
			}
			lines = append(lines, MeasuredLine{0, baseSize, glyphs})
			continue
		}
		start := 0
		lineW := 0.0
		lastBreak := -1
		for i := range runes {
			isSpace := runes[i] == ' '
			w := own(i, start)
			if wrap && !isSpace && i > start && lineW+w > maxWidth+textEps {
				if lastBreak > start {
					emit(start, lastBreak)
					start = lastBreak
					lineW = 0
					for j := start; j < i; j++ {
						lineW += own(j, start)
					}
					w = own(i, start)
				}
				if i > start && lineW+w > maxWidth+textEps {
					emit(start, i)
					start = i
					lineW = 0
					w = own(i, start)
				}
				lastBreak = -1
			}
			lineW += w
			if isSpace {
				lastBreak = i + 1
			}
		}
		emit(start, len(runes))
	}
	return width, lines
}
