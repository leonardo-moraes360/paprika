package server

import (
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

func packagedLibrary(t *testing.T, s *Store) string {
	t.Helper()
	m := NewMCP(s, "agent:test", nil)
	lib := structured(t, m, "create_library", obj("name", "Marca", "description", "Botões da marca")).Obj("library").Str("id")
	structured(t, m, "create_nodes", obj("workspaceId", lib, "nodes", []any{
		obj("type", "frame", "id", "btn", "name", "Botão", "width", 80.0, "height", 32.0, "component", true, "fill", "#ff0000"),
	}))
	if _, err := s.PublishLibrary(lib, "primeira", "user", false); err != nil {
		t.Fatal(err)
	}
	return lib
}

func newPublisher(t *testing.T) ed25519.PrivateKey {
	t.Helper()
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func TestLibraryPackageRoundTrip(t *testing.T) {
	src, _ := openTemp(t)
	lib := packagedLibrary(t, src)
	key := newPublisher(t)
	raw, m, err := ExportLibraryPackage(src.db, lib, PackageOptions{License: "CC-BY-4.0", Author: "Leo"}, key)
	if err != nil {
		t.Fatal(err)
	}
	if m.Version != 1 || m.Library.Name != "Marca" || m.Library.Description != "Botões da marca" || m.License != "CC-BY-4.0" {
		t.Fatalf("manifest: %+v", m)
	}

	dst, _ := openTemp(t)
	res, err := ImportLibraryPackage(dst.db, raw, ImportOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Package.Publisher.Equal(key.Public()) || res.Updated || res.Unchanged {
		t.Fatal("the package names its publisher")
	}
	if err := dst.requireLibrary(lib); err != nil {
		t.Fatalf("the import is a library with the same id: %v", err)
	}
	theirs, _ := src.LibraryVersionsForSync(lib)
	mine, err := dst.LibraryVersionsForSync(lib)
	if err != nil || len(mine) != 1 {
		t.Fatalf("one version came in: %v %v", mine, err)
	}
	if mine[0].Key() != theirs[0].Key() || mine[0].Notes != "primeira" || mine[0].Actor != "Leo" || string(mine[0].Snapshot) != string(theirs[0].Snapshot) {
		t.Fatalf("the version is the published one: %+v", mine[0])
	}
	if hits, err := dst.SearchComponents(ComponentSearch{Query: "botao", LibraryIDs: []string{lib}}); err != nil || len(hits) != 1 {
		t.Fatalf("its components are searchable: %v %v", hits, err)
	}
	head, err := dst.ReadWorkspace(lib)
	if err != nil {
		t.Fatal(err)
	}
	page := core.FirstPage(head.Doc)
	if page == nil || page.Str("name") != "Components" || core.GetNode(head.Doc, "btn").Str("parentId") != page.Str("id") {
		t.Fatal("the live library has the components on a page")
	}
	if again, err := ImportLibraryPackage(dst.db, raw, ImportOptions{}); err != nil || !again.Unchanged {
		t.Fatalf("the same package again changes nothing: %+v %v", again, err)
	}
	if _, err := ImportLibraryPackage(src.db, raw, ImportOptions{}); !errors.Is(err, ErrLibraryExists) {
		t.Fatalf("the library it came from is not overwritten: %v", err)
	}
}

func TestLibraryPackageExportErrors(t *testing.T) {
	s, _ := openTemp(t)
	key := newPublisher(t)
	if _, _, err := ExportLibraryPackage(s.db, s.DocID(), PackageOptions{}, key); !errors.Is(err, ErrNotLibrary) {
		t.Fatalf("a workspace is not a library: %v", err)
	}
	if _, _, err := ExportLibraryPackage(s.db, "nope", PackageOptions{}, key); !errors.Is(err, ErrNoWorkspace) {
		t.Fatalf("unknown id: %v", err)
	}
	lib := packagedLibrary(t, s)
	if _, _, err := ExportLibraryPackage(s.db, lib, PackageOptions{Version: 7}, key); !errors.Is(err, ErrNotPublished) {
		t.Fatalf("a version that does not exist: %v", err)
	}
	if _, _, err := ExportLibraryPackage(s.db, lib, PackageOptions{License: "MIT; x"}, key); err == nil {
		t.Fatal("a license that is not SPDX is refused")
	}
	m := NewMCP(s, "agent:test", nil)
	empty := structured(t, m, "create_library", obj("name", "Vazia")).Obj("library").Str("id")
	if _, _, err := ExportLibraryPackage(s.db, empty, PackageOptions{}, key); !errors.Is(err, ErrNotPublished) {
		t.Fatalf("a library never published: %v", err)
	}
}

// repack builds a package of library lib whose snapshot went through edit, signed by a valid key: only the content
// checks stand between it and the database.
func repack(t *testing.T, s *Store, lib string, edit func(string) string) []byte {
	t.Helper()
	v, _ := s.LibraryVersionsForSync(lib)
	m := libpkg.Manifest{Library: libpkg.Library{ID: lib, Name: "Marca"}, Version: 1, CreatedAt: v[0].CreatedAt, Fingerprint: v[0].Fingerprint}
	raw, err := libpkg.Build(m, []byte(edit(string(v[0].Snapshot))), v[0].Summary, newPublisher(t))
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestLibraryPackageRefusesWhatReachesOutside(t *testing.T) {
	src, _ := openTemp(t)
	lib := packagedLibrary(t, src)
	image := func(srcValue string) func(string) string {
		return func(s string) string {
			return strings.Replace(s, `"nodes":{`, `"nodes":{"img":{"type":"image","id":"img","name":"i","parentId":"btn","x":0,"y":0,"width":10,"height":10,"src":"`+srcValue+`"},`, 1)
		}
	}
	addChild := func(s string) string { return strings.Replace(s, `"children":[]`, `"children":["img"]`, 1) }
	cases := map[string]struct {
		edit func(string) string
		want string
	}{
		"remote image": {func(s string) string { return addChild(image("https://tracker.example/p.png")(s)) }, "another server"},
		"svg image":    {func(s string) string { return addChild(image("data:image/svg+xml;base64,PHN2Zz4=")(s)) }, "SVG"},
		"css url":      {func(s string) string { return strings.Replace(s, `"#ff0000"`, `"url(https://tracker.example/x)"`, 1) }, "CSS"},
		"other id":     {func(s string) string { return strings.Replace(s, `"id":"`+lib+`"`, `"id":"other"`, 1) }, "the snapshot is of"},
		"not a doc":    {func(string) string { return `{"format":"nope"}` }, "snapshot"},
	}
	for name, c := range cases {
		dst, _ := openTemp(t)
		_, err := ImportLibraryPackage(dst.db, repack(t, src, lib, c.edit), ImportOptions{})
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v, want %q", name, err, c.want)
			continue
		}
		if kind, _ := dst.docKind(lib); kind != "" {
			t.Errorf("%s: nothing is written when the package is refused", name)
		}
	}
	dst, _ := openTemp(t)
	if _, err := ImportLibraryPackage(dst.db, repack(t, src, lib, func(s string) string { return addChild(image("data:image/png;base64,iVBORw0KGgo=")(s)) }), ImportOptions{}); err != nil {
		t.Fatalf("a raster image inside the package is fine: %v", err)
	}
}
