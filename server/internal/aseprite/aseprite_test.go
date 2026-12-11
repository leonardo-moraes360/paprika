package aseprite_test

import (
	"bytes"
	"reflect"
	"strings"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/aseprite"
	"github.com/paprikaoss/paprika/server/internal/aseprite/asetest"
)

func sample() *aseprite.File {
	return &aseprite.File{
		Width: 4, Height: 3, Depth: 8, TransparentIndex: 0,
		Palette: []aseprite.Color{{A: 0}, {R: 255, A: 255, Name: "red"}, {B: 255, A: 128}},
		Layers: []aseprite.Layer{
			{Name: "body", Visible: true, Opacity: 255},
			{Name: "group", Type: aseprite.LayerGroup, Visible: false, Opacity: 255},
			{Name: "hat", ChildLevel: 1, Visible: true, Opacity: 200, BlendMode: 1},
		},
		Frames: []aseprite.Frame{
			{Duration: 120, Cels: []aseprite.Cel{
				{Layer: 0, X: -1, Y: 1, W: 3, H: 2, Opacity: 255, Link: -1, Pixels: []byte{1, 1, 2, 0, 2, 1}},
				{Layer: 2, X: 2, Y: 0, W: 1, H: 1, Opacity: 255, ZIndex: -2, Link: -1, Pixels: []byte{2}},
			}},
			{Duration: 80, Cels: []aseprite.Cel{{Layer: 0, Opacity: 255, Link: 0}}},
		},
		Tags: []aseprite.Tag{{Name: "idle", From: 0, To: 1, Direction: "pingpong_reverse", Repeat: 2}},
	}
}

func TestDecodeRoundTrip(t *testing.T) {
	for _, o := range []asetest.Options{{}, {RawCels: true}, {Slices: 2}} {
		want := sample()
		got, err := aseprite.Decode(asetest.Encode(want, o))
		if err != nil {
			t.Fatal(err)
		}
		want.Slices = o.Slices
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("%+v\ngot  %+v\nwant %+v", o, got, want)
		}
	}
}

func TestDecodeOldPaletteAndRGBA(t *testing.T) {
	f := sample()
	f.Palette = []aseprite.Color{{R: 1, G: 2, B: 3, A: 255}, {R: 4, G: 5, B: 6, A: 255}}
	got, err := aseprite.Decode(asetest.Encode(f, asetest.Options{OldPalette: true}))
	if err != nil || !reflect.DeepEqual(got.Palette, f.Palette) {
		t.Fatalf("old palette %v %+v", err, got)
	}
	rgba := &aseprite.File{Width: 1, Height: 1, Depth: 32, Layers: []aseprite.Layer{{Name: "l", Visible: true, Opacity: 255}},
		Frames: []aseprite.Frame{{Duration: 100, Cels: []aseprite.Cel{{W: 1, H: 1, Opacity: 255, Link: -1, Pixels: []byte{9, 8, 7, 6}}}}}}
	got, err = aseprite.Decode(asetest.Encode(rgba, asetest.Options{}))
	if err != nil || !bytes.Equal(got.Frames[0].Cels[0].Pixels, []byte{9, 8, 7, 6}) || got.BytesPerPixel() != 4 {
		t.Fatalf("rgba %v %+v", err, got)
	}
}

func TestDecodeRejects(t *testing.T) {
	good := asetest.Encode(sample(), asetest.Options{})
	badDepth := bytes.Clone(good)
	badDepth[12] = 24
	badLink := sample()
	badLink.Frames[1].Cels[0].Link = 5
	badLayer := sample()
	badLayer.Frames[0].Cels[0].Layer = 9
	for _, c := range []struct {
		data []byte
		want string
	}{
		{[]byte("\x89PNG\r\n"), "not an Aseprite file"},
		{badDepth, "unsupported color depth 24"},
		{good[:140], "frame 0"},
		{asetest.Encode(badLink, asetest.Options{}), "points to frame 5"},
		{asetest.Encode(badLayer, asetest.Options{}), "points to layer 9"},
	} {
		if _, err := aseprite.Decode(c.data); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("err=%v want %q", err, c.want)
		}
	}
	if !aseprite.IsAseprite(good) || aseprite.IsAseprite([]byte("GIF89a")) {
		t.Fatal("IsAseprite")
	}
}

func TestDecodeRejectsFrameCountAndCelBudgetBombs(t *testing.T) {
	good := asetest.Encode(sample(), asetest.Options{})
	manyFrames := bytes.Clone(good)
	// Frames u16 is at offset 6..8 little-endian: set to 5000 (> maxFrames 4096)
	manyFrames[6] = 0x88
	manyFrames[7] = 0x13
	if _, err := aseprite.Decode(manyFrames); err == nil || !strings.Contains(err.Error(), "too many frames") {
		t.Fatalf("many frames: got %v", err)
	}
	// Aggregate cel budget (> 128 MiB across 3 frames of 4096x3072 RGBA = 48 MiB each -> 144 MiB)
	bigPixels := make([]byte, 4096*3072*4)
	bomb := &aseprite.File{
		Width: 4096, Height: 3072, Depth: 32,
		Layers: []aseprite.Layer{{Name: "l", Visible: true, Opacity: 255}},
		Frames: []aseprite.Frame{
			{Duration: 100, Cels: []aseprite.Cel{{W: 4096, H: 3072, Opacity: 255, Link: -1, Pixels: bigPixels}}},
			{Duration: 100, Cels: []aseprite.Cel{{W: 4096, H: 3072, Opacity: 255, Link: -1, Pixels: bigPixels}}},
			{Duration: 100, Cels: []aseprite.Cel{{W: 4096, H: 3072, Opacity: 255, Link: -1, Pixels: bigPixels}}},
		},
	}
	encoded := asetest.Encode(bomb, asetest.Options{})
	bigPixels = nil
	bomb = nil
	if _, err := aseprite.Decode(encoded); err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("aggregate cel bomb: got %v", err)
	}
}
