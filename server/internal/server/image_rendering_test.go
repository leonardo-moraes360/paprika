package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/render"
	"github.com/leonardo-moraes360/paprika/server/internal/visualdiff"
)

func twoColumnPNG(t *testing.T) string {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	for y := range 2 {
		img.Set(0, y, color.NRGBA{255, 0, 0, 255})
		img.Set(1, y, color.NRGBA{0, 0, 255, 255})
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func spriteDoc(t *testing.T, rendering string) *core.Document {
	t.Helper()
	img := jsonv.NewObject("type", "image", "id", "img", "x", 0.0, "y", 0.0, "width", 40.0, "height", 40.0, "src", twoColumnPNG(t), "alt", "sprite")
	if rendering != "" {
		img.Set("rendering", rendering)
	}
	frame := jsonv.NewObject("type", "frame", "id", "f", "x", 0.0, "y", 0.0, "width", 40.0, "height", 40.0, "fill", "#ffffff", "children", []any{img})
	r, err := core.ApplyOps(core.CreateDocument("t", "doc1"), []any{jsonv.NewObject("op", "create", "node", frame)})
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

func TestDisplayListMarksPixelatedImages(t *testing.T) {
	for _, c := range []struct {
		rendering string
		want      float32
	}{{"", 0}, {"smooth", 0}, {"pixelated", 1}} {
		doc := spriteDoc(t, c.rendering)
		l := core.BuildDisplayList(doc, map[string]core.LayoutBox{"f": {Width: 40, Height: 40}, "img": {Width: 40, Height: 40}}, "", core.DisplayListOptions{})
		found := false
		for i := 0; i+core.DisplayStride <= len(l.Data); i += core.DisplayStride {
			if l.Data[i] == 8 {
				found = true
				if l.Data[i+9] != c.want {
					t.Fatalf("rendering %q: flag %v, want %v", c.rendering, l.Data[i+9], c.want)
				}
			}
		}
		if !found {
			t.Fatalf("rendering %q: no image item", c.rendering)
		}
	}
}

func TestSidecarKeepsPixelEdgesOfAPixelatedImage(t *testing.T) {
	c := sidecarChrome(t)
	shot := func(rendering string) image.Image {
		data, _, _, err := c.ScreenshotMode(context.Background(), spriteDoc(t, rendering), "f", 1, "")
		if err != nil {
			t.Fatal(err)
		}
		return decodePNG(t, data)
	}
	crisp := shot("pixelated")
	for _, p := range []struct {
		x       int
		r, g, b uint32
	}{{19, 255, 0, 0}, {20, 0, 0, 255}} {
		r, g, b, _ := crisp.At(p.x, 20).RGBA()
		if r>>8 != p.r || g>>8 != p.g || b>>8 != p.b {
			t.Fatalf("pixelated x=%d: %02x%02x%02x", p.x, r>>8, g>>8, b>>8)
		}
	}
	r, _, b, _ := shot("").At(19, 20).RGBA()
	if r>>8 == 255 && b>>8 == 0 {
		t.Fatal("smooth image should blend the seam")
	}
}

func TestSidecarPixelatedImageMatchesChromium(t *testing.T) {
	if path := FindChromium(); path == "" || chromiumProblem() != "" {
		t.Skip("Chromium not found")
	}
	chrome := &Chrome{}
	defer chrome.Close()
	client := render.New(sidecarBinary(t))
	defer client.Close()
	doc := spriteDoc(t, "pixelated")
	for _, scale := range []float64{1, 2} {
		want, _, _, err := chrome.ScreenshotMode(context.Background(), doc, "f", scale, "")
		if err != nil {
			t.Fatal(err)
		}
		got, _, _, _, err := chrome.renderSidecar(context.Background(), client, doc, "f", scale, "")
		if err != nil {
			t.Fatal(err)
		}
		res, err := visualdiff.Compare(decodePNG(t, want), decodePNG(t, got), &visualdiff.Options{Threshold: 0.2})
		if err != nil {
			t.Fatal(err)
		}
		if res.Similarity < 0.997 {
			t.Fatalf("scale %v: similarity %.4f", scale, res.Similarity)
		}
	}
}

func TestImportImageKeepsRendering(t *testing.T) {
	m, s, _ := importImageSetup(t)
	r := m.CallTool(t.Context(), "import_image", obj("src", twoColumnPNG(t), "rendering", "pixelated"), true)
	if r.Bool("isError") {
		t.Fatal(callTextJoin(r))
	}
	if n := lastNode(t, s); n.Str("rendering") != "pixelated" {
		t.Fatalf("node: %s", jsonv.Stringify(n, ""))
	}
	if out, isErr := callText(t, m, "import_image", obj("src", twoColumnPNG(t), "rendering", "blocky")); !isErr {
		t.Fatalf("an unknown rendering must be refused: %s", out)
	}
}
