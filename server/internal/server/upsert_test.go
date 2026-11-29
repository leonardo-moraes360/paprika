package server

import (
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestCreateNodesUpsertKeepsTheFrame(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	draw := func(extra ...any) *jsonv.Object {
		t.Helper()
		args := obj(append([]any{"nodes", []any{
			obj("type", "frame", "id", "card", "name", "Card", "width", 200.0, "height", 120.0, "fill", "#ffffff", "children", []any{
				obj("type", "text", "id", "title", "text", "Hello", "color", "#111111"),
				obj("type", "rect", "id", "badge", "width", 20.0, "height", 20.0, "fill", "#c43d27"),
			}),
		}}, extra...)...)
		res := m.CallTool(t.Context(), "create_nodes", args, true)
		if res.Bool("isError") {
			t.Fatal(jsonv.Stringify(res, ""))
		}
		return res.Obj("structuredContent")
	}
	draw()
	if _, isErr := callText(t, m, "create_nodes", obj("nodes", []any{obj("type", "rect", "id", "card")})); !isErr {
		t.Fatal("a plain create over an existing id must still fail")
	}
	callText(t, m, "update_nodes", obj("updates", []any{obj("id", "badge", "props", obj("visible", false))}))
	before := s.Doc()
	x := core.GetNode(before, "card").Num("x")

	out := draw("upsert", true)
	if got := out.Strings("updated"); len(got) != 3 {
		t.Fatalf("updated: %v", got)
	}
	doc := s.Doc()
	if core.GetNode(doc, "card").Num("x") != x || len(core.GetNode(doc, "card").Strings("children")) != 2 {
		t.Fatalf("the frame moved or lost children: %s", jsonv.Stringify(core.GetNode(doc, "card"), ""))
	}
	if core.GetNode(doc, "badge").Bool("visible") {
		t.Fatal("upsert reset a field the call did not give")
	}

	res := m.CallTool(t.Context(), "create_nodes", obj("upsert", true, "prune", true, "nodes", []any{
		obj("type", "frame", "id", "card", "children", []any{
			obj("type", "text", "id", "title", "text", "Hi again"),
			obj("type", "ellipse", "id", "dot", "width", 8.0, "height", 8.0, "fill", "#111111"),
		}),
	}), true)
	if res.Bool("isError") {
		t.Fatal(jsonv.Stringify(res, ""))
	}
	sc := res.Obj("structuredContent")
	doc = s.Doc()
	if core.GetNode(doc, "title").Str("text") != "Hi again" || core.GetNode(doc, "badge") != nil || core.GetNode(doc, "dot") == nil {
		t.Fatalf("prune/upsert result: %s", jsonv.Stringify(core.GetNode(doc, "card"), ""))
	}
	if got := sc.Strings("deleted"); len(got) != 1 || got[0] != "badge" {
		t.Fatalf("deleted: %v", got)
	}
	if got := sc.Strings("ids"); len(got) != 1 || got[0] != "dot" {
		t.Fatalf("created: %s", jsonv.Stringify(sc, ""))
	}

	res = m.CallTool(t.Context(), "create_nodes", obj("upsert", true, "nodes", []any{
		obj("type", "frame", "id", "card", "children", []any{
			obj("type", "frame", "id", "row", "name", "Row", "children", []any{obj("type", "text", "id", "title")}),
		}),
	}), true)
	if res.Bool("isError") {
		t.Fatal(jsonv.Stringify(res, ""))
	}
	doc = s.Doc()
	if p, _ := core.GetNode(doc, "title").Get("parentId"); p != "row" {
		t.Fatalf("an existing node listed under a new frame did not move into it: parent %v", p)
	}

	if _, isErr := callText(t, m, "create_nodes", obj("upsert", true, "nodes", []any{obj("type", "rect", "id", "title")})); !isErr {
		t.Fatal("upsert changed a node's type")
	}
	if _, isErr := callText(t, m, "create_nodes", obj("prune", true, "nodes", []any{obj("type", "rect")})); !isErr {
		t.Fatal("prune without upsert accepted")
	}
	callText(t, m, "undo", obj())
	if p, _ := core.GetNode(s.Doc(), "title").Get("parentId"); p != "card" {
		t.Fatalf("one undo did not revert the whole upsert: parent %v", p)
	}
}
