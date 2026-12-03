package server

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/fonts"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/render"
	"github.com/leonardo-moraes360/paprika/server/internal/visualdiff"
)

func parityFontDir(t *testing.T) string {
	t.Helper()
	dir, err := filepath.Abs(filepath.Join("testdata", "fonts"))
	if err != nil {
		t.Fatal(err)
	}
	conf := filepath.Join(t.TempDir(), "fonts.conf")
	body := `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>` + dir + `</dir><cachedir>` + filepath.Join(t.TempDir(), "cache") + `</cachedir></fontconfig>`
	if err := os.WriteFile(conf, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FONTCONFIG_FILE", conf)
	return dir
}

func TestSidecarTextInOtherFontsMatchesChromium(t *testing.T) {
	if path := FindChromium(); path == "" || chromiumProblem() != "" {
		t.Skip("Chromium not found")
	}
	dir := parityFontDir(t)
	chrome := &Chrome{}
	defer chrome.Close()
	side := &Chrome{Render: render.New(sidecarBinary(t)), Shapes: &fonts.Source{Dirs: []string{dir}, Offline: true}}
	side.Render.FontData = side.FontData
	defer side.Close()
	text := func(id string, y float64, s, family string, size, weight float64) *jsonv.Object {
		return jsonv.NewObject("type", "text", "id", id, "x", 16.0, "y", y, "width", 368.0, "height", "hug", "text", s, "fontFamily", family, "fontSize", size, "fontWeight", weight, "color", "#141827")
	}
	cases := []struct {
		name   string
		height float64
		nodes  []*jsonv.Object
	}{
		{"roboto", 64, []*jsonv.Object{text("t", 12, "Roboto: Waffle AVATAR, Type", "Roboto", 24, 400)}},
		{"serif", 64, []*jsonv.Object{text("t", 12, "Serif heading, bold", "Noto Serif", 28, 700)}},
		{"cjk", 64, []*jsonv.Object{text("t", 12, "日本語のテキストを描く", "Noto Sans JP", 24, 400)}},
		{"fallback", 64, []*jsonv.Object{text("t", 12, "Roboto e 漢字のひらがな", "Roboto", 24, 400)}},
		{"mixed", 152, []*jsonv.Object{
			text("a", 12, "Roboto line, Waffle", "Roboto", 20, 400),
			text("b", 56, "Serif line, bold", "Noto Serif", 22, 700),
			text("c", 104, "カタカナの漢字", "Noto Sans JP", 20, 400),
		}},
	}
	for _, c := range cases {
		doc := parityTextDoc(t, c.height, c.nodes...)
		sc, err := buildSidecarScene(doc, "board", side.shapeFonts(context.Background()))
		if err != nil || len(sc.notes()) != 0 {
			t.Fatalf("%s: %v notes %v", c.name, err, sc.notes())
		}
		for _, scale := range []float64{1, 2} {
			want, _, _, err := chrome.ScreenshotMode(context.Background(), doc, "board", scale, "")
			if err != nil {
				t.Fatal(err)
			}
			got, _, _, err := side.ScreenshotMode(context.Background(), doc, "board", scale, "")
			if err != nil {
				t.Fatal(err)
			}
			if os.Getenv("PAPRIKA_PARITY_OUT") != "" {
				out := os.Getenv("PAPRIKA_PARITY_OUT")
				_ = os.WriteFile(filepath.Join(out, fmt.Sprintf("%s-%v-chrome.png", c.name, scale)), want, 0o644)
				_ = os.WriteFile(filepath.Join(out, fmt.Sprintf("%s-%v-sidecar.png", c.name, scale)), got, 0o644)
			}
			res, err := visualdiff.Compare(decodePNG(t, want), decodePNG(t, got), &visualdiff.Options{Threshold: 0.2})
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%s at scale %v: similarity %.4f", c.name, scale, res.Similarity)
			if min := map[float64]float64{1: 0.98, 2: 0.99}[scale]; res.Similarity < min {
				t.Errorf("%s at scale %v: similarity %.4f < %v", c.name, scale, res.Similarity, min)
			}
		}
	}
}

func parityTextDoc(t *testing.T, height float64, nodes ...*jsonv.Object) *core.Document {
	t.Helper()
	ops := []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "frame", "id", "board", "x", 0.0, "y", 0.0, "width", 400.0, "height", height, "fill", "#ffffff"))}
	for _, n := range nodes {
		ops = append(ops, jsonv.NewObject("op", "create", "parentId", "board", "node", n))
	}
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), ops)
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}
