package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"image/png"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type spriteCaptureShot struct {
	lastDoc *core.Document
	png     []byte
}

func (s *spriteCaptureShot) Screenshot(_ context.Context, d *core.Document, _ string, _ float64) ([]byte, int, int, error) {
	return s.ScreenshotMode(context.Background(), d, "", 1, "")
}

func (s *spriteCaptureShot) ScreenshotMode(_ context.Context, d *core.Document, rootID string, _ float64, _ string) ([]byte, int, int, error) {
	s.lastDoc = d
	if rootID != "" {
		if n := core.GetNode(d, rootID); n != nil && n.Str("type") == "sprite" {
			data, err := core.SpritePNG(d, rootID, 0)
			if err != nil {
				return nil, 0, 0, err
			}
			img, err := png.Decode(bytes.NewReader(data))
			if err != nil {
				return nil, 0, 0, err
			}
			return data, img.Bounds().Dx(), img.Bounds().Dy(), nil
		}
	}
	return s.png, 2, 2, nil
}

func TestPreviewAnimationAndDiagnostics(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m,
		"name", "Runner",
		"frames", 3.0,
		"tags", []any{
			obj("name", "walk", "from", 0.0, "to", 2.0, "direction", "pingpong"),
			obj("name", "stop", "from", 1.0, "to", 2.0, "direction", "forward", "repeat", 1.0),
		},
	)
	id := sc.Str("spriteId")
	base := sc.Strings("layerIds")[0]
	// Paint frame 0 and frame 1 identically, frame 2 differently -> step 1 (0->1) is a static transition.
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 0.0, "points", []any{[]any{0.0, 0.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 1.0, "points", []any{[]any{0.0, 0.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 2.0, "points", []any{[]any{3.0, 0.0, 2.0}}))

	r, text := callTool(t, m, "export_sprite", obj("id", id, "format", "filmstrip", "audit", true, "tag", "walk", "onion", true))
	if r == nil {
		t.Fatal(text)
	}
	got := r.Obj("structuredContent")
	if got.Num("frameCount") != 4 || got.Num("totalDurationMs") != 400 || got.Num("fps") != 10 || !got.Bool("loop") {
		t.Fatalf("unexpected structuredContent: %v", got)
	}
	if len(got.Arr("sequence")) != 4 {
		t.Fatalf("expected 4 sequence indices, got %v", got.Arr("sequence"))
	}
	if len(got.Arr("staticTransitions")) != 1 {
		t.Fatalf("expected 1 static transition (0->1), got %v", got.Arr("staticTransitions"))
	}
	if len(got.Arr("clippedEdges")) != 3 {
		t.Fatalf("expected clipped edges on frames 0, 1 and 2, got %v", got.Arr("clippedEdges"))
	}
	if got.Obj("pivotDrift") == nil || got.Obj("pivotDrift").Num("baseYRange") != 0 || got.Obj("pivotDrift").Num("maxCenterStep") != 3 {
		t.Fatalf("unexpected pivotDrift: %v", got.Obj("pivotDrift"))
	}
	if got.Obj("areaStability") == nil || got.Obj("areaStability").Num("areaRatio") != 1 {
		t.Fatalf("unexpected areaStability: %v", got.Obj("areaStability"))
	}
	if got.Obj("paletteFlicker") == nil || got.Obj("paletteFlicker").Num("oscillatingPixels") != 0 || got.Obj("paletteFlicker").Num("singleFrameColorCount") != 1 {
		t.Fatalf("unexpected paletteFlicker: %v", got.Obj("paletteFlicker"))
	}
	if seam := got.Obj("loopSeam"); seam == nil || seam.Num("fromFrame") != 1 || seam.Num("toFrame") != 0 || seam.Num("changedPixels") != 0 {
		t.Fatalf("unexpected loopSeam: %v", seam)
	}
	if got.Obj("onion") == nil || got.Obj("onion").Num("before") != 1 {
		t.Fatalf("expected onion summary, got %v", got)
	}
	if !strings.Contains(text, "filmstrip: 4 frame(s)") || !strings.Contains(text, "1 static transition(s)") || !strings.Contains(text, "3 clipped frame(s)") {
		t.Fatalf("unexpected text summary: %q", text)
	}
	// First content item must be a valid PNG image.
	imgItem := r.Arr("content")[0].(*jsonv.Object)
	if imgItem.Str("type") != "image" || imgItem.Str("mimeType") != "image/png" {
		t.Fatalf("expected inline PNG, got %v", imgItem)
	}
	raw, err := base64.StdEncoding.DecodeString(imgItem.Str("data"))
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if decoded.Bounds().Dx() != int(got.Num("width")) || decoded.Bounds().Dy() != int(got.Num("height")) {
		t.Fatalf("PNG dimensions %v != %vx%v", decoded.Bounds(), got.Num("width"), got.Num("height"))
	}

	// Verify one-shot tag repeat=1 sets loop=false and path writes filmstrip to disk.
	r2, text2 := callTool(t, m, "export_sprite", obj("id", id, "audit", true, "tag", "stop", "path", "anim/stop.png"))
	if r2 == nil {
		t.Fatal(text2)
	}
	got2 := r2.Obj("structuredContent")
	if got2.Bool("loop") || got2.Num("repeat") != 1 || got2.Str("path") == "" {
		t.Fatalf("stop tag preview %v", got2)
	}
	if seam2, ok := got2.Get("loopSeam"); !ok || seam2 != nil {
		t.Fatalf("expected nil loopSeam for one-shot tag, got %v", seam2)
	}
}

func TestExportSpriteGodotAndFilmstripMCP(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m,
		"name", "Slime",
		"frames", 2.0,
		"tags", []any{obj("name", "hop", "from", 0.0, "to", 1.0, "direction", "forward", "repeat", 1.0)},
	)
	id := sc.Str("spriteId")
	callTool(t, m, "paint_pixels", obj("id", sc.Strings("layerIds")[0], "frame", 0.0, "points", []any{[]any{0.0, 0.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", sc.Strings("layerIds")[0], "frame", 1.0, "points", []any{[]any{1.0, 0.0, 2.0}}))

	r, text := callTool(t, m, "export_sprite", obj("id", id, "format", "sheet", "json", "godot", "scale", 2.0))
	if r == nil {
		t.Fatal(text)
	}
	if !strings.Contains(text, `[gd_resource type="SpriteFrames"`) || !strings.Contains(text, `"loop": false`) {
		t.Fatalf("expected inline .tres in export_sprite, got %q", text)
	}

	r2, text2 := callTool(t, m, "export_sprite", obj("id", id, "format", "filmstrip", "scale", 4.0, "onion", obj("before", 1.0, "after", 1.0)))
	if r2 == nil {
		t.Fatal(text2)
	}
	if r2.Obj("structuredContent").Str("format") != "filmstrip" || r2.Obj("structuredContent").Num("frames") != 2 {
		t.Fatalf("filmstrip result %v", r2.Obj("structuredContent"))
	}
}

func TestRenderScreenshotOnionSkin(t *testing.T) {
	s, _ := openTemp(t)
	shot := &spriteCaptureShot{}
	m := NewMCP(s, "agent:test", shot)
	sc := newSprite(t, m, "frames", 3.0)
	id := sc.Str("spriteId")
	base := sc.Strings("layerIds")[0]
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 0.0, "points", []any{[]any{0.0, 0.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 1.0, "points", []any{[]any{1.0, 0.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", base, "frame", 2.0, "points", []any{[]any{2.0, 0.0, 2.0}}))

	r, text := callTool(t, m, "render_screenshot", obj("rootId", id, "frame", 1.0, "onion", obj("before", 1.0, "after", 1.0, "opacity", 0.5, "tint", true)))
	if r == nil {
		t.Fatal(text)
	}
	if !strings.Contains(text, "onion skin") {
		t.Fatalf("expected onion skin note in summary, got %q", text)
	}
	if r.Obj("structuredContent").Obj("onion") == nil {
		t.Fatalf("expected onion in structuredContent: %v", r.Obj("structuredContent"))
	}
	// Verify the shot received the onion-composited raster (ghosts at x=0 and x=2, active pixel at x=1).
	imgItem := r.Arr("content")[0].(*jsonv.Object)
	raw, _ := base64.StdEncoding.DecodeString(imgItem.Str("data"))
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, a0 := img.At(0, 0).RGBA(); a0 == 0 {
		t.Fatal("expected previous frame ghost pixel at (0,0)")
	}
	if _, _, _, a1 := img.At(1, 0).RGBA(); a1 != 0xffff {
		t.Fatal("expected current frame opaque pixel at (1,0)")
	}
	if _, _, _, a2 := img.At(2, 0).RGBA(); a2 == 0 {
		t.Fatal("expected next frame ghost pixel at (2,0)")
	}
}

func TestReframeSpriteMCP(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m, "name", "Knight", "gridWidth", 4.0, "gridHeight", 4.0, "frames", 2.0)
	id := sc.Str("spriteId")
	layerID := sc.Strings("layerIds")[0]
	callTool(t, m, "paint_pixels", obj("id", layerID, "frame", 0.0, "points", []any{[]any{0.0, 3.0, 1.0}, []any{3.0, 3.0, 2.0}}))
	callTool(t, m, "set_rig", obj(
		"id", id,
		"bones", []any{obj("id", "root", "name", "Root", "parentId", nil, "x", 2.0, "y", 2.0, "rotation", 0.0, "length", 2.0)},
		"bindings", obj(layerID, "root"),
	))
	callTool(t, m, "pose_rig", obj("id", id, "poses", obj("1", obj("root", obj("dx", 1.0))), "linkCelsFrom", 0.0))

	// Expand 1.5x anchored at bottom -> 6x6, offset (1, 2), root bone shifts to (3, 4)
	r, text := callTool(t, m, "reframe_sprite", obj("id", id, "scale", 1.5, "anchor", "bottom"))
	if r == nil {
		t.Fatal(text)
	}
	got := r.Obj("structuredContent")
	if got.Num("newWidth") != 6 || got.Num("newHeight") != 6 || got.Num("offsetX") != 1 || got.Num("offsetY") != 2 {
		t.Fatalf("unexpected reframe result: %v", got)
	}
	if len(got.Strings("shiftedRootBones")) != 1 || got.Strings("shiftedRootBones")[0] != "root" {
		t.Fatalf("expected root bone shifted, got %v", got.Strings("shiftedRootBones"))
	}
	rigRes, _ := callTool(t, m, "get_rig", obj("id", id))
	rootBone := rigRes.Obj("structuredContent").Arr("bones")[0].(*jsonv.Object)
	if rootBone.Num("x") != 3 || rootBone.Num("y") != 4 {
		t.Fatalf("expected root bone at (3,4), got (%v,%v)", rootBone.Num("x"), rootBone.Num("y"))
	}

	// Refusing silent crop unless allowCrop: true
	if bad, msg := callTool(t, m, "reframe_sprite", obj("id", id, "gridWidth", 3.0, "gridHeight", 3.0, "anchor", "top-left")); bad != nil || !strings.Contains(msg, "allowCrop: true") {
		t.Fatalf("expected crop refusal, got res=%v msg=%q", bad, msg)
	}

	// Allow crop succeeds and reports croppedPixels
	rCrop, msgCrop := callTool(t, m, "reframe_sprite", obj("id", id, "gridWidth", 3.0, "gridHeight", 3.0, "anchor", "top-left", "allowCrop", true))
	if rCrop == nil {
		t.Fatal(msgCrop)
	}
	if rCrop.Obj("structuredContent").Num("croppedPixels") != 2 {
		t.Fatalf("expected 2 cropped pixels, got %v", rCrop.Obj("structuredContent"))
	}
}
