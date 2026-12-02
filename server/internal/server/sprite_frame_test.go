package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

func TestMCPExportsTakeASpriteFrame(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	cel := func(v byte) any {
		return obj("x", 0.0, "y", 0.0, "w", 1.0, "h", 1.0, "data", core.EncodeCel([]byte{v}, 1))
	}
	sprite := obj("type", "sprite", "id", "hero", "name", "Hero", "width", 16.0, "height", 16.0, "gridWidth", 1.0, "gridHeight", 1.0,
		"palette", []any{obj("color", "#00000000"), obj("color", "#ff0000"), obj("color", "#0000ff")},
		"frames", []any{obj("duration", 100.0), obj("duration", 100.0)},
		"children", []any{obj("type", "sprite_layer", "id", "l", "cels", obj("0", cel(1), "1", cel(2)))})
	if out, isErr := callText(t, m, "apply_ops", obj("ops", []any{obj("op", "create", "node", sprite)})); isErr {
		t.Fatal(out)
	}
	doc := s.Doc()
	first := core.SpriteDataURL(doc, "hero", 0)
	second := core.SpriteDataURL(core.SpriteFrameDoc(doc, 1), "hero", 0)
	if first == second {
		t.Fatal("the two frames must differ")
	}
	for _, c := range []struct {
		frame any
		want  string
	}{{nil, first}, {0.0, first}, {1.0, second}, {7.0, second}} {
		args := obj("rootId", "hero", "format", "html")
		if c.frame != nil {
			args.Set("frame", c.frame)
		}
		out, isErr := callText(t, m, "export_code", args)
		if isErr || !strings.Contains(out, c.want) {
			t.Fatalf("export_code frame %v: %.200s", c.frame, out)
		}
	}
	svg, isErr := callText(t, m, "export_image", obj("rootId", "hero", "format", "svg", "frame", 1.0))
	if isErr || !strings.Contains(svg, second) {
		t.Fatalf("export_image svg frame 1: %.200s", svg)
	}
	if out, isErr := callText(t, m, "export_code", obj("rootId", "hero", "format", "html", "frame", -1.0)); !isErr {
		t.Fatalf("frame -1 must be refused: %.200s", out)
	}
}

func TestSpriteFrameQuery(t *testing.T) {
	for raw, want := range map[string]int{"": 0, "0": 0, "3": 3, "511": 511} {
		if got, ok := spriteFrameQuery(raw); !ok || got != want {
			t.Fatalf("%q: %d %v", raw, got, ok)
		}
	}
	for _, raw := range []string{"-1", "512", "1.5", "x"} {
		if _, ok := spriteFrameQuery(raw); ok {
			t.Fatalf("%q must be refused", raw)
		}
	}
}
