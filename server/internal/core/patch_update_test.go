package core

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func patchStart(t *testing.T) *Document {
	t.Helper()
	ops, err := jsonv.Parse([]byte(`[{"op":"create","node":{"type":"frame","id":"f","width":200,"height":100,"layout":{"mode":"row","gap":8,"align":"start"},"stroke":{"color":"#000000","width":1},"filter":{"blur":2,"saturate":1.5}}}]`))
	if err != nil {
		t.Fatal(err)
	}
	r, err := ApplyOps(CreateDocument("t", "d"), ops.([]any))
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

func patchApply(t *testing.T, doc *Document, ops string) (*ApplyResult, error) {
	t.Helper()
	v, err := jsonv.Parse([]byte(ops))
	if err != nil {
		t.Fatal(err)
	}
	return ApplyOps(doc, v.([]any))
}

func TestUpdatePatchKeysKeepSiblings(t *testing.T) {
	agent, err := patchApply(t, patchStart(t), `[{"op":"update","id":"f","props":{"layout":{"mode":"row","gap":24,"align":"start"}}}]`)
	if err != nil {
		t.Fatal(err)
	}
	r, err := patchApply(t, agent.Doc, `[{"op":"update","id":"f","props":{"layout.align":"center","stroke.width":2}}]`)
	if err != nil {
		t.Fatal(err)
	}
	f := GetNode(r.Doc, "f")
	if l := f.Obj("layout"); l.Num("gap") != 24 || l.Str("align") != "center" || f.Obj("stroke").Num("width") != 2 {
		t.Fatalf("node %s", jsonv.Stringify(f, ""))
	}
	if got := jsonv.Stringify(r.Inverse, ""); got != `[{"op":"update","id":"f","props":{"layout.align":"start","stroke.width":1}}]` {
		t.Fatalf("inverse %s", got)
	}
}

func TestUpdatePatchKeysDeleteAndCreate(t *testing.T) {
	r, err := patchApply(t, patchStart(t), `[{"op":"update","id":"f","props":{"filter.saturate":null,"outline.color":"#ff0000","outline.width":2}}]`)
	if err != nil {
		t.Fatal(err)
	}
	f := GetNode(r.Doc, "f")
	if jsonv.Stringify(f.Obj("filter"), "") != `{"blur":2}` || f.Obj("outline").Str("color") != "#ff0000" {
		t.Fatalf("node %s", jsonv.Stringify(f, ""))
	}
	if got := jsonv.Stringify(r.Inverse, ""); got != `[{"op":"update","id":"f","props":{"outline":null,"filter.saturate":1.5}}]` {
		t.Fatalf("inverse %s", got)
	}
	back, err := ApplyOps(r.Doc, r.Inverse)
	if err != nil {
		t.Fatal(err)
	}
	if b := GetNode(back.Doc, "f"); b.Obj("filter").Num("saturate") != 1.5 || b.Has("outline") {
		t.Fatalf("undo %s", jsonv.Stringify(b, ""))
	}
}

func TestUpdatePatchKeysRefused(t *testing.T) {
	for props, want := range map[string]string{
		`{"layout.padding.top":4}`:                    "one level deep",
		`{"width.x":4}`:                               "not an object",
		`{"layout":{"mode":"column"},"layout.gap":4}`: "same update",
		`{"nope.x":4}`:                                "unknown field",
		`{"layout.mode":"diagonal"}`:                  "invalid update",
	} {
		_, err := patchApply(t, patchStart(t), `[{"op":"update","id":"f","props":`+props+`}]`)
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: %v, want %q", props, err, want)
		}
	}
}
