package team

import (
	"encoding/json"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestStateDocAndViewOfHardening(t *testing.T) {
	// Non-object entry in nodes map must not panic.
	doc, err := stateDoc(json.RawMessage(`{"nodes":{"bad":"not-an-object","ok":{"type":"rect","width":10,"height":10}},"rootIds":["bad","ok"]}`))
	if err != nil {
		t.Fatal(err)
	}
	v := viewOf(doc)
	if v.nodes["ok"] == nil {
		t.Fatal("expected valid node ok to survive")
	}

	// Cyclic children in viewOf must terminate without stack overflow.
	cyc := core.CreateDocument("Cyc", "d")
	a := jsonv.NewObject("id", "a", "type", "frame", "children", []any{"b"})
	b := jsonv.NewObject("id", "b", "type", "frame", "children", []any{"a"})
	core.Nodes(cyc).Set("a", a)
	core.Nodes(cyc).Set("b", b)
	cyc.Set("rootIds", []any{"a"})
	vc := viewOf(cyc)
	if len(vc.order) != 2 {
		t.Fatalf("expected 2 visited nodes, got %d", len(vc.order))
	}
}
