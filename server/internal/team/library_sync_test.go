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
