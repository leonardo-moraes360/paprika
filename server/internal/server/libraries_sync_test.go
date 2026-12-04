package server

import (
	"testing"
)

func TestAdoptLibraryVersionsResolvesAClashByAge(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := structured(t, m, "create_library", obj("name", "Marca")).Obj("library").Str("id")
	structured(t, m, "create_nodes", obj("workspaceId", lib, "nodes", []any{obj("type", "frame", "id", "btn", "name", "Botão", "width", 80.0, "height", 32.0, "component", true)}))
	if _, err := s.PublishLibrary(lib, "primeira", "user", false); err != nil {
		t.Fatal(err)
	}
	structured(t, m, "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "btn", "props", obj("fill", "#ff0000"))}))
	if _, err := s.PublishLibrary(lib, "minha v2", "user", false); err != nil {
		t.Fatal(err)
	}
	ws := s.DocID()
	structured(t, m, "load_library", obj("workspaceId", ws, "libraryId", lib))
	mine, err := s.LibraryVersionsForSync(lib)
	if err != nil || len(mine) != 2 {
		t.Fatalf("two versions here: %d %v", len(mine), err)
	}

	theirs := mine[1]
	theirs.Notes, theirs.Fingerprint, theirs.CreatedAt = "v2 do Bruno", "outra", mine[1].CreatedAt-1
	moved, err := s.AdoptLibraryVersions(lib, append([]SyncedVersion{mine[0]}, theirs))
	if err != nil {
		t.Fatal(err)
	}
	if len(moved) != 1 || moved[0] != mine[1].Key() {
		t.Fatalf("the later v2 moves and is sent back: %v", moved)
	}
	after, _ := s.LibraryVersionsForSync(lib)
	if len(after) != 3 || after[1].Notes != "v2 do Bruno" || after[2].Notes != "minha v2" || after[2].Version != 3 {
		t.Fatalf("the earlier one keeps v2, mine becomes v3: %+v", after)
	}
	var loaded int64
	_ = s.db.QueryRow(`SELECT version FROM library_loads WHERE doc_id = ? AND library_id = ?`, ws, lib).Scan(&loaded)
	if loaded != 3 {
		t.Fatalf("the workspace that loaded my v2 now names it v3: %d", loaded)
	}
	if hits, err := s.SearchComponents(ComponentSearch{Query: "botao", LibraryIDs: []string{lib}}); err != nil || len(hits) == 0 {
		t.Fatalf("the moved version stays searchable: %v %v", hits, err)
	}

	again, err := s.AdoptLibraryVersions(lib, after)
	if err != nil || len(again) != 0 {
		t.Fatalf("adopting the same list again changes nothing: %v %v", again, err)
	}
	renamed := after[2]
	renamed.Version = 4
	if _, err := s.AdoptLibraryVersions(lib, []SyncedVersion{after[0], after[1], renamed}); err != nil {
		t.Fatal(err)
	}
	if last, _ := s.LibraryVersionsForSync(lib); last[len(last)-1].Version != 4 || last[len(last)-1].Notes != "minha v2" {
		t.Fatalf("a version the team renumbered follows: %+v", last)
	}
	if _, err := s.AdoptLibraryVersions(ws, nil); err == nil {
		t.Fatal("a workspace has no versions")
	}
}
