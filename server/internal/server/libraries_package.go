package server

import (
	"crypto/ed25519"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

// A library package (PAP-A-167, ADR 0020 section 1) carries one published version of a library: the snapshot and
// summary that library_versions keeps, signed by the publisher. Export reads the version as it was published;
// import checks the package, refuses content that would reach outside the document, and adds the library with that
// version, the way a team peer adds a synced version.

// PackageOptions are the fields of the manifest that the database does not hold.
type PackageOptions struct {
	Version int64 // 0 = the latest published version
	License string
	Author  string
}

// ErrNotPublished means the library has no published version to export (or not the one asked for).
var ErrNotPublished = errors.New("the library has no such published version: publish it first")

// ExportLibraryPackage builds a signed paprika-lib/1 package of a published version of library id.
func ExportLibraryPackage(db *sql.DB, id string, o PackageOptions, key ed25519.PrivateKey) ([]byte, libpkg.Manifest, error) {
	var kind, name, description string
	err := db.QueryRow(`SELECT kind, name, description FROM documents WHERE id = ?`, id).Scan(&kind, &name, &description)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, libpkg.Manifest{}, ErrNoWorkspace
	}
	if err != nil {
		return nil, libpkg.Manifest{}, err
	}
	if kind != KindLibrary {
		return nil, libpkg.Manifest{}, ErrNotLibrary
	}
	version := o.Version
	if version <= 0 {
		if err := db.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM library_versions WHERE library_id = ?`, id).Scan(&version); err != nil {
			return nil, libpkg.Manifest{}, err
		}
	}
	var notes, summary, snapshot, fingerprint string
	var createdAt int64
	err = db.QueryRow(`SELECT notes, summary, snapshot, fingerprint, created_at FROM library_versions WHERE library_id = ? AND version = ?`, id, version).
		Scan(&notes, &summary, &snapshot, &fingerprint, &createdAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, libpkg.Manifest{}, ErrNotPublished
	}
	if err != nil {
		return nil, libpkg.Manifest{}, err
	}
	m := libpkg.Manifest{
		Library:     libpkg.Library{ID: id, Name: name, Description: description},
		Version:     version,
		Notes:       notes,
		CreatedAt:   createdAt,
		Fingerprint: fingerprint,
		License:     strings.TrimSpace(o.License),
		Author:      strings.TrimSpace(o.Author),
	}
	raw, err := libpkg.Build(m, []byte(snapshot), []byte(summary), key)
	if err != nil {
		return nil, libpkg.Manifest{}, err
	}
	p, err := libpkg.Open(raw)
	if err != nil {
		return nil, libpkg.Manifest{}, fmt.Errorf("the package just built does not open (bug?): %w", err)
	}
	return raw, p.Manifest, nil
}

// ErrLibraryExists means a document with the package's library id is already in the database. Updating a library
// that came from outside needs to know where it came from and which key signs it (PAP-A-168).
var ErrLibraryExists = errors.New("a library with this id is already here: updates of an imported library come with PAP-A-168")

// UnsafeContentError names the first value of a package that would make Paprika fetch something from outside.
type UnsafeContentError struct {
	Where  string
	Reason string
}

func (e *UnsafeContentError) Error() string {
	return fmt.Sprintf("the package is refused: %s %s", e.Where, e.Reason)
}

var (
	reRemote     = regexp.MustCompile(`(?i)^https?:`)
	reSVGData    = regexp.MustCompile(`(?i)^data:image/svg`)
	reCSSFetches = regexp.MustCompile(`(?i)url\s*\(|@import|expression\s*\(`)
)

// checkPackageContent refuses what would reach outside the document when the library is drawn: images and assets
// on another server (fetching them tells that server who opened the library), SVG images (they can carry scripts
// and references of their own) and CSS that fetches (url(), @import) in any text value.
func checkPackageContent(doc *core.Document) error {
	for _, id := range core.Nodes(doc).Keys() {
		n := core.GetNode(doc, id)
		if n.Str("type") == "image" {
			if err := checkImageSrc(n.Str("src"), "image "+id); err != nil {
				return err
			}
		}
	}
	if assets := core.Assets(doc); assets != nil {
		for _, name := range assets.Keys() {
			v, _ := assets.Get(name)
			s, _ := v.(string)
			if err := checkImageSrc(s, "asset "+name); err != nil {
				return err
			}
		}
	}
	var walk func(where string, v any) error
	walk = func(where string, v any) error {
		switch t := v.(type) {
		case string:
			if reCSSFetches.MatchString(t) {
				return &UnsafeContentError{Where: where, Reason: "has CSS that fetches from outside (url(), @import)"}
			}
		case *jsonv.Object:
			for _, k := range t.Keys() {
				c, _ := t.Get(k)
				if err := walk(where, c); err != nil {
					return err
				}
			}
		case []any:
			for _, c := range t {
				if err := walk(where, c); err != nil {
					return err
				}
			}
		}
		return nil
	}
	for _, field := range []string{"nodes", "tokens", "modes", "tokenMeta", "designSystem"} {
		if v, ok := doc.Get(field); ok {
			if err := walk(field, v); err != nil {
				return err
			}
		}
	}
	return nil
}

func checkImageSrc(src, where string) error {
	switch {
	case reRemote.MatchString(src):
		return &UnsafeContentError{Where: where, Reason: "points to another server; a package carries its images inside"}
	case reSVGData.MatchString(src):
		return &UnsafeContentError{Where: where, Reason: "is an SVG image; a package takes PNG, JPEG, GIF or WebP"}
	}
	return nil
}

// libraryFromSnapshot is the live document of an imported library: the snapshot's components on one page.
func libraryFromSnapshot(snap *core.Document, name string) (*core.Document, error) {
	doc := jsonv.Clone(snap).(*jsonv.Object)
	doc.Set("name", name)
	live, err := core.ParseDocument(doc)
	if err != nil {
		return nil, err
	}
	if core.FirstPage(live) != nil {
		return live, nil
	}
	ops, _ := core.AddPageOps(live, "", "", "", "Components")
	res, err := core.ApplyOps(live, ops[:len(ops)-1])
	if err != nil {
		return nil, err
	}
	return res.Doc, nil
}

// ImportLibraryPackage checks a paprika-lib/1 package and adds its library with the version it carries. Nothing
// is written unless the signature, every hash, the schema and the content checks pass.
func ImportLibraryPackage(db *sql.DB, raw []byte) (*libpkg.Package, error) {
	p, err := libpkg.Open(raw)
	if err != nil {
		return nil, err
	}
	m := p.Manifest
	parsed, err := jsonv.Parse(p.Snapshot)
	if err != nil {
		return nil, fmt.Errorf("%w: snapshot: %v", libpkg.ErrNotPackage, err)
	}
	snap, err := core.ParseDocument(parsed)
	if err != nil {
		return nil, fmt.Errorf("%w: snapshot: %v", libpkg.ErrNotPackage, err)
	}
	if snap.Str("id") != m.Library.ID {
		return nil, fmt.Errorf("%w: the snapshot is of %q, the manifest says %q", libpkg.ErrNotPackage, snap.Str("id"), m.Library.ID)
	}
	if len(sharedComponents(snap)) == 0 {
		return nil, fmt.Errorf("%w: the snapshot has no shared component", libpkg.ErrNotPackage)
	}
	if err := checkPackageContent(snap); err != nil {
		return nil, err
	}
	var summary map[string]any
	if err := json.Unmarshal(p.Summary, &summary); err != nil {
		return nil, fmt.Errorf("%w: summary: %v", libpkg.ErrNotPackage, err)
	}
	live, err := libraryFromSnapshot(snap, m.Library.Name)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", libpkg.ErrNotPackage, err)
	}
	actor := m.Author
	if actor == "" {
		actor = "publisher:" + libpkg.KeyFingerprint(p.Publisher)
	}
	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var exists int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM documents WHERE id = ?`, m.Library.ID).Scan(&exists); err != nil {
		return nil, err
	}
	if exists > 0 {
		return nil, ErrLibraryExists
	}
	now := time.Now().UnixMilli()
	if err := writeDocument(tx, live, nil, 0, now, nil); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`UPDATE documents SET kind = ?, description = ? WHERE id = ?`, KindLibrary, strings.TrimSpace(m.Library.Description), m.Library.ID); err != nil {
		return nil, err
	}
	v := SyncedVersion{Version: m.Version, Notes: m.Notes, Summary: p.Summary, Snapshot: p.Snapshot, Fingerprint: m.Fingerprint, Actor: actor, CreatedAt: m.CreatedAt}
	if err := writeSynced(tx, m.Library.ID, v); err != nil {
		return nil, err
	}
	return p, tx.Commit()
}
