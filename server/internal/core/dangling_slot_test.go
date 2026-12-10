package core

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func applyJSON(t *testing.T, doc *Document, ops string) (*ApplyResult, error) {
	t.Helper()
	v, err := jsonv.Parse([]byte(ops))
	if err != nil {
		t.Fatal(err)
	}
	return ApplyOps(doc, v.([]any))
}

// danglingDoc is copyOrderDoc after the slot content "box" vanished outside any op (as the move to a library left it, PAP-A-203).
func danglingDoc(t *testing.T) *Document {
	doc := mustOps(t, copyOrderDoc)
	Nodes(doc).Delete("box")
	Nodes(doc).Delete("inner")
	roots := []any{}
	for _, id := range doc.Strings("rootIds") {
		if id != "box" {
			roots = append(roots, id)
		}
	}
	doc.Set("rootIds", roots)
	return doc
}

func TestDanglingSlotDoesNotBlockUnrelatedWrites(t *testing.T) {
	doc := danglingDoc(t)
	r, err := applyJSON(t, doc, `[{"op":"create","node":{"type":"rect","id":"r1","x":500,"width":10,"height":10}}]`)
	if err != nil {
		t.Fatalf("an unrelated write was blocked by an old dangling slot: %v", err)
	}
	icon := GetNode(r.Doc, CopyID("i1", "icon"))
	if icon == nil || len(icon.Strings("children")) != 0 {
		t.Fatalf("the dangling slot should render empty, got %v", icon)
	}
	if _, err := applyJSON(t, r.Doc, `[{"op":"update","id":"i1","props":{"x":10}}]`); err != nil {
		t.Fatalf("editing the instance that holds the old reference was refused: %v", err)
	}
}

func TestDanglingSlotIsListedByLint(t *testing.T) {
	doc := danglingDoc(t)
	found := 0
	for _, issue := range LintDocument(doc, "") {
		if issue.Rule == "dangling-slot" {
			found++
			if issue.NodeID != "i1" || !strings.Contains(issue.Message, `"box"`) {
				t.Fatalf("unexpected issue %+v", issue)
			}
		}
	}
	if found != 1 {
		t.Fatalf("dangling-slot issues = %d, want 1", found)
	}
}

func TestNewDanglingSlotIsStillRefused(t *testing.T) {
	doc := mustOps(t, copyOrderDoc)
	if _, err := applyJSON(t, doc, `[{"op":"delete","id":"box"}]`); err == nil || !strings.Contains(err.Error(), `slot "icon" node "box" does not exist`) {
		t.Fatalf("deleting a node a slot shows should be refused, got %v", err)
	}
	if _, err := applyJSON(t, doc, `[{"op":"update","id":"i2","props":{"slots":{"icon":["ghost"]}}}]`); err == nil || !strings.Contains(err.Error(), `"ghost" does not exist`) {
		t.Fatalf("pointing a slot at a missing node should be refused, got %v", err)
	}
}

func TestUndoBringsBackAnInstanceWithAnOldDanglingSlot(t *testing.T) {
	doc := danglingDoc(t)
	r, err := applyJSON(t, doc, `[{"op":"delete","id":"i1"}]`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyOps(r.Doc, r.Inverse); err != nil {
		t.Fatalf("undoing the delete was refused: %v", err)
	}
}
