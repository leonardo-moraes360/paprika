package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/core"
	"github.com/paprikaoss/paprika/server/internal/jsonv"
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
	c := sidecarChrome(t)
	doc := spriteDoc(t, "pixelated")
	for _, scale := range []float64{1, 2} {
		data, w, h, err := c.ScreenshotMode(context.Background(), doc, "f", scale, "")
		if err != nil {
			t.Fatalf("scale %v: %v", scale, err)
		}
		img := decodePNG(t, data)
		if img.Bounds().Dx() != w || img.Bounds().Dy() != h || w != int(40*scale) || h != int(40*scale) {
			t.Fatalf("scale %v: bounds %dx%d (%v)", scale, w, h, img.Bounds())
		}
		mid := int(20 * scale)
		rL, gL, bL, _ := img.At(mid-1, mid).RGBA()
		rR, gR, bR, _ := img.At(mid, mid).RGBA()
		if rL>>8 != 255 || gL>>8 != 0 || bL>>8 != 0 || rR>>8 != 0 || gR>>8 != 0 || bR>>8 != 255 {
			t.Fatalf("scale %v: seam (%02x%02x%02x | %02x%02x%02x)", scale, rL>>8, gL>>8, bL>>8, rR>>8, gR>>8, bR>>8)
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

func pixelSpriteDoc(t *testing.T) *core.Document {
	t.Helper()
	cel := jsonv.NewObject("x", 0.0, "y", 0.0, "w", 2.0, "h", 2.0, "data", core.EncodeCel([]byte{1, 2, 2, 1}, 1))
	sprite := jsonv.NewObject("type", "sprite", "id", "spr", "x", 0.0, "y", 0.0, "width", 40.0, "height", 40.0, "gridWidth", 2.0, "gridHeight", 2.0,
		"palette", []any{jsonv.NewObject("color", "#00000000"), jsonv.NewObject("color", "#ff0000"), jsonv.NewObject("color", "#0000ff")},
		"children", []any{jsonv.NewObject("type", "sprite_layer", "id", "lay", "cels", jsonv.NewObject("0", cel))})
	frame := jsonv.NewObject("type", "frame", "id", "f", "x", 0.0, "y", 0.0, "width", 40.0, "height", 40.0, "fill", "#ffffff", "children", []any{sprite})
	r, err := core.ApplyOps(core.CreateDocument("t", "doc1"), []any{jsonv.NewObject("op", "create", "node", frame)})
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

func TestSidecarDrawsASpriteWithPixelEdges(t *testing.T) {
	c := sidecarChrome(t)
	doc := pixelSpriteDoc(t)
	data, _, _, err := c.ScreenshotMode(context.Background(), doc, "f", 1, "")
	if err != nil {
		t.Fatal(err)
	}
	img := decodePNG(t, data)
	for _, p := range []struct {
		x, y    int
		r, g, b uint32
	}{{19, 5, 255, 0, 0}, {20, 5, 0, 0, 255}, {19, 25, 0, 0, 255}, {20, 25, 255, 0, 0}} {
		r, g, b, _ := img.At(p.x, p.y).RGBA()
		if r>>8 != p.r || g>>8 != p.g || b>>8 != p.b {
			t.Fatalf("(%d,%d): %02x%02x%02x", p.x, p.y, r>>8, g>>8, b>>8)
		}
	}
	s, err := buildSidecarScene(doc, "f", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !s.list.Painted["spr"] || len(s.list.Images) != 1 || s.list.Images[0] != "sprite:spr@0" {
		t.Fatalf("painted %v images %v", s.list.Painted, s.list.Images)
	}
	if notes := s.notes(); len(notes) != 0 {
		t.Fatalf("notes %v", notes)
	}
}
