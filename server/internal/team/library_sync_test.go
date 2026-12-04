package team

import (
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func TestLibraryStaysALibraryOnPeers(t *testing.T) {
	a, b := linked(t)
	lib, err := a.store.CreateLibrary("Marca", "Botões e cores", "user")
	if err != nil {
		t.Fatal(err)
	}
	if err := a.team.Share(lib.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets the library as a library", func() bool {
		m, err := b.store.SyncMeta(lib.ID)
		return err == nil && m.Kind == server.KindLibrary && m.Description == "Botões e cores"
	})
	libs, err := b.store.ListLibraries("", false)
	if err != nil || len(libs) != 1 || libs[0].ID != lib.ID || libs[0].Name != "Marca" {
		t.Fatalf("B lists it under Libraries: %+v %v", libs, err)
	}
	if m, _ := b.store.SyncMeta("shared"); m.Kind == server.KindLibrary {
		t.Fatal("the workspace B had stays a workspace")
	}
}

func TestAdoptSyncMetaNeverTurnsALibraryBack(t *testing.T) {
	a := newInstance(t, "ana")
	lib, err := a.store.CreateLibrary("Ícones", "", "user")
	if err != nil {
		t.Fatal(err)
	}
	if changed, err := a.store.AdoptSyncMeta(lib.ID, server.DocMeta{Kind: server.KindWorkspace}); err != nil || changed {
		t.Fatalf("a library stays one: %v %v", changed, err)
	}
	if changed, err := a.store.AdoptSyncMeta("shared", server.DocMeta{Kind: server.KindLibrary, Description: " Marca "}); err != nil || !changed {
		t.Fatalf("a workspace shared as a library becomes one: %v %v", changed, err)
	}
	if m, _ := a.store.SyncMeta("shared"); m.Kind != server.KindLibrary || m.Description != "Marca" {
		t.Fatalf("kind and description: %+v", m)
	}
}

func TestPublishedVersionsTravelBetweenPeers(t *testing.T) {
	a, b := linked(t)
	info, err := a.store.CreateLibrary("Marca", "", "user")
	if err != nil {
		t.Fatal(err)
	}
	lib := info.ID
	d, _ := a.store.WorkspaceDocument(lib)
	page := d.Strings("rootIds")[0]
	if _, _, err := a.store.ApplyIn(lib, ops(t, `[{"op":"create","parentId":"`+page+`","node":{"type":"frame","id":"btn","name":"Botão","width":80,"height":32,"component":true}}]`), "user", "botão", ""); err != nil {
		t.Fatal(err)
	}
	if err := a.team.Share(lib); err != nil {
		t.Fatal(err)
	}
	if _, err := a.store.PublishLibrary(lib, "primeira", "user", false); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets v1", func() bool {
		vs, err := b.store.LibraryVersionsForSync(lib)
		return err == nil && len(vs) == 1 && vs[0].Notes == "primeira"
	})
	libs, err := b.store.ListLibraries("", false)
	if err != nil || len(libs) != 1 || libs[0].Version != 1 {
		t.Fatalf("B lists v1: %+v %v", libs, err)
	}
	if _, err := b.store.OpenWorkspace(lib, "user"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.store.Apply(ops(t, `[{"op":"update","id":"btn","props":{"fill":"#00ff00"}}]`), "user", "verde"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "A gets B's edit", func() bool {
		d, err := a.store.WorkspaceDocument(lib)
		return err == nil && d.Obj("nodes").Obj("btn").Str("fill") == "#00ff00"
	})
	if _, err := b.store.PublishLibrary(lib, "verde", "user", false); err != nil {
		t.Fatal(err)
	}
	eventually(t, "A gets B's v2", func() bool {
		vs, err := a.store.LibraryVersionsForSync(lib)
		return err == nil && len(vs) == 2 && vs[1].Version == 2 && vs[1].Notes == "verde"
	})
}
