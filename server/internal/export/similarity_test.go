package export_test

import (
	"bytes"
	"context"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/core"
	"github.com/paprikaoss/paprika/server/internal/export"
	"github.com/paprikaoss/paprika/server/internal/jsonv"
	"github.com/paprikaoss/paprika/server/internal/render"
	"github.com/paprikaoss/paprika/server/internal/server"
	"github.com/paprikaoss/paprika/server/internal/visualdiff"
)

func loadExample(t *testing.T, name string) *core.Document {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "packages", "e2e", "fixtures", name))
	if err != nil {
		t.Fatal(err)
	}
	v, err := jsonv.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	doc, err := core.ParseDocument(v)
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestExportSimilarityVsScreenshot(t *testing.T) {
	bin := os.Getenv("PAPRIKA_RENDER")
	if bin == "" {
		p := filepath.Join("..", "..", "..", "crates", "render", "target", "release", render.BinaryName)
		if _, err := os.Stat(p); err != nil {
			t.Skip("paprika-render not built")
		}
		bin, _ = filepath.Abs(p)
	}
	cases := []struct {
		file string
		root string
	}{
		{"bezier.paprika.json", "board"},
		{"demo.paprika.json", "login"},
		{"demo.paprika.json", "plano"},
		{"styles.paprika.json", "flat"},
		{"styles.paprika.json", "minimal"},
		{"styles.paprika.json", "dark"},
		{"styles.paprika.json", "material"},
		{"styles.paprika.json", "brutal"},
		{"styles.paprika.json", "glass"},
		{"styles.paprika.json", "neu"},
		{"styles.paprika.json", "clay"},
		{"styles.paprika.json", "aurora"},
		{"styles.paprika.json", "bento"},
	}
	chrome := &server.Chrome{Render: render.New(bin)}
	defer chrome.Close()
	opts := &visualdiff.Options{Threshold: 0.2}
	for _, c := range cases {
		t.Run(c.file+"/"+c.root, func(t *testing.T) {
			doc := loadExample(t, c.file)
			out, err := export.Export(doc, c.root, export.FormatPNG, 1)
			if err != nil {
				t.Fatal(err)
			}
			shot, _, _, err := chrome.Screenshot(context.Background(), doc, c.root, 1)
			if err != nil {
				t.Fatal(err)
			}
			a, err := png.Decode(bytes.NewReader(out.Data))
			if err != nil {
				t.Fatal(err)
			}
			b, err := png.Decode(bytes.NewReader(shot))
			if err != nil {
				t.Fatal(err)
			}
			res, err := visualdiff.Compare(a, b, opts)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("similarity=%.4f diff=%d scored=%d", res.Similarity, res.DiffPixels, res.Scored)
			if res.Similarity < 0.98 {
				t.Fatalf("similarity %.4f < 0.98", res.Similarity)
			}
		})
	}
}
