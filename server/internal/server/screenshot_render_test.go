package server

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/render"
	"github.com/leonardo-moraes360/paprika/server/internal/visualdiff"
)

func sidecarBinary(t *testing.T) string {
	t.Helper()
	if p := os.Getenv("PAPRIKA_RENDER"); p != "" {
		return p
	}
	p := filepath.Join("..", "..", "..", "crates", "render", "target", "release", render.BinaryName)
	if _, err := os.Stat(p); err != nil {
		t.Skip("paprika-render not built: cargo build --release --features server in crates/render, or set PAPRIKA_RENDER")
	}
	abs, _ := filepath.Abs(p)
	return abs
}

func fixtureDoc(t *testing.T, name string) *core.Document {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "packages", "e2e", "fixtures", name))
	if err != nil {
		t.Fatal(err)
	}
	v, err := jsonv.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	d, err := core.ParseDocument(v)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func decodePNG(t *testing.T, data []byte) image.Image {
	t.Helper()
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	return img
}

func darkPixels(img image.Image) int {
	n := 0
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, a := img.At(x, y).RGBA()
			if a > 0x8000 && r < 0x6000 && g < 0x6000 && bl < 0x8000 {
				n++
			}
		}
	}
	return n
}

func sidecarChrome(t *testing.T) *Chrome {
	t.Helper()
	bin := sidecarBinary(t)
	t.Setenv("PAPRIKA_CHROMIUM", filepath.Join(t.TempDir(), "no-chromium"))
	c := &Chrome{Render: render.New(bin)}
	t.Cleanup(c.Close)
	return c
}

func TestSidecarScreenshotWithoutChromium(t *testing.T) {
	c := sidecarChrome(t)
	doc := fixtureDoc(t, "wasm-text.paprika.json")
	data, w, h, err := c.ScreenshotMode(context.Background(), doc, "", 1, "")
	if err != nil {
		t.Fatal(err)
	}
	img := decodePNG(t, data)
	if img.Bounds().Dx() != w || img.Bounds().Dy() != h || w != 1000 || h != 560 {
		t.Fatalf("size %dx%d (png %v), want 1000x560", w, h, img.Bounds())
	}
	if n := darkPixels(img); n < 2000 {
		t.Fatalf("only %d dark pixels: the text was not drawn", n)
	}
	r, g, b, _ := img.At(2, 2).RGBA()
	if r>>8 != 0xfb || g>>8 != 0xf8 || b>>8 != 0xf4 {
		t.Fatalf("board fill at (2,2) = %02x%02x%02x, want fbf8f4", r>>8, g>>8, b>>8)
	}
	big, w2, h2, err := c.ScreenshotMode(context.Background(), doc, "board", 2, "")
	if err != nil {
		t.Fatal(err)
	}
	if w2 != 2000 || h2 != 1120 || decodePNG(t, big).Bounds().Dx() != 2000 {
		t.Fatalf("scale 2: %dx%d", w2, h2)
	}
	painter, notes := c.PainterNotes(doc, "", "", false)
	if painter != sidecarPainter || len(notes) != 0 {
		t.Fatalf("painter %q notes %v", painter, notes)
	}
}

func TestSidecarNotesListWhatItSkips(t *testing.T) {
	c := sidecarChrome(t)
	doc := fixtureDoc(t, "wasm-layers.paprika.json")
	if _, _, _, err := c.ScreenshotWASM(context.Background(), "ws", doc, "", 1); err != nil {
		t.Fatal(err)
	}
	painter, notes := c.PainterNotes(doc, "", "", false)
	if painter != sidecarPainter || len(notes) != 2 {
		t.Fatalf("painter %q notes %v", painter, notes)
	}
	if !strings.Contains(notes[0], "color filters") || !strings.Contains(notes[0], "dash, nest") || strings.Contains(notes[0], "not drawn yet") {
		t.Fatalf("color filter note %q", notes[0])
	}
	if !strings.Contains(notes[1], "text-font") || !strings.Contains(notes[1], "not drawn yet") || strings.Contains(notes[1], "nest") {
		t.Fatalf("skipped note %q", notes[1])
	}
}

func TestSidecarRenderScreenshotTool(t *testing.T) {
	c := sidecarChrome(t)
	m := NewMCP(parityStore(t), "agent:test", c)
	res := m.CallTool(context.Background(), "render_screenshot", obj("rootId", "card"), true)
	if res.Bool("isError") {
		t.Fatalf("render_screenshot: %v", res)
	}
	sc := res.Obj("structuredContent")
	if sc.Str("painter") != sidecarPainter || sc.Num("width") != 220 || sc.Num("height") != 120 {
		t.Fatalf("structured %v", jsonv.Stringify(sc, ""))
	}
	img := decodePNG(t, imageOf(t, res))
	if _, _, _, a := img.At(0, 0).RGBA(); a != 0 {
		t.Fatalf("a node screenshot keeps a transparent background, got alpha %d at the corner", a)
	}
	if n := darkPixels(img); n < 50 {
		t.Fatalf("only %d dark pixels in the card", n)
	}
}

func TestSidecarMatchesChromium(t *testing.T) {
	path := FindChromium()
	if path == "" || chromiumProblem() != "" {
		t.Skip("Chromium not found")
	}
	bin := sidecarBinary(t)
	chrome := &Chrome{}
	defer chrome.Close()
	client := render.New(bin)
	defer client.Close()
	for _, name := range []string{"wasm-text.paprika.json", "wasm-strokes.paprika.json", "wasm-shadows.paprika.json", "wasm-gradients.paprika.json", "wasm-outlines.paprika.json", "wasm-images.paprika.json", "wasm-filters.paprika.json", "wasm-backdrop.paprika.json"} {
		doc := fixtureDoc(t, name)
		want, _, _, err := chrome.ScreenshotMode(context.Background(), doc, "board", 1, "")
		if err != nil {
			t.Fatal(err)
		}
		got, _, _, _, err := chrome.renderSidecar(context.Background(), client, doc, "board", 1, "")
		if err != nil {
			t.Fatal(err)
		}
		res, err := visualdiff.Compare(decodePNG(t, want), decodePNG(t, got), &visualdiff.Options{Threshold: 0.2})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("paprika-render vs Chromium similarity on %s: %.4f", name, res.Similarity)
		if res.Similarity < 0.99 {
			t.Fatalf("%s: similarity %.4f < 0.99", name, res.Similarity)
		}
	}
}

func pageGradientDoc(t *testing.T, gradient string) *core.Document {
	t.Helper()
	ops, err := jsonv.Parse([]byte(`[
		{"op":"create","node":{"type":"page","id":"pg","name":"Gradient","gradient":` + gradient + `}},
		{"op":"create","parentId":"pg","node":{"type":"rect","id":"a","x":0,"y":0,"width":300,"height":160,"radius":16,"fill":"#ffffff80"}},
		{"op":"create","parentId":"pg","node":{"type":"rect","id":"b","x":340,"y":60,"width":180,"height":200,"fill":"#1d3557"}}
	]`))
	if err != nil {
		t.Fatal(err)
	}
	r, err := core.ApplyOps(core.CreateDocument("t", "doc1"), ops.([]any))
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

var pageGradients = []string{
	`{"type":"linear","angle":135,"stops":[{"color":"#7c3aed","offset":0},{"color":"#db2777","offset":0.55},{"color":"#f59e0b","offset":1}]}`,
	`{"type":"radial","cx":0.3,"cy":0.4,"radius":0.8,"stops":[{"color":"#e9c46a","offset":0},{"color":"#2a9d8f","offset":1}]}`,
	`{"type":"conic","angle":30,"cx":0.4,"cy":0.6,"stops":[{"color":"#ef476f","offset":0},{"color":"#ffd166","offset":0.33},{"color":"#06d6a0","offset":0.66},{"color":"#ef476f","offset":1}]}`,
}

func TestSidecarDrawsPageGradient(t *testing.T) {
	c := sidecarChrome(t)
	doc := pageGradientDoc(t, pageGradients[0])
	data, _, _, err := c.ScreenshotMode(context.Background(), doc, "pg", 1, "")
	if err != nil {
		t.Fatal(err)
	}
	img := decodePNG(t, data)
	r, g, b, _ := img.At(2, img.Bounds().Dy()-2).RGBA()
	if r>>8 < 0xa0 || g>>8 > 0x80 {
		t.Fatalf("bottom left corner %02x%02x%02x, want the pink middle of the gradient", r>>8, g>>8, b>>8)
	}
	if _, notes := c.PainterNotes(doc, "pg", "", false); len(notes) != 0 {
		t.Fatalf("notes %v", notes)
	}
}

type sidecarParity struct {
	chrome *Chrome
	client *render.Client
}

func newSidecarParity(t *testing.T) *sidecarParity {
	t.Helper()
	if path := FindChromium(); path == "" || chromiumProblem() != "" {
		t.Skip("Chromium not found")
	}
	p := &sidecarParity{chrome: &Chrome{}, client: render.New(sidecarBinary(t))}
	t.Cleanup(func() {
		p.client.Close()
		p.chrome.Close()
	})
	return p
}

func (p *sidecarParity) similarity(t *testing.T, doc *core.Document, rootID string, scale float64) float64 {
	t.Helper()
	want, _, _, err := p.chrome.ScreenshotMode(context.Background(), doc, rootID, scale, "")
	if err != nil {
		t.Fatal(err)
	}
	got, _, _, _, err := p.chrome.renderSidecar(context.Background(), p.client, doc, rootID, scale, "")
	if err != nil {
		t.Fatal(err)
	}
	res, err := visualdiff.Compare(decodePNG(t, want), decodePNG(t, got), &visualdiff.Options{Threshold: 0.2})
	if err != nil {
		t.Fatal(err)
	}
	return res.Similarity
}

func TestSidecarPageGradientMatchesChromium(t *testing.T) {
	p := newSidecarParity(t)
	for i, g := range pageGradients {
		doc := pageGradientDoc(t, g)
		for _, scale := range []float64{1, 2} {
			sim := p.similarity(t, doc, "pg", scale)
			t.Logf("page gradient %d at scale %v: similarity %.4f", i, scale, sim)
			if sim < 0.99 {
				t.Fatalf("page gradient %d at scale %v: similarity %.4f < 0.99", i, scale, sim)
			}
		}
	}
}

func TestSidecarIsTheDefaultWhenItDrawsEverything(t *testing.T) {
	if path := FindChromium(); path == "" || chromiumProblem() != "" {
		t.Skip("Chromium not found")
	}
	c := &Chrome{Render: render.New(sidecarBinary(t))}
	defer c.Close()
	text := fixtureDoc(t, "wasm-text.paprika.json")
	if painter, notes := c.PainterNotes(text, "board", "", false); painter != sidecarPainter || len(notes) != 0 {
		t.Fatalf("drawable board: painter %q notes %v", painter, notes)
	}
	if painter, _ := c.PainterNotes(text, "board", "", true); painter != "" {
		t.Fatalf("renderer wasm keeps the real canvas, got painter %q", painter)
	}
	if painter, _ := c.PainterNotes(fixtureDoc(t, "wasm-layers.paprika.json"), "", "", false); painter != "" {
		t.Fatalf("a board with text outside Inter goes to Chromium, got painter %q", painter)
	}
	t.Setenv("PAPRIKA_PAINTER", "chromium")
	if painter, _ := c.PainterNotes(text, "board", "", false); painter != "" {
		t.Fatalf("PAPRIKA_PAINTER=chromium keeps Chromium, got painter %q", painter)
	}
}
