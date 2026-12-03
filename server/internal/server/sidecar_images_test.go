package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

func TestSidecarImagesDecodeEveryEmbeddedFormat(t *testing.T) {
	doc := fixtureDoc(t, "wasm-images.paprika.json")
	s, err := buildSidecarScene(doc, "board", nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.list.Images) != 5 {
		t.Fatalf("want 5 distinct pictures, got %d", len(s.list.Images))
	}
	for i, img := range sidecarImages(s.doc, s.list.Images) {
		if img.Width == 0 || img.Height == 0 || len(img.Rgba) != int(img.Width*img.Height*4) {
			t.Fatalf("picture %d (%s) not decoded: %dx%d, %d bytes", i, s.list.Images[i][:24], img.Width, img.Height, len(img.Rgba))
		}
	}
	if notes := s.notes(); len(notes) != 0 {
		t.Fatalf("notes %v", notes)
	}
}

func TestSidecarImagesLeaveABrokenPictureEmptyAndSaySo(t *testing.T) {
	doc := fixtureDoc(t, "wasm-images.paprika.json")
	core.GetNode(doc, "small").Set("src", "data:image/png;base64,iVBORw0KGgo=")
	s, err := buildSidecarScene(doc, "board", nil)
	if err != nil {
		t.Fatal(err)
	}
	empty := 0
	for _, img := range sidecarImages(s.doc, s.list.Images) {
		if len(img.Rgba) == 0 {
			empty++
		}
	}
	notes := s.notes()
	if empty != 1 || len(notes) != 1 || !strings.Contains(notes[0], "image-decode: small") {
		t.Fatalf("empty %d notes %v", empty, notes)
	}
}
