package server

import (
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestGetBoundsPainted(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	if out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{
		obj("type", "frame", "id", "tile", "name", "Tile", "width", 200.0, "height", 200.0, "fill", "#ffffff", "children", []any{
			obj("type", "group", "id", "sym", "name", "Symbol", "children", []any{
				obj("type", "path", "id", "glyph", "name", "Glyph", "x", 50.0, "y", 50.0, "width", 100.0, "height", 100.0, "viewBox", []any{0.0, 0.0, 50.0, 50.0},
					"d", "M15 15 L35 15 L35 35 L15 35 Z", "fill", "#c43d27", "stroke", obj("color", "#111111", "width", 2.0)),
			}),
			obj("type", "rect", "id", "edge", "name", "Edge", "x", 10.0, "y", 10.0, "width", 20.0, "height", 20.0, "fill", "#111111", "stroke", obj("color", "#111111", "width", 3.0, "position", "outside")),
			obj("type", "rect", "id", "ghost", "name", "Ghost", "x", 180.0, "y", 180.0, "width", 10.0, "height", 10.0, "fill", "#111111", "visible", false),
		}),
		obj("type", "frame", "id", "win", "name", "Win", "x", 300.0, "width", 50.0, "height", 50.0, "clip", true, "children", []any{
			obj("type", "rect", "id", "big", "name", "Big", "x", 20.0, "y", 20.0, "width", 100.0, "height", 100.0, "fill", "#111111"),
		}),
	})); isErr {
		t.Fatal(out)
	}
	res := m.CallTool(t.Context(), "get_bounds", obj("ids", []any{"glyph", "sym", "edge", "tile", "win", "ghost"}, "painted", true), true)
	if res.Bool("isError") {
		t.Fatal(jsonv.Stringify(res, ""))
	}
	p := res.Obj("structuredContent").Obj("painted")
	box := func(id string) [4]float64 {
		b := p.Obj(id)
		if b == nil {
			return [4]float64{-1, -1, -1, -1}
		}
		return [4]float64{b.Num("x"), b.Num("y"), b.Num("width"), b.Num("height")}
	}
	want := map[string][4]float64{
		"glyph": {78, 78, 44, 44},
		"sym":   {78, 78, 44, 44},
		"edge":  {7, 7, 26, 26},
		"tile":  {0, 0, 200, 200},
		"win":   {320, 20, 30, 30},
	}
	for id, w := range want {
		if got := box(id); got != w {
			t.Fatalf("%s: got %v, want %v (%s)", id, got, w, jsonv.Stringify(p, ""))
		}
	}
	if p.Has("ghost") {
		t.Fatalf("hidden node painted: %s", jsonv.Stringify(p, ""))
	}
	plain := m.CallTool(t.Context(), "get_bounds", obj("ids", []any{"glyph"}), true)
	if plain.Obj("structuredContent").Has("painted") {
		t.Fatal("painted without the flag")
	}
}
