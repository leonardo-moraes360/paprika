package server

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/fonts"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func arabicFontDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	raw, err := os.ReadFile(filepath.Join("..", "core", "testdata", "fonts", "NotoSansArabic-Regular.ttf"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "NotoSansArabic-Regular.ttf"), raw, 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func shapedDoc(t *testing.T, nodes ...*jsonv.Object) *core.Document {
	t.Helper()
	ops := []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject("type", "frame", "id", "board", "x", 0.0, "y", 0.0, "width", 400.0, "height", 200.0, "fill", "#ffffff"))}
	for _, n := range nodes {
		ops = append(ops, jsonv.NewObject("op", "create", "parentId", "board", "node", n))
	}
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), ops)
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

func TestSidecarDrawsTextInALocalFontAndFallsBack(t *testing.T) {
	c := sidecarChrome(t)
	c.Shapes = &fonts.Source{Dirs: []string{arabicFontDir(t)}, Offline: true}
	c.Render.FontData = c.FontData
	doc := shapedDoc(t,
		jsonv.NewObject("type", "text", "id", "ar", "x", 10.0, "y", 10.0, "width", 380.0, "height", "hug", "text", "مرحبا بالعالم", "fontSize", 32.0, "fontFamily", "Noto Sans Arabic", "color", "#000000"),
		jsonv.NewObject("type", "text", "id", "mix", "x", 10.0, "y", 100.0, "width", 380.0, "height", "hug", "text", "Inter e مرحبا", "fontSize", 32.0, "color", "#000000"),
	)
	painter, notes := c.PainterNotes(doc, "board", "", false)
	if painter != sidecarPainter || len(notes) != 0 {
		t.Fatalf("painter %q notes %v", painter, notes)
	}
	data, _, _, err := c.ScreenshotMode(context.Background(), doc, "board", 1, "")
	if err != nil {
		t.Fatal(err)
	}
	img := decodePNG(t, data)
	top, bottom := 0, 0
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, _, _, a := img.At(x, y).RGBA()
			if a > 0x8000 && r < 0x6000 {
				if y < 90 {
					top++
				} else {
					bottom++
				}
			}
		}
	}
	if top < 300 || bottom < 300 {
		t.Fatalf("dark pixels: arabic line %d, mixed line %d", top, bottom)
	}
}

func TestSidecarNotesAFontItCannotLoad(t *testing.T) {
	c := sidecarChrome(t)
	c.Shapes = &fonts.Source{Dirs: []string{t.TempDir()}, Offline: true}
	c.Render.FontData = c.FontData
	doc := shapedDoc(t,
		jsonv.NewObject("type", "text", "id", "gone", "x", 10.0, "y", 10.0, "width", "hug", "height", "hug", "text", "Hello", "fontSize", 20.0, "fontFamily", "Lobster"),
		jsonv.NewObject("type", "text", "id", "cjk", "x", 10.0, "y", 60.0, "width", "hug", "height", "hug", "text", "漢字", "fontSize", 20.0),
	)
	_, notes := c.PainterNotes(doc, "board", "", false)
	all := strings.Join(notes, "\n")
	for _, want := range []string{"fonts not loaded: Lobster", "Noto Sans JP", "put the TTF or OTF files in", "empty boxes in cjk", "text-font: gone"} {
		if !strings.Contains(all, want) {
			t.Errorf("notes lack %q:\n%s", want, all)
		}
	}
}
