package server

import (
	"context"
	"crypto/ed25519"
	"database/sql"
	"errors"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/federation/ap"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

func TestFederationConsent(t *testing.T) {
	s, _ := openTemp(t)
	if c, err := ReadFederationConsent(s.db); err != nil || c != nil || c.Current() {
		t.Fatalf("off by default: %v %v", c, err)
	}
	c, err := RecordFederationConsent(s.db, "cli:ana")
	if err != nil || !c.Current() {
		t.Fatal(err)
	}
	got, _ := ReadFederationConsent(s.db)
	if got.By != "cli:ana" || got.At == 0 || got.Version != FederationConsentVersion {
		t.Fatalf("recorded: %+v", got)
	}
	got.Version--
	if got.Current() {
		t.Fatal("an older text is not current")
	}
	if err := RevokeFederationConsent(s.db); err != nil {
		t.Fatal(err)
	}
	if c, _ := ReadFederationConsent(s.db); c != nil {
		t.Fatal("off again")
	}
}

func TestPublishOutsideAndSource(t *testing.T) {
	s, _ := openTemp(t)
	lib := packagedLibrary(t, s)
	if _, err := PublishOutside(s.db, lib, "Bad-Handle", "", ""); !errors.Is(err, ErrBadHandle) {
		t.Fatalf("handle: %v", err)
	}
	if _, err := PublishOutside(s.db, s.DocID(), "ws", "", ""); !errors.Is(err, ErrNotLibrary) {
		t.Fatalf("workspace: %v", err)
	}
	if _, err := PublishOutside(s.db, lib, "marca", "MIT; x", ""); err == nil {
		t.Fatal("license must be SPDX")
	}
	m := NewMCP(s, "agent:test", nil)
	empty := structured(t, m, "create_library", obj("name", "Vazia")).Obj("library").Str("id")
	if _, err := PublishOutside(s.db, empty, "vazia", "", ""); !errors.Is(err, ErrNotPublished) {
		t.Fatalf("never published: %v", err)
	}
	f, err := PublishOutside(s.db, lib, "marca", "MIT", "Leo")
	if err != nil || f.Handle != "marca" || f.Name != "Marca" {
		t.Fatalf("publish: %+v %v", f, err)
	}
	structured(t, m, "create_nodes", obj("workspaceId", empty, "nodes", []any{obj("type", "frame", "id", "b2", "name", "B", "width", 10.0, "height", 10.0, "component", true)}))
	if _, err := s.PublishLibrary(empty, "", "user", false); err != nil {
		t.Fatal(err)
	}
	if _, err := PublishOutside(s.db, empty, "marca", "", ""); !errors.Is(err, ErrHandleTaken) {
		t.Fatalf("taken: %v", err)
	}

	key := newPublisher(t)
	src := &FederationSource{
		DB:        func() *sql.DB { return s.db },
		Publisher: func() (ed25519.PrivateKey, []libpkg.Rotation, error) { return key, nil, nil },
	}
	ctx := context.Background()
	in, err := src.Instance(ctx)
	if err != nil || in.Libraries != 1 || in.Versions != 1 || in.PublicKeyPEM == "" {
		t.Fatalf("instance: %+v %v", in, err)
	}
	again, _ := src.Instance(ctx)
	if again.PublicKeyPEM != in.PublicKeyPEM {
		t.Fatal("the instance key is kept")
	}
	l, err := src.Library(ctx, "marca")
	if err != nil || l == nil || l.ID != lib || l.Description != "Botões da marca" || l.PublicKeyPEM == "" || l.PublicKeyPEM == in.PublicKeyPEM {
		t.Fatalf("library actor: %+v %v", l, err)
	}
	if none, err := src.Library(ctx, "nobody"); none != nil || err != nil {
		t.Fatal("unknown handle")
	}
	vs, err := src.Versions(ctx, lib)
	if err != nil || len(vs) != 1 || vs[0].License != "MIT" || vs[0].Notes != "primeira" {
		t.Fatalf("versions: %+v %v", vs, err)
	}
	raw, err := src.Package(ctx, lib, 1)
	if err != nil {
		t.Fatal(err)
	}
	p, err := libpkg.Open(raw)
	if err != nil || p.Manifest.License != "MIT" || p.Manifest.Author != "Leo" || !p.Publisher.Equal(key.Public()) {
		t.Fatalf("package: %+v %v", p, err)
	}

	if _, err := WithdrawOutside(s.db, lib); err != nil {
		t.Fatal(err)
	}
	if _, err := src.Library(ctx, "marca"); !errors.Is(err, ap.ErrGone) {
		t.Fatalf("withdrawn answers gone: %v", err)
	}
	if _, err := WithdrawOutside(s.db, lib); !errors.Is(err, ErrNotPublishedOutside) {
		t.Fatalf("twice: %v", err)
	}
	if f, err := PublishOutside(s.db, lib, "marca", "MIT", "Leo"); err != nil || f.WithdrawnAt != 0 {
		t.Fatalf("published again: %+v %v", f, err)
	}
	list, _ := ListFederatedLibraries(s.db)
	if len(list) != 1 {
		t.Fatalf("list: %+v", list)
	}

	locked := &FederationSource{DB: func() *sql.DB { return nil }}
	if _, err := locked.Library(ctx, "marca"); !errors.Is(err, ap.ErrUnavailable) {
		t.Fatalf("locked: %v", err)
	}

	dst, _ := openTemp(t)
	if _, err := ImportLibraryPackage(dst.db, raw, ImportOptions{}); err != nil {
		t.Fatal(err)
	}
	if _, err := PublishOutside(dst.db, lib, "marca", "", ""); !errors.Is(err, ErrForeignExport) {
		t.Fatalf("a library from outside is not published again: %v", err)
	}
}
