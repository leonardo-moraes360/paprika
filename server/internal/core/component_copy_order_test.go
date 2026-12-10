package core

import (
	"slices"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const copyOrderDoc = `[{"op":"create","node":{"type":"frame","id":"btn","component":true,"width":120,"height":40,
	"componentProps":[{"name":"label","type":"text","default":"OK"}],
	"children":[
		{"type":"text","id":"lbl","text":"OK","bind":{"text":"label"}},
		{"type":"frame","id":"icon","slot":"icon","width":16,"height":16}
	]}},
	{"op":"create","node":{"type":"frame","id":"box","x":300,"width":40,"height":40,"children":[
		{"type":"frame","id":"inner","component":true,"width":20,"height":20,"componentProps":[{"name":"tone","type":"text","default":"a"}]}
	]}},
	{"op":"create","node":{"type":"frame","id":"i1","instanceOf":"btn","x":0,"y":100,"slots":{"icon":["box"]}}},
	{"op":"create","node":{"type":"frame","id":"i2","instanceOf":"btn","x":0,"y":200}}]`

func TestMasterEditKeepsCopyOrder(t *testing.T) {
	doc := mustOps(t, copyOrderDoc)
	before := Nodes(doc).Keys()
	v, _ := jsonv.Parse([]byte(`[{"op":"update","id":"lbl","props":{"opacity":0.5}}]`))
	r, err := ApplyOps(doc, v.([]any))
	if err != nil {
		t.Fatal(err)
	}
	if after := Nodes(r.Doc).Keys(); !slices.Equal(before, after) {
		t.Fatalf("a master edit moved the copies in the node map\nbefore %v\nafter  %v", before, after)
	}
	if o := GetNode(r.Doc, CopyID("i2", "lbl")).Num("opacity"); o != 0.5 {
		t.Fatalf("copy opacity = %v, want 0.5", o)
	}
}

func TestCopyOfAComponentInSlotContentHasNoComponentProps(t *testing.T) {
	doc := mustOps(t, copyOrderDoc)
	for _, k := range Nodes(doc).Keys() {
		n := GetNode(doc, k)
		if n.Has("sourceId") && n.Has("componentProps") {
			t.Fatalf("copy %q kept componentProps: %s", k, jsonv.Stringify(n, ""))
		}
	}
	if err := validateInstances(doc, nil); err != nil {
		t.Fatal(err)
	}
}
