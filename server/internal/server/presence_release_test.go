package server

import (
	"strings"
	"testing"
)

func TestReleaseNodesClearsPresenceAtOnce(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	var msgs []string
	stop := s.Presence.OnPresence(func(p Presence) { msgs = append(msgs, p.Message()) })
	defer stop()
	if out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{obj("type", "rect", "id", "r", "width", 10.0, "height", 10.0)})); isErr {
		t.Fatal(out)
	}
	if got := s.Presence.Recent(); len(got) != 1 || len(got[0].Nodes) != 1 || got[0].Nodes[0] != "r" {
		t.Fatalf("presence after a write: %+v", got)
	}
	res := m.CallTool(t.Context(), "release_nodes", obj(), true)
	if res.Bool("isError") || !res.Obj("structuredContent").Bool("released") {
		t.Fatalf("release: %v", res)
	}
	if got := s.Presence.Recent(); len(got) != 0 {
		t.Fatalf("presence after release: %+v", got)
	}
	last := msgs[len(msgs)-1]
	if !strings.Contains(last, `"released":true`) || !strings.Contains(last, `"nodes":[]`) {
		t.Fatalf("release message: %s", last)
	}
	again := m.CallTool(t.Context(), "release_nodes", obj(), true)
	if again.Obj("structuredContent").Bool("released") {
		t.Fatal("a second release still found a presence")
	}
	if len(s.Presence.Recent()) != 0 {
		t.Fatal("release_nodes reported a presence of its own")
	}
	callText(t, m, "get_nodes", obj("ids", []any{"r"}))
	if got := s.Presence.Recent(); len(got) != 1 {
		t.Fatalf("the next call does not show the agent again: %+v", got)
	}
}
