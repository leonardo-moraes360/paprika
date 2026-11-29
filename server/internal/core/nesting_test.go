package core

import (
	"fmt"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func nestedChain(prefix string, n int) string {
	node := fmt.Sprintf(`{"type":"frame","id":"%s%d","width":10,"height":10}`, prefix, n)
	for i := n - 1; i >= 1; i-- {
		node = fmt.Sprintf(`{"type":"frame","id":"%s%d","width":10,"height":10,"children":[%s]}`, prefix, i, node)
	}
	return node
}

func parseOps(t *testing.T, s string) []any {
	t.Helper()
	v, err := jsonv.Parse([]byte(s))
	if err != nil {
		t.Fatal(err)
	}
	return v.([]any)
}

func TestScopedNestingCheckRejectsWhatTheFullPassRejects(t *testing.T) {
	seed := `[
	{"op":"add_page","id":"pg","name":"P"},
	{"op":"create","parentId":"pg","node":` + nestedChain("a", 40) + `},
	{"op":"create","parentId":"pg","node":` + nestedChain("b", 20) + `},
	{"op":"create","parentId":"pg","node":{"type":"rect","id":"k","width":9,"height":9}}
	]`
	steps := []struct {
		ops    string
		reject bool
	}{
		{`[{"op":"move","id":"b1","parentId":"a40"}]`, false},
		{`[{"op":"move","id":"b1","parentId":"a40"},{"op":"create","parentId":"b20","node":{"type":"frame","id":"x1","children":[{"type":"frame","id":"x2","children":[{"type":"frame","id":"x3","children":[{"type":"frame","id":"x4"}]}]}]}}]`, true},
		{`[{"op":"move","id":"b2","parentId":"a40"}]`, false},
		{`[{"op":"create","parentId":"a40","node":` + nestedChain("c", 24) + `}]`, true},
		{`[{"op":"create","parentId":"a40","node":` + nestedChain("c", 23) + `}]`, false},
	}
	for i, st := range steps {
		ops := parseOps(t, st.ops)
		seedDoc := cowSeedDoc(t, seed)
		fast, slow := NewHistory(seedDoc), NewHistory(seedDoc)
		slow.legacy = true
		warm := parseOps(t, `[{"op":"update","id":"k","props":{"opacity":0.5}}]`)
		if _, err := fast.Apply(warm, "a", "l"); err != nil {
			t.Fatal(err)
		}
		slow.settled = false
		if _, err := slow.Apply(warm, "a", "l"); err != nil {
			t.Fatal(err)
		}
		_, fe := fast.Apply(ops, "a", "l")
		slow.settled = false
		_, se := slow.Apply(ops, "a", "l")
		if (fe != nil) != st.reject || (se != nil) != st.reject {
			t.Fatalf("step %d: reject=%v, got fast %v slow %v", i, st.reject, fe, se)
		}
		if st.reject {
			if fe.Error() != se.Error() {
				t.Fatalf("step %d: error differs: fast %q slow %q", i, fe, se)
			}
			if !strings.Contains(fe.Error(), "the limit is 64 levels") {
				t.Fatalf("step %d: unexpected message %q", i, fe)
			}
		}
	}
}

func TestNestingAllowsWritesOnADocumentAlreadyPastTheLimit(t *testing.T) {
	deep := cowSeedDoc(t, `[]`)
	r, err := ApplyOps(deep, parseOps(t, `[{"op":"create","node":`+nestedChain("d", 64)+`}]`))
	if err != nil {
		t.Fatal(err)
	}
	legacy := r.Doc
	extra := GetNode(legacy, "d64")
	extra.Set("children", []any{"d65"})
	child := jsonv.Clone(GetNode(legacy, "d64")).(*jsonv.Object)
	child.Set("id", "d65")
	child.Set("parentId", "d64")
	child.Set("children", []any{})
	Nodes(legacy).Set("d65", child)
	if _, err := ApplyOps(legacy, parseOps(t, `[{"op":"update","id":"d65","props":{"name":"old"}}]`)); err != nil {
		t.Fatalf("a write that does not deepen a legacy document must pass: %v", err)
	}
	if _, err := ApplyOps(legacy, parseOps(t, `[{"op":"create","parentId":"d65","node":{"type":"rect","id":"r"}}]`)); err == nil {
		t.Fatal("a write that deepens a legacy document past the limit must fail")
	}
}
