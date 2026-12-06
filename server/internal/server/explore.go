package server

import (
	"crypto/ed25519"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

// ExploreConsentVersion is the version of the consent text for Explore (ADR 0020 section 7), separate from the one for
// federation: each feature is turned on by itself.
const ExploreConsentVersion = 1

const exploreConsentKey = "explore.consent"

// ExploreConsent records who turned Explore on.
type ExploreConsent consent

// Current says the consent is for the text in force.
func (c *ExploreConsent) Current() bool { return c != nil && c.Version == ExploreConsentVersion }

// ReadExploreConsent returns the recorded consent, or nil.
func ReadExploreConsent(db *sql.DB) (*ExploreConsent, error) {
	c, err := readConsent(db, exploreConsentKey)
	return (*ExploreConsent)(c), err
}

// RecordExploreConsent stores that by accepted the current Explore text.
func RecordExploreConsent(db *sql.DB, by string) (ExploreConsent, error) {
	c, err := recordConsent(db, exploreConsentKey, by, ExploreConsentVersion)
	return ExploreConsent(c), err
}

// RevokeExploreConsent turns Explore off: the node leaves the topic.
func RevokeExploreConsent(db *sql.DB) error { return revokeConsent(db, exploreConsentKey) }

const (
	// ExploreDomain binds an entry's signature to Explore, so it never passes for a package manifest's signature made
	// with the same publisher key (crates/sync/src/explore.rs).
	ExploreDomain = "paprika-explore/1\n"
	// MaxExploreEntry is the largest signed entry on the topic.
	MaxExploreEntry = 4000
	// ExploreTTL is how long an entry lives; the author announces it again every day.
	ExploreTTL       = 7 * 24 * time.Hour
	exploreMaxTTL    = 30 * 24 * time.Hour
	exploreSkew      = 10 * time.Minute
	exploreAnnounce  = 24 * time.Hour
	maxExploreTags   = 8
	maxExploreName   = 100
	maxExploreDesc   = 500
	maxExploreDescIn = 2000
)

var exploreTagRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,31}$`)

// ExploreEntry is what a publisher says about a library on the topic: metadata only, never the package.
type ExploreEntry struct {
	V           int      `json:"v"`
	Publisher   string   `json:"publisher"`
	Library     string   `json:"library"`
	Version     int64    `json:"version"`
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	License     string   `json:"license,omitempty"`
	Components  int      `json:"components"`
	Actor       string   `json:"actor,omitempty"`
	Ticket      string   `json:"ticket,omitempty"`
	Size        int64    `json:"size,omitempty"`
	Time        int64    `json:"time"`
	Expires     int64    `json:"expires"`
}

// SignedExploreEntry is the wire form: the entry's JSON text exactly as signed, and the signature (base64url).
type SignedExploreEntry struct {
	Entry string `json:"entry"`
	Sig   string `json:"sig"`
}

var (
	ErrBadExploreTag  = errors.New("a tag is 1 to 32 lower-case letters, digits or -, starting with a letter or digit")
	ErrNotInExplore   = errors.New("this library is not announced in Explore")
	ErrBadExploreItem = errors.New("explore entry")
)

func exploreErr(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrBadExploreItem, fmt.Sprintf(format, args...))
}

// SignExploreEntry signs e with key and returns the wire form.
func SignExploreEntry(e ExploreEntry, key ed25519.PrivateKey) ([]byte, error) {
	body, err := json.Marshal(e)
	if err != nil {
		return nil, err
	}
	sig := ed25519.Sign(key, append([]byte(ExploreDomain), body...))
	return json.Marshal(SignedExploreEntry{Entry: string(body), Sig: base64.RawURLEncoding.EncodeToString(sig)})
}

// VerifyExploreEntry checks a signed entry: size, signature, shape and time window.
func VerifyExploreEntry(raw []byte, now time.Time) (ExploreEntry, error) {
	var e ExploreEntry
	if len(raw) > MaxExploreEntry {
		return e, exploreErr("%d bytes, at most %d", len(raw), MaxExploreEntry)
	}
	var s SignedExploreEntry
	if err := json.Unmarshal(raw, &s); err != nil {
		return e, exploreErr("%v", err)
	}
	if err := json.Unmarshal([]byte(s.Entry), &e); err != nil {
		return e, exploreErr("%v", err)
	}
	pub, err := libpkg.ParsePublisher(e.Publisher)
	if err != nil {
		return e, exploreErr("%v", err)
	}
	sig, err := base64.RawURLEncoding.DecodeString(s.Sig)
	if err != nil || !ed25519.Verify(pub, append([]byte(ExploreDomain), s.Entry...), sig) {
		return e, exploreErr("bad signature")
	}
	t, exp := time.Unix(e.Time, 0), time.Unix(e.Expires, 0)
	switch {
	case e.V != 1:
		return e, exploreErr("version %d", e.V)
	case e.Library == "" || len(e.Library) > 64 || e.Version <= 0:
		return e, exploreErr("no library or version")
	case e.Name == "" || utf8.RuneCountInString(e.Name) > maxExploreName || utf8.RuneCountInString(e.Description) > maxExploreDescIn:
		return e, exploreErr("name or description too long")
	case len(e.Tags) > maxExploreTags:
		return e, exploreErr("more than %d tags", maxExploreTags)
	case t.After(now.Add(exploreSkew)):
		return e, exploreErr("from the future")
	case !exp.After(now) || exp.After(t.Add(exploreMaxTTL+exploreSkew)):
		return e, exploreErr("expired or lives too long")
	}
	for _, tag := range e.Tags {
		if !exploreTagRe.MatchString(tag) {
			return e, exploreErr("tag %q", tag)
		}
	}
	if e.Actor != "" {
		if u, err := url.Parse(e.Actor); err != nil || u.Scheme != "https" || u.Host == "" {
			return e, exploreErr("actor is not an https URL")
		}
	}
	if e.Size < 0 || e.Size > libpkg.MaxPackage || e.Components < 0 {
		return e, exploreErr("size")
	}
	return e, nil
}

// CleanExploreTags checks and normalizes the tags a person gives a library.
func CleanExploreTags(tags []string) ([]string, error) {
	out := []string{}
	seen := map[string]bool{}
	for _, t := range tags {
		t = strings.ToLower(strings.TrimSpace(t))
		if t == "" || seen[t] {
			continue
		}
		if !exploreTagRe.MatchString(t) {
			return nil, ErrBadExploreTag
		}
		seen[t] = true
		out = append(out, t)
	}
	if len(out) > maxExploreTags {
		return nil, fmt.Errorf("at most %d tags", maxExploreTags)
	}
	return out, nil
}

// PublishToExplore announces library id in Explore from now on: the running server signs an entry every day. The
// library must be local and published.
func PublishToExplore(db *sql.DB, id string, tags []string, license string) error {
	tags, err := CleanExploreTags(tags)
	if err != nil {
		return err
	}
	license = strings.TrimSpace(license)
	if license != "" {
		if err := (libpkg.Manifest{Format: libpkg.Format, Library: libpkg.Library{ID: "x", Name: "x"}, Version: 1, Fingerprint: "x", License: license}).Check(); err != nil {
			return err
		}
	}
	if err := requirePublishedLocal(db, id); err != nil {
		return err
	}
	raw, _ := json.Marshal(tags)
	_, err = db.Exec(`INSERT INTO explore_published(library_id, tags, license, published_at) VALUES (?,?,?,?)
		ON CONFLICT(library_id) DO UPDATE SET tags = excluded.tags, license = excluded.license, announced_at = 0`,
		id, string(raw), license, time.Now().UnixMilli())
	return err
}

func requirePublishedLocal(db *sql.DB, id string) error {
	var kind string
	err := db.QueryRow(`SELECT kind FROM documents WHERE id = ?`, id).Scan(&kind)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNoWorkspace
	}
	if err != nil {
		return err
	}
	if kind != KindLibrary {
		return ErrNotLibrary
	}
	if origin, err := libraryOrigin(db, id); err != nil || origin != nil {
		if err == nil {
			err = ErrForeignExport
		}
		return err
	}
	var versions int
	if err := db.QueryRow(`SELECT COUNT(*) FROM library_versions WHERE library_id = ?`, id).Scan(&versions); err != nil {
		return err
	}
	if versions == 0 {
		return ErrNotPublished
	}
	return nil
}

// WithdrawFromExplore stops announcing library id. Entries already out expire within ExploreTTL; gossip has no way to
// take them back.
func WithdrawFromExplore(db *sql.DB, id string) error {
	res, err := db.Exec(`DELETE FROM explore_published WHERE library_id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotInExplore
	}
	return nil
}

// ExplorePublished is a library this instance announces.
type ExplorePublished struct {
	LibraryID        string   `json:"libraryId"`
	Name             string   `json:"name"`
	Tags             []string `json:"tags"`
	License          string   `json:"license,omitempty"`
	PublishedAt      int64    `json:"publishedAt"`
	AnnouncedAt      int64    `json:"announcedAt,omitempty"`
	AnnouncedVersion int64    `json:"announcedVersion,omitempty"`
}

// ListExplorePublished lists the libraries this instance announces.
func ListExplorePublished(db *sql.DB) ([]ExplorePublished, error) {
	rows, err := db.Query(`SELECT e.library_id, d.name, e.tags, e.license, e.published_at, e.announced_at, e.announced_version
		FROM explore_published e JOIN documents d ON d.id = e.library_id ORDER BY d.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ExplorePublished{}
	for rows.Next() {
		var p ExplorePublished
		var tags string
		if err := rows.Scan(&p.LibraryID, &p.Name, &tags, &p.License, &p.PublishedAt, &p.AnnouncedAt, &p.AnnouncedVersion); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(tags), &p.Tags)
		out = append(out, p)
	}
	return out, rows.Err()
}

// DueExploreAnnouncements returns the libraries whose entry must go out: never announced, announced more than a day
// ago, or with a version newer than the one announced.
func DueExploreAnnouncements(db *sql.DB, now time.Time) ([]string, error) {
	rows, err := db.Query(`SELECT e.library_id FROM explore_published e WHERE e.announced_at <= ? OR e.announced_version <
		(SELECT COALESCE(MAX(version), 0) FROM library_versions v WHERE v.library_id = e.library_id) ORDER BY e.library_id`,
		now.Add(-exploreAnnounce).UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// ExploreSource says where an entry tells people to get the package: an actor to follow and an Iroh ticket.
type ExploreSource struct {
	Actor  string
	Ticket string
	Size   int64
}

// BuildExploreEntry makes and signs the entry for the latest version of library id. A description too long for the
// topic is cut until the entry fits.
func BuildExploreEntry(db *sql.DB, id string, src ExploreSource, key ed25519.PrivateKey, now time.Time) ([]byte, ExploreEntry, error) {
	var e ExploreEntry
	var tags, license, fedLicense string
	err := db.QueryRow(`SELECT d.name, d.description, e.tags, e.license, COALESCE(f.license, '') FROM explore_published e
		JOIN documents d ON d.id = e.library_id LEFT JOIN federated_libraries f ON f.library_id = e.library_id WHERE e.library_id = ?`, id).
		Scan(&e.Name, &e.Description, &tags, &license, &fedLicense)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, e, ErrNotInExplore
	}
	if err != nil {
		return nil, e, err
	}
	if err := db.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM library_versions WHERE library_id = ?`, id).Scan(&e.Version); err != nil {
		return nil, e, err
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM library_components WHERE library_id = ? AND version = ?`, id, e.Version).Scan(&e.Components); err != nil {
		return nil, e, err
	}
	_ = json.Unmarshal([]byte(tags), &e.Tags)
	if license == "" {
		license = fedLicense
	}
	e.V, e.Library, e.License = 1, id, license
	e.Publisher = libpkg.PublisherID(key.Public().(ed25519.PublicKey))
	e.Actor, e.Ticket, e.Size = src.Actor, src.Ticket, src.Size
	e.Time, e.Expires = now.Unix(), now.Add(ExploreTTL).Unix()
	e.Name = truncateRunes(e.Name, maxExploreName)
	e.Description = truncateRunes(strings.TrimSpace(e.Description), maxExploreDesc)
	for {
		raw, err := SignExploreEntry(e, key)
		if err != nil || len(raw) <= MaxExploreEntry {
			return raw, e, err
		}
		if e.Description == "" {
			return nil, e, exploreErr("does not fit in %d bytes", MaxExploreEntry)
		}
		e.Description = truncateRunes(e.Description, utf8.RuneCountInString(e.Description)*3/4)
	}
}

func truncateRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	r := []rune(s)
	return strings.TrimSpace(string(r[:n]))
}

// MarkExploreAnnounced records that the entry for version of library id went out at at.
func MarkExploreAnnounced(db *sql.DB, id string, version int64, at time.Time) error {
	_, err := db.Exec(`UPDATE explore_published SET announced_at = ?, announced_version = ? WHERE library_id = ?`, at.UnixMilli(), version, id)
	return err
}

// StoreExploreEntry keeps a signed entry heard on the topic when it checks out and is newer than the one held for the
// same publisher and library. It says whether the entry was kept.
func StoreExploreEntry(db *sql.DB, raw []byte, now time.Time) (bool, error) {
	e, err := VerifyExploreEntry(raw, now)
	if err != nil {
		return false, err
	}
	if blocked, err := exploreBlocked(db, e.Publisher, e.Library); err != nil || blocked {
		return false, err
	}
	tags, _ := json.Marshal(e.Tags)
	if e.Tags == nil {
		tags = []byte("[]")
	}
	res, err := db.Exec(`INSERT INTO explore_entries(publisher, library, version, name, description, tags, license, components, actor, ticket, size, time, expires, raw, received_at)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(publisher, library) DO UPDATE SET version = excluded.version, name = excluded.name, description = excluded.description,
		tags = excluded.tags, license = excluded.license, components = excluded.components, actor = excluded.actor, ticket = excluded.ticket,
		size = excluded.size, time = excluded.time, expires = excluded.expires, raw = excluded.raw, received_at = excluded.received_at
		WHERE (excluded.version, excluded.time) > (explore_entries.version, explore_entries.time)`,
		e.Publisher, e.Library, e.Version, e.Name, e.Description, string(tags), e.License, e.Components, e.Actor, e.Ticket, e.Size,
		e.Time, e.Expires, string(raw), now.UnixMilli())
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// ListExploreEntries lists the entries that have not expired, newest first.
func ListExploreEntries(db *sql.DB, now time.Time) ([]ExploreEntry, error) {
	rows, err := db.Query(`SELECT raw FROM explore_entries WHERE expires > ? ORDER BY time DESC`, now.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ExploreEntry{}
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var s SignedExploreEntry
		var e ExploreEntry
		if json.Unmarshal([]byte(raw), &s) == nil && json.Unmarshal([]byte(s.Entry), &e) == nil {
			out = append(out, e)
		}
	}
	return out, rows.Err()
}

// PruneExploreEntries drops the expired entries.
func PruneExploreEntries(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`DELETE FROM explore_entries WHERE expires <= ?`, now.Unix())
	return err
}
