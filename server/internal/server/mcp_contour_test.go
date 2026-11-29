package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestCreateNodesShapeWithChildrenBecomesFrame(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	out := structured(t, m, "create_nodes", obj("nodes", []any{
		obj("type", "frame", "id", "board", "width", 400.0, "height", 300.0, "children", []any{
			obj("type", "ellipse", "width", 160.0, "height", 80.0, "fill", "#224488", "children", []any{
				obj("type", "text", "id", "label", "text", "Novo", "x", 40.0, "y", 30.0),
			}),
			obj("type", "rect", "id", "plain", "width", 40.0, "height", 40.0),
		}),
	}))
	conv := out.Arr("converted")
	if len(conv) != 1 {
		t.Fatalf("converted: %s", jsonv.Stringify(out, ""))
	}
	c := conv[0].(*jsonv.Object)
	id := c.Str("id")
	if c.Str("from") != "ellipse" || c.Str("contour") != "ellipse" || id == "" || id == "label" || id == "board" {
		t.Fatalf("converted entry: %s", jsonv.Stringify(c, ""))
	}
	warned := false
	for _, w := range out.Arr("warnings") {
		if ws, _ := w.(string); strings.Contains(ws, `created as a frame with contour "ellipse"`) {
			warned = true
		}
	}
	if !warned {
		t.Fatalf("warnings: %s", jsonv.Stringify(out.Arr("warnings"), ""))
	}
	got := structured(t, m, "get_nodes", obj("ids", []any{id}))
	if jsonv.Stringify(got, "") == "" || !strings.Contains(jsonv.Stringify(got, ""), `"contour":"ellipse"`) {
		t.Fatalf("node: %s", jsonv.Stringify(got, ""))
	}
}
