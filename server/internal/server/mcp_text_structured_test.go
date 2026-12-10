package server

import (
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestJSONToolsTextIsStructuredContent(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	createRect(t, s, "a")
	for _, c := range []struct {
		tool string
		args *jsonv.Object
		key  string
	}{
		{"get_nodes", obj("ids", []any{"a"}), "nodes"},
		{"get_nodes", obj("ids", []any{"a", "gone"}), "missing"},
		{"get_history", obj(), "entries"},
		{"list_workspace_ops", obj(), "entries"},
	} {
		r, text := callTool(t, m, c.tool, c.args)
		if r == nil {
			t.Fatalf("%s: %s", c.tool, text)
		}
		parsed, err := jsonv.Parse([]byte(text))
		if err != nil {
			t.Fatalf("%s: text is not JSON: %v", c.tool, err)
		}
		o, ok := parsed.(*jsonv.Object)
		if !ok || !o.Has(c.key) {
			t.Fatalf("%s: text is not an object with %q: %s", c.tool, c.key, text)
		}
		if got, want := jsonv.Stringify(o, ""), jsonv.Stringify(r.Obj("structuredContent"), ""); got != want {
			t.Errorf("%s: text %s, structuredContent %s", c.tool, got, want)
		}
	}
}
