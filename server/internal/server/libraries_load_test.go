package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func publishedLibrary(t *testing.T, m *MCP) string {
	t.Helper()
	lib, page := newLibrary(t, m, "Marca")
	drawLibrary(t, m, lib, page)
	structured(t, m, "publish_library", obj("libraryId", lib, "notes", "first"))
	return lib
}

func TestCreateInstanceFromLibraryBringsReadOnlyCopies(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := publishedLibrary(t, m)
	structured(t, m, "create_nodes", obj("nodes", []any{obj("type", "frame", "id", "mine", "x", 0.0, "y", 0.0, "width", 10.0, "height", 10.0)}))
	out := structured(t, m, "create_instance", obj("libraryId", lib, "componentId", "card", "id", "c1", "x", 500.0))
	if !out.Obj("library").Bool("loaded") || out.Obj("library").Num("version") != 1 {
		t.Fatalf("first use should load v1: %s", jsonv.Stringify(out, ""))
	}
	d := s.Doc()
	page := systemPage(d)
	if page == nil || page.Str("name") != "Libraries" {
		t.Fatal("copies live on the Libraries system page")
	}
	first := core.FirstPage(d)
	if first == nil || first.Str("id") == page.Str("id") || !underNode(d, "mine", first.Str("id")) {
		t.Fatal("a pageless workspace gets its nodes moved to a first page")
	}
	if !underNode(d, "c1", first.Str("id")) {
		t.Fatal("the instance goes to the first page, not the system page")
	}
	card := core.GetNode(d, libCopyID(lib, "card"))
	btn := core.GetNode(d, libCopyID(lib, "btn"))
	if card == nil || btn == nil || card.Obj("libraryRef").Str("key") != "card" || btn.Obj("libraryRef").Num("version") != 1 {
		t.Fatalf("card and its dependency btn come as linked copies")
	}
	if core.GetNode(d, "c1").Str("instanceOf") != card.Str("id") {
		t.Fatal("instance points at the linked copy")
	}
	if core.TokenMeta(d).Obj("accent").Obj("library").Str("libraryId") != lib {
		t.Fatal("used tokens arrive marked with their library")
	}
	if core.TokenMeta(d).Obj("unused") != nil {
		t.Fatal("unused library tokens are not copied")
	}
	libs := structured(t, m, "list_libraries", obj()).Arr("libraries")
	if !libs[0].(*jsonv.Object).Bool("loaded") {
		t.Fatalf("library should be loaded: %s", jsonv.Stringify(libs, ""))
	}

	for _, c := range []struct {
		tool string
		args *jsonv.Object
		want string
	}{
		{"update_nodes", obj("updates", []any{obj("id", card.Str("id"), "props", obj("fill", "#000000"))}), "read-only copy"},
		{"update_nodes", obj("updates", []any{obj("id", libCopyID(lib, "slotBody"), "props", obj("width", 10.0))}), "read-only copy"},
		{"delete_nodes", obj("ids", []any{libCopyID(lib, "slotBody")}), "read-only copy"},
		{"create_nodes", obj("parentId", page.Str("id"), "nodes", []any{obj("type", "frame", "width", 1.0, "height", 1.0)}), "system page"},
		{"set_tokens", obj("tokens", obj("accent", "#000000")), "tokens that came from a library"},
	} {
		txt, isErr := callText(t, m, c.tool, c.args)
		if !isErr || !strings.Contains(txt, c.want) {
			t.Fatalf("%s should be refused (%q): %v %q", c.tool, c.want, isErr, txt)
		}
	}
	if !strings.Contains(func() string {
		txt, _ := callText(t, m, "update_nodes", obj("updates", []any{obj("id", card.Str("id"), "props", obj("fill", "#000000"))}))
		return txt
	}(), "/w/"+lib) {
		t.Fatal("the error carries the link to the library")
	}
	if core.GetNode(s.Doc(), card.Str("id")).Str("fill") == "#000000" {
		t.Fatal("refused edit must not stick")
	}
	structured(t, m, "update_nodes", obj("updates", []any{obj("id", "c1", "props", obj("name", "Meu card"))}))
	structured(t, m, "create_instance", obj("componentId", btn.Str("id"), "id", "b2"))
	if !underNode(s.Doc(), "b2", first.Str("id")) {
		t.Fatal("instancing a linked copy lands on the first page")
	}
}

func TestLibraryUpdateAndSkip(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := publishedLibrary(t, m)
	structured(t, m, "create_instance", obj("libraryId", lib, "componentId", "btn", "id", "b1", "overrides", obj(libCopyID(lib, "lbl"), obj("text", "Salvar"))))
	if core.GetNode(s.Doc(), core.CopyID("b1", libCopyID(lib, "lbl"))).Str("text") != "Salvar" {
		t.Fatal("override applies on the first use")
	}
	if ups := structured(t, m, "get_library_updates", obj()).Arr("libraries"); len(ups) != 1 || ups[0].(*jsonv.Object).Bool("available") {
		t.Fatalf("no update yet: %s", jsonv.Stringify(ups, ""))
	}
	structured(t, m, "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "btn", "props", obj("height", 48.0))}))
	structured(t, m, "publish_library", obj("libraryId", lib, "notes", "taller"))
	up := structured(t, m, "get_library_updates", obj()).Arr("libraries")[0].(*jsonv.Object)
	if !up.Bool("available") || up.Num("latest") != 2 || up.Num("instances") != 1 || len(up.Arr("notes")) != 1 {
		t.Fatalf("update v2: %s", jsonv.Stringify(up, ""))
	}
	if r := structured(t, m, "update_library", obj("libraryId", lib, "skip", true)); !r.Bool("skipped") {
		t.Fatalf("skip: %s", jsonv.Stringify(r, ""))
	}
	if up := structured(t, m, "get_library_updates", obj()).Arr("libraries")[0].(*jsonv.Object); up.Bool("available") || up.Num("skipped") != 2 {
		t.Fatalf("skipped version is not offered: %s", jsonv.Stringify(up, ""))
	}
	if core.GetNode(s.Doc(), "b1").Num("height") != 40 {
		t.Fatal("skipping keeps the old version")
	}
	r := structured(t, m, "update_library", obj("libraryId", lib))
	if r.Num("to") != 2 || len(r.Arr("updated")) == 0 {
		t.Fatalf("update: %s", jsonv.Stringify(r, ""))
	}
	d := s.Doc()
	if core.GetNode(d, "b1").Num("height") != 48 {
		t.Fatalf("instance follows the new version: %v", core.GetNode(d, "b1").Num("height"))
	}
	if core.GetNode(d, core.CopyID("b1", libCopyID(lib, "lbl"))).Str("text") != "Salvar" {
		t.Fatal("overrides survive the update")
	}
	if core.GetNode(d, libCopyID(lib, "btn")).Obj("libraryRef").Num("version") != 2 {
		t.Fatal("copy records the new version")
	}
	if txt, isErr := callText(t, m, "update_library", obj("libraryId", lib)); !isErr || !strings.Contains(txt, "already uses") {
		t.Fatalf("nothing newer: %q", txt)
	}
}

func TestLibraryRemovedComponentStaysMarked(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := publishedLibrary(t, m)
	structured(t, m, "create_instance", obj("libraryId", lib, "componentId", "card", "id", "c1"))
	structured(t, m, "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "card", "props", obj("component", false))}))
	structured(t, m, "publish_library", obj("libraryId", lib))
	r := structured(t, m, "update_library", obj("libraryId", lib))
	if len(r.Arr("removed")) != 1 {
		t.Fatalf("removed: %s", jsonv.Stringify(r, ""))
	}
	d := s.Doc()
	if !core.GetNode(d, libCopyID(lib, "card")).Obj("libraryRef").Bool("removed") || core.GetNode(d, "c1") == nil {
		t.Fatal("the copy stays, marked removed, and the instance keeps working")
	}
}

func TestUnloadLibraryNeedsConfirmation(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := publishedLibrary(t, m)
	structured(t, m, "create_instance", obj("libraryId", lib, "componentId", "btn", "id", "b1"))
	first := structured(t, m, "unload_library", obj("libraryId", lib))
	if first.Bool("unloaded") || first.Str("confirmToken") == "" || first.Num("instances") != 1 {
		t.Fatalf("first call only previews: %s", jsonv.Stringify(first, ""))
	}
	if txt, isErr := callText(t, m, "unload_library", obj("libraryId", lib, "confirmToken", "nope")); !isErr || !strings.Contains(txt, "confirmToken") {
		t.Fatalf("bad token: %q", txt)
	}
	first = structured(t, m, "unload_library", obj("libraryId", lib))
	if r := structured(t, m, "unload_library", obj("libraryId", lib, "confirmToken", first.Str("confirmToken"))); !r.Bool("unloaded") {
		t.Fatalf("unload: %s", jsonv.Stringify(r, ""))
	}
	d := s.Doc()
	b1 := core.GetNode(d, "b1")
	if b1 == nil || b1.Has("instanceOf") || b1.Num("height") != 40 {
		t.Fatal("instances become plain frames")
	}
	if systemPage(d) != nil || core.GetNode(d, libCopyID(lib, "btn")) != nil {
		t.Fatal("copies and the empty system page go away")
	}
	if meta := core.TokenMeta(d); meta != nil && meta.Obj("accent") != nil && meta.Obj("accent").Obj("library") != nil {
		t.Fatal("tokens stop being marked as library tokens")
	}
	structured(t, m, "set_tokens", obj("tokens", obj("accent", "#000000")))
	if libs := structured(t, m, "list_libraries", obj()).Arr("libraries"); libs[0].(*jsonv.Object).Bool("loaded") {
		t.Fatal("no longer loaded")
	}
}

func TestLibraryTokenConflict(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := publishedLibrary(t, m)
	structured(t, m, "set_tokens", obj("tokens", obj("accent", "#123456")))
	if l := structured(t, m, "load_library", obj("libraryId", lib)); len(l.Arr("conflicts")) != 1 {
		t.Fatalf("load reports conflicts: %s", jsonv.Stringify(l, ""))
	}
	txt, isErr := callText(t, m, "create_instance", obj("libraryId", lib, "componentId", "btn"))
	if !isErr || !strings.Contains(txt, "onConflict") {
		t.Fatalf("conflict should be refused: %q", txt)
	}
	structured(t, m, "create_instance", obj("libraryId", lib, "componentId", "btn", "id", "b1", "onConflict", "prefix"))
	d := s.Doc()
	if v, _ := core.Tokens(d).Get("accent"); v != "#123456" {
		t.Fatal("local token is kept")
	}
	fill := core.GetNode(d, libCopyID(lib, "btn")).Str("fill")
	if !strings.HasPrefix(fill, "$marca.") {
		t.Fatalf("library token comes prefixed: %q", fill)
	}
	if v, _ := core.Tokens(d).Get(strings.TrimPrefix(fill, "$")); v != "#e5484d" {
		t.Fatalf("prefixed token value: %v", v)
	}
}

func TestLoadLibraryRules(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib, _ := newLibrary(t, m, "Vazia")
	if txt, isErr := callText(t, m, "load_library", obj("libraryId", lib)); !isErr || !strings.Contains(txt, "publish_library") {
		t.Fatalf("unpublished: %q", txt)
	}
	if txt, isErr := callText(t, m, "load_library", obj("libraryId", lib, "workspaceId", lib)); !isErr || !strings.Contains(txt, "library itself") {
		t.Fatalf("self: %q", txt)
	}
	pub := publishedLibrary(t, m)
	l := structured(t, m, "load_library", obj("libraryId", pub))
	if l.Num("version") != 1 || l.Bool("alreadyLoaded") {
		t.Fatalf("load: %s", jsonv.Stringify(l, ""))
	}
	if l := structured(t, m, "load_library", obj("libraryId", pub)); !l.Bool("alreadyLoaded") {
		t.Fatal("second load is idempotent")
	}
	if txt, isErr := callText(t, m, "create_instance", obj("libraryId", pub, "componentId", "draft")); !isErr || !strings.Contains(txt, "search_components") {
		t.Fatalf("hidden component: %q", txt)
	}
	got, err := s.LoadedLibraries(s.DocID())
	if err != nil || len(got) != 1 || got[0].ID != pub || got[0].Version != 1 {
		t.Fatalf("LoadedLibraries: %+v %v", got, err)
	}
}
