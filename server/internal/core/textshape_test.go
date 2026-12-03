package core

import (
	"bytes"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-text/typesetting/di"
	"github.com/go-text/typesetting/font"
	"github.com/go-text/typesetting/language"
	"github.com/go-text/typesetting/shaping"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"golang.org/x/image/math/fixed"
)

type testFonts struct {
	faces    map[string]*ShapeFace
	fallback map[string]*ShapeFace
}

func loadShapeFace(t *testing.T, id, path string) *ShapeFace {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	f, err := font.ParseTTF(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	return &ShapeFace{ID: id, Face: f}
}

func newTestFonts(t *testing.T) *testFonts {
	inter := loadShapeFace(t, "inter-400", filepath.Join("..", "export", "fonts", "Inter-Regular.ttf"))
	bold := loadShapeFace(t, "inter-700", filepath.Join("..", "export", "fonts", "Inter-Bold.ttf"))
	arabic := loadShapeFace(t, "arabic", filepath.Join("testdata", "fonts", "NotoSansArabic-Regular.ttf"))
	return &testFonts{
		faces:    map[string]*ShapeFace{"inter|400": inter, "inter|700": bold, "fake|400": inter, "fake|700": bold},
		fallback: map[string]*ShapeFace{"Noto Sans Arabic": arabic},
	}
}

func (f *testFonts) Face(family string, weight int, _ bool) *ShapeFace {
	w := 400
	if weight >= 600 {
		w = 700
	}
	return f.faces[strings.ToLower(family)+"|"+itoaW(w)]
}

func itoaW(w int) string {
	if w == 700 {
		return "700"
	}
	return "400"
}

func (f *testFonts) Fallback(r rune, _ string, _ int, _ bool) *ShapeFace {
	if r >= 0x0600 && r <= 0x06FF {
		return f.fallback["Noto Sans Arabic"]
	}
	return nil
}

func shapeStyle(size float64) ShapeStyle {
	return ShapeStyle{family: "Fake", weight: 400, fontSize: size, lineHeight: 1.4}
}

func TestShapeTextMatchesTheInterTablesOnLatinText(t *testing.T) {
	fonts := newTestFonts(t)
	text := "Paprika draws text in any family now, with real advances and line breaks"
	run := ShapeText(fonts, fonts.Face("Fake", 400, false), text, shapeStyle(16), 200, true, "", 1)
	style := TextStyleAt{Face: TextFaceFor("Inter", 400), FontSize: 16}
	_, want := BreakLines(text, func(int) TextStyleAt { return style }, 0, 200, true, 16, true)
	if len(run.Lines) != len(want) {
		t.Fatalf("lines: %d, Inter tables %d", len(run.Lines), len(want))
	}
	for i, l := range run.Lines {
		got := l.Glyphs[len(l.Glyphs)-1].X
		exp := want[i].Glyphs[len(want[i].Glyphs)-1]
		if math.Abs(got-exp) > 2 {
			t.Errorf("line %d: last glyph at %.3f, Inter tables %.3f", i, got, exp)
		}
	}
	if run.Missing != 0 || len(run.Fonts) != 1 || run.Fonts[0] != "inter-400" {
		t.Fatalf("fonts %v missing %d", run.Fonts, run.Missing)
	}
	if run.Lines[0].Baseline != TextGlyphRunOfLine0(t, text) {
		t.Fatalf("baseline %v", run.Lines[0].Baseline)
	}
}

func TextGlyphRunOfLine0(t *testing.T, text string) float64 {
	t.Helper()
	r, err := ApplyOps(CreateDocument("t", "d"), []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "text", "id", "t1", "x", 0.0, "y", 0.0, "width", 200.0, "height", "hug", "text", text, "fontSize", 16.0))})
	if err != nil {
		t.Fatal(err)
	}
	run := TextGlyphRunOf(r.Doc, GetNode(r.Doc, "t1"), 200, 1)
	return run.Lines[0].Baseline
}

func TestShapeTextFallsBackPerScriptAndOrdersRightToLeft(t *testing.T) {
	fonts := newTestFonts(t)
	run := ShapeText(fonts, fonts.Face("Fake", 400, false), "Hi مرحبا!", shapeStyle(20), 0, false, "", 1)
	if len(run.Lines) != 1 || len(run.Fonts) != 2 || run.Missing != 0 {
		t.Fatalf("run: fonts %v lines %d missing %d", run.Fonts, len(run.Lines), run.Missing)
	}
	g := run.Lines[0].Glyphs
	lastLatin, firstArabic := 0.0, math.Inf(1)
	for _, x := range g[:len(g)-1] {
		if run.Fonts[x.Font] == "inter-400" {
			lastLatin = math.Max(lastLatin, x.X)
		} else {
			firstArabic = math.Min(firstArabic, x.X)
		}
	}
	if firstArabic <= lastLatin || g[len(g)-1].X <= firstArabic {
		t.Fatalf("visual order: %+v", g)
	}
	arabic := 0
	for _, x := range g {
		if run.Fonts[x.Font] == "arabic" {
			arabic++
		}
	}
	if arabic < 4 {
		t.Fatalf("arabic glyphs: %d", arabic)
	}
	if run.Fonts[g[len(g)-1].Font] != "inter-400" {
		t.Fatal("the trailing ! should stay in the primary face")
	}
}

func TestShapeTextCountsMissingGlyphs(t *testing.T) {
	fonts := newTestFonts(t)
	run := ShapeText(fonts, fonts.Face("Fake", 400, false), "A 漢字", shapeStyle(16), 0, false, "", 1)
	if run.Missing != 2 {
		t.Fatalf("missing: %d", run.Missing)
	}
}

func TestShapeTextSpacingAlignAndParagraphs(t *testing.T) {
	fonts := newTestFonts(t)
	face := fonts.Face("Fake", 400, false)
	plain := ShapeText(fonts, face, "abcd", shapeStyle(16), 0, false, "", 1)
	st := shapeStyle(16)
	st.letterSpacing = 2
	spaced := ShapeText(fonts, face, "abcd", st, 0, false, "", 1)
	d := spaced.Lines[0].Glyphs[3].X - plain.Lines[0].Glyphs[3].X
	if math.Abs(d-6) > 0.01 {
		t.Fatalf("letter spacing moves the 4th glyph by %.3f, want 6", d)
	}
	left := ShapeText(fonts, face, "ab", shapeStyle(16), 100, true, "", 1)
	center := ShapeText(fonts, face, "ab", shapeStyle(16), 100, true, "center", 1)
	right := ShapeText(fonts, face, "ab", shapeStyle(16), 100, true, "right", 1)
	l, c, r := left.Lines[0].Glyphs[0].X, center.Lines[0].Glyphs[0].X, right.Lines[0].Glyphs[0].X
	if math.Abs((c-l)*2-(r-l)) > 0.01 || r-l < 50 {
		t.Fatalf("align: %.3f %.3f %.3f", l, c, r)
	}
	paras := ShapeText(fonts, face, "a\n\nb", shapeStyle(10), 0, false, "", 1)
	if len(paras.Lines) != 2 || math.Abs(paras.Lines[1].Baseline-paras.Lines[0].Baseline-28) > 0.01 {
		t.Fatalf("empty paragraph keeps its line: %+v", paras.Lines)
	}
}

func TestDisplayListDrawsShapedTextWhenFontsAreGiven(t *testing.T) {
	fonts := newTestFonts(t)
	r, err := ApplyOps(CreateDocument("t", "doc1"), []any{
		jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "text", "id", "fake", "x", 0.0, "y", 0.0, "width", 300.0, "height", "hug", "text", "Hello مرحبا", "fontSize", 16.0, "fontFamily", "Fake, serif")),
		jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "text", "id", "inter", "x", 0.0, "y", 100.0, "width", "hug", "height", "hug", "text", "Plain", "fontSize", 16.0)),
		jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "text", "id", "gone", "x", 0.0, "y", 200.0, "width", "hug", "height", "hug", "text", "Nope", "fontSize", 16.0, "fontFamily", "Unknown")),
	})
	if err != nil {
		t.Fatal(err)
	}
	boxes, err := Layout(r.Doc, LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}
	without := BuildDisplayList(r.Doc, boxes, "", DisplayListOptions{Standalone: true})
	if without.Painted["fake"] || !without.Painted["inter"] || len(without.Fonts) != 0 {
		t.Fatalf("without fonts: %v %v", without.Painted, without.Fonts)
	}
	if rule := StandaloneRule(r.Doc, GetNode(r.Doc, "fake")); rule == nil || rule.ID != "text-font" {
		t.Fatalf("rule without fonts: %v", rule)
	}
	with := BuildDisplayList(r.Doc, boxes, "", DisplayListOptions{Standalone: true, Fonts: fonts})
	if !with.Painted["fake"] || !with.Painted["inter"] || with.Painted["gone"] {
		t.Fatalf("with fonts: %v", with.Painted)
	}
	if strings.Join(with.Fonts, ",") != "inter-400,arabic" {
		t.Fatalf("fonts: %v", with.Fonts)
	}
	texts := strings.Split(with.Texts, "\n")
	if len(texts) != 2 || !strings.HasPrefix(texts[0], "g 16|") || !strings.HasPrefix(texts[1], "400 16|") {
		t.Fatalf("texts: %q", texts)
	}
	if StandaloneRuleWith(r.Doc, GetNode(r.Doc, "gone"), fonts) == nil {
		t.Fatal("a family the font set lacks still falls back")
	}
	if wasm := BuildDisplayList(r.Doc, boxes, "", DisplayListOptions{}); wasm.Painted["fake"] {
		t.Fatal("the browser path is unchanged")
	}
}

func TestShapeTextGivesASpaceTheAdvanceOfTheFontThatOwnsIt(t *testing.T) {
	fonts := newTestFonts(t)
	inter := fonts.Face("Inter", 400, false)
	arabic := fonts.fallback["Noto Sans Arabic"]
	size := fixed.I(20)
	runes := []rune("ب ")
	shape := func(f *ShapeFace) shaping.Output {
		return (&shaping.HarfbuzzShaper{}).Shape(shaping.Input{Text: runes, RunStart: 0, RunEnd: len(runes), Direction: di.DirectionRTL, Face: f.Face, Size: size, Script: language.Arabic})
	}
	out := shape(arabic)
	fm := &shapeFontmap{chain: []*ShapeFace{inter}, fonts: fonts, byFace: map[*font.Face]*ShapeFace{}}
	fm.fixSpaces(&out, runes, size)
	gid, _ := inter.Face.NominalGlyph(' ')
	want := fixed.Int26_6(math.Round(float64(inter.Face.HorizontalAdvance(gid)) * float64(size) / float64(inter.Face.Upem())))
	for _, g := range out.Glyphs {
		if runes[g.TextIndex()] == ' ' && g.Advance != want {
			t.Fatalf("space advance %v, Inter %v", g.Advance, want)
		}
	}
	var sum fixed.Int26_6
	for _, g := range out.Glyphs {
		sum += g.Advance
	}
	if sum != out.Advance {
		t.Fatalf("run advance %v, glyphs %v", out.Advance, sum)
	}
}
