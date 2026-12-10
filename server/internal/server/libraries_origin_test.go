package server

import (
	"crypto/ed25519"
	"errors"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

func TestImportedLibraryIsReadOnly(t *testing.T) {
	src, _ := openTemp(t)
	lib := packagedLibrary(t, src)
	key := newPublisher(t)
	raw, _, err := ExportLibraryPackage(src.db, lib, PackageOptions{}, key)
	if err != nil {
		t.Fatal(err)
	}
	dst, _ := openTemp(t)
	if _, err := ImportLibraryPackage(dst.db, raw, ImportOptions{}); err != nil {
		t.Fatal(err)
	}
	info, err := dst.LibraryInfo(lib, "")
	if err != nil {
		t.Fatal(err)
	}
	if !info.ReadOnly || info.Origin == nil || info.Origin.Source != SourceFile || info.Origin.KeyFingerprint != libpkg.KeyFingerprint(key.Public().(ed25519.PublicKey)) || info.Unpublished {
		t.Fatalf("the library says where it came from: %+v %+v", info, info.Origin)
	}
	if local, _ := src.LibraryInfo(lib, ""); local.ReadOnly || local.Origin != nil {
		t.Fatal("a local library has no origin")
	}

	m := NewMCP(dst, "agent:test", nil)
	r := m.CallTool(t.Context(), "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "btn", "props", obj("fill", "#00ff00"))}), true)
	if !r.Bool("isError") {
		t.Fatal("an agent cannot change a library from outside")
	}
	if _, err := dst.PublishLibrary(lib, "mine", "user", false); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("nor publish it: %v", err)
	}
	if err := dst.SetLibraryDescription(lib, "x"); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("nor describe it: %v", err)
	}
	if _, err := dst.RenameWorkspace(lib, "Outra", "user"); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("nor rename it: %v", err)
	}
	var roErr *ReadOnlyLibraryError
	if _, err := dst.PublishLibrary(lib, "", "user", false); !errors.As(err, &roErr) || roErr.Origin.Source != SourceFile {
		t.Fatalf("the error says why: %v", err)
	}
	if _, _, err := ExportLibraryPackage(dst.db, lib, PackageOptions{}, newPublisher(t)); !errors.Is(err, ErrForeignExport) {
		t.Fatalf("it is not re-signed by another key: %v", err)
	}
	structured(t, m, "load_library", obj("workspaceId", dst.DocID(), "libraryId", lib))
	if _, err := dst.DeleteWorkspace(lib, "user"); err == nil {
		t.Fatal("a library in use is not deleted")
	}
}

func TestImportedLibraryUpdatesWithTheSameKey(t *testing.T) {
	src, _ := openTemp(t)
	lib := packagedLibrary(t, src)
	k1 := newPublisher(t)
	v1, _, _ := ExportLibraryPackage(src.db, lib, PackageOptions{}, k1)
	dst, _ := openTemp(t)
	if _, err := ImportLibraryPackage(dst.db, v1, ImportOptions{}); err != nil {
		t.Fatal(err)
	}
	pageBefore := core.FirstPage(mustRead(t, dst, lib)).Str("id")

	ms := NewMCP(src, "agent:test", nil)
	structured(t, ms, "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "btn", "props", obj("fill", "#0000ff"))}))
	if _, err := src.PublishLibrary(lib, "azul", "user", false); err != nil {
		t.Fatal(err)
	}
	v2, _, _ := ExportLibraryPackage(src.db, lib, PackageOptions{}, k1)
	if _, err := dst.db.Exec(`INSERT INTO history_steps(doc_id, kind, actor, label, at) VALUES (?, 'undo', 'user', 'old', 1)`, lib); err != nil {
		t.Fatal(err)
	}
	res, err := ImportLibraryPackage(dst.db, v2, ImportOptions{})
	if err != nil || !res.Updated || res.KeyChanged {
		t.Fatalf("v2 from the same key comes in: %+v %v", res, err)
	}
	if n := countHistorySteps(t, dst, lib); n != 0 {
		t.Fatalf("the steps recorded before v2 are gone: %d", n)
	}
	after := mustRead(t, dst, lib)
	if core.GetNode(after, "btn").Str("fill") != "#0000ff" || core.FirstPage(after).Str("id") != pageBefore {
		t.Fatal("the live library shows v2 on the same page")
	}
	if vs, _ := dst.LibraryVersionsForSync(lib); len(vs) != 2 || vs[1].Notes != "azul" {
		t.Fatalf("both versions are here: %+v", vs)
	}
	if _, err := ImportLibraryPackage(dst.db, v1, ImportOptions{}); err != nil {
		t.Fatalf("v1 again is already here: %v", err)
	}

	stranger := newPublisher(t)
	other, _, _ := ExportLibraryPackage(src.db, lib, PackageOptions{}, stranger)
	var changed *KeyChangedError
	if _, err := ImportLibraryPackage(dst.db, other, ImportOptions{}); !errors.As(err, &changed) || changed.Old != libpkg.KeyFingerprint(k1.Public().(ed25519.PublicKey)) {
		t.Fatalf("another key without a rotation asks first: %v", err)
	}

	k2 := newPublisher(t)
	rot := []libpkg.Rotation{libpkg.Rotate(k1, k2.Public().(ed25519.PublicKey))}
	rotated, _, err := ExportLibraryPackage(src.db, lib, PackageOptions{Rotations: rot}, k2)
	if err != nil {
		t.Fatal(err)
	}
	res, err = ImportLibraryPackage(dst.db, rotated, ImportOptions{})
	if err != nil || !res.KeyChanged || !res.Unchanged {
		t.Fatalf("a rotation signed by the old key is followed: %+v %v", res, err)
	}
	if info, _ := dst.LibraryInfo(lib, ""); info.Origin.KeyFingerprint != libpkg.KeyFingerprint(k2.Public().(ed25519.PublicKey)) {
		t.Fatal("the library now follows k2")
	}
	if _, err := ImportLibraryPackage(dst.db, v1, ImportOptions{}); !errors.As(err, &changed) {
		t.Fatalf("after the rotation, k1 alone is no longer enough: %v", err)
	}

	res, err = ImportLibraryPackage(dst.db, other, ImportOptions{AcceptNewKey: true})
	if err != nil || !res.KeyChanged {
		t.Fatalf("with an explicit yes another key is taken: %+v %v", res, err)
	}

	clash := repackWith(t, src, lib, 2, "other content", stranger)
	if _, err := ImportLibraryPackage(dst.db, clash, ImportOptions{}); !errors.Is(err, ErrVersionClash) {
		t.Fatalf("v2 with other content: %v", err)
	}
	ms2 := NewMCP(src, "agent:test", nil)
	structured(t, ms2, "update_nodes", obj("workspaceId", lib, "updates", []any{obj("id", "btn", "props", obj("fill", "#00ffff"))}))
	if _, err := src.PublishLibrary(lib, "v3", "user", false); err != nil {
		t.Fatal(err)
	}
	v3, _, _ := ExportLibraryPackage(src.db, lib, PackageOptions{}, stranger)
	if _, err := ImportLibraryPackage(dst.db, v3, ImportOptions{}); err != nil {
		t.Fatal(err)
	}
	old := repackWith(t, src, lib, 1, "v1 again but different", stranger)
	if _, err := ImportLibraryPackage(dst.db, old, ImportOptions{}); !errors.Is(err, ErrVersionClash) {
		t.Fatalf("an old number with other content: %v", err)
	}
}

func TestImportNeverTouchesALocalLibrary(t *testing.T) {
	s, _ := openTemp(t)
	lib := packagedLibrary(t, s)
	raw, _, _ := ExportLibraryPackage(s.db, lib, PackageOptions{}, newPublisher(t))
	if _, err := ImportLibraryPackage(s.db, raw, ImportOptions{}); !errors.Is(err, ErrLibraryExists) {
		t.Fatalf("%v", err)
	}
	if info, _ := s.LibraryInfo(lib, ""); info.ReadOnly {
		t.Fatal("it stays local and writable")
	}
}

func mustRead(t *testing.T, s *Store, id string) *core.Document {
	t.Helper()
	head, err := s.ReadWorkspace(id)
	if err != nil {
		t.Fatal(err)
	}
	return head.Doc
}

// repackWith builds a package of version n of library lib with the latest snapshot and the given fingerprint.
func repackWith(t *testing.T, s *Store, lib string, n int64, fingerprint string, key ed25519.PrivateKey) []byte {
	t.Helper()
	v, _ := s.LibraryVersionsForSync(lib)
	last := v[len(v)-1]
	m := libpkg.Manifest{Library: libpkg.Library{ID: lib, Name: "Marca"}, Version: n, CreatedAt: last.CreatedAt, Fingerprint: fingerprint}
	raw, err := libpkg.Build(m, last.Snapshot, last.Summary, key)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}
