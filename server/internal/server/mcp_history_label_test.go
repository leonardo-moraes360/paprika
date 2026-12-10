package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func lastHistoryLabel(t *testing.T, m *MCP) string {
	t.Helper()
	r, text := callTool(t, m, "get_history", obj("limit", 1.0))
	if r == nil {
		t.Fatal(text)
	}
	entries := r.Obj("structuredContent").Arr("entries")
	if len(entries) == 0 {
		t.Fatal("no history entry")
	}
	return entries[len(entries)-1].(*jsonv.Object).Str("label")
}

func TestHistoryLabelAndDeprecatedLabelAlias(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	rect := func(id string) []any { return []any{obj("type", "rect", "id", id, "x", 0.0, "y", 0.0)} }

	if r, text := callTool(t, m, "create_nodes", obj("nodes", rect("a"), "historyLabel", "draw a")); r == nil {
		t.Fatal(text)
	}
	if got := lastHistoryLabel(t, m); got != "draw a" {
		t.Errorf("historyLabel: got %q", got)
	}
	if r, text := callTool(t, m, "create_nodes", obj("nodes", rect("b"), "label", "draw b")); r == nil {
		t.Fatal(text)
	}
	if got := lastHistoryLabel(t, m); got != "draw b" {
		t.Errorf("label alias: got %q", got)
	}
	if r, text := callTool(t, m, "create_nodes", obj("nodes", rect("c"), "label", "x", "historyLabel", "y")); r != nil || !strings.Contains(text, `unknown argument "label"`) {
		t.Errorf("label and historyLabel together: %s", text)
	}

	shapes := []any{obj("id", "s1", "text", "Start"), obj("id", "s2", "text", "End")}
	edges := []any{obj("from", "s1", "to", "s2", "label", "yes")}
	r, text := callTool(t, m, "draw_diagram", obj("nodes", shapes, "edges", edges, "historyLabel", "flow"))
	if r == nil {
		t.Fatal(text)
	}
	if got := lastHistoryLabel(t, m); got != "flow" {
		t.Errorf("draw_diagram historyLabel: got %q", got)
	}
}
