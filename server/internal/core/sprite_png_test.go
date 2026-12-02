package core

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestEncodePNGReadsBackAcrossStoredBlocks(t *testing.T) {
	w, h := 300, 250
	rgba := make([]byte, w*h*4)
	for i := range rgba {
		rgba[i] = byte(i * 7)
	}
	img, err := png.Decode(bytes.NewReader(EncodePNG(w, h, rgba)))
	if err != nil {
		t.Fatal(err)
	}
	n, ok := img.(*image.NRGBA)
	if !ok {
		t.Fatalf("decoded %T, want *image.NRGBA", img)
	}
	if n.Bounds().Dx() != w || n.Bounds().Dy() != h || !bytes.Equal(n.Pix, rgba) {
		t.Fatal("decoded pixels differ from the input")
	}
}

func TestSpritePNGIsTheRaster(t *testing.T) {
	doc := spriteDoc(t)
	data, err := SpritePNG(doc, "s", 0)
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	r, _ := SpriteRaster(doc, "s", 0)
	if !bytes.Equal(img.(*image.NRGBA).Pix, r.Data) {
		t.Fatal("png pixels differ from SpriteRaster")
	}
	if _, err := SpritePNG(doc, "s", 3); err == nil {
		t.Fatal("frame past the end must fail")
	}
	if SpriteDataURL(doc, "nope", 0) != "" {
		t.Fatal("a missing sprite has no data URL")
	}
}
