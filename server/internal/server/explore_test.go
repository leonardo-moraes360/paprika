package server

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

func TestExploreConsentIsSeparateFromFederation(t *testing.T) {
	s, _ := openTemp(t)
	if _, err := RecordFederationConsent(s.db, "cli:ana"); err != nil {
		t.Fatal(err)
	}
	if c, _ := ReadExploreConsent(s.db); c.Current() {
		t.Fatal("turning federation on does not turn Explore on")
	}
	c, err := RecordExploreConsent(s.db, "cli:ana")
	if err != nil || !c.Current() || c.Version != ExploreConsentVersion {
		t.Fatalf("%+v %v", c, err)
	}
	if err := RevokeExploreConsent(s.db); err != nil {
		t.Fatal(err)
	}
	if c, _ := ReadExploreConsent(s.db); c != nil {
		t.Fatal("off")
	}
	if c, _ := ReadFederationConsent(s.db); !c.Current() {
		t.Fatal("federation stays on")
	}
}

func TestExplorePublishBuildStore(t *testing.T) {
	s, _ := openTemp(t)
	lib := packagedLibrary(t, s)
	key := newPublisher(t)
	now := time.Now()
	if err := PublishToExplore(s.db, lib, []string{"Bad Tag"}, ""); !errors.Is(err, ErrBadExploreTag) {
		t.Fatalf("tag: %v", err)
	}
	if err := PublishToExplore(s.db, lib, nil, "MIT; x"); err == nil {
		t.Fatal("license must be SPDX")
	}
	if err := PublishToExplore(s.db, s.DocID(), nil, ""); !errors.Is(err, ErrNotLibrary) {
		t.Fatalf("workspace: %v", err)
	}
	if err := PublishToExplore(s.db, lib, []string{"ui", "UI", " design-system "}, "MIT"); err != nil {
		t.Fatal(err)
	}
	pubs, _ := ListExplorePublished(s.db)
	if len(pubs) != 1 || strings.Join(pubs[0].Tags, ",") != "ui,design-system" {
		t.Fatalf("published: %+v", pubs)
	}
	if due, _ := DueExploreAnnouncements(s.db, now); len(due) != 1 {
		t.Fatalf("due at once: %v", due)
	}

	raw, e, err := BuildExploreEntry(s.db, lib, ExploreSource{Ticket: "blobticket", Size: 1234, Actor: "https://fed.example.org/fed/libraries/marca"}, key, now)
	if err != nil {
		t.Fatal(err)
	}
	if e.Name != "Marca" || e.Version != 1 || e.Components != 1 || e.License != "MIT" || e.Ticket != "blobticket" || len(raw) > MaxExploreEntry {
		t.Fatalf("entry: %+v (%d bytes)", e, len(raw))
	}
	if err := MarkExploreAnnounced(s.db, lib, e.Version, now); err != nil {
		t.Fatal(err)
	}
	if due, _ := DueExploreAnnouncements(s.db, now.Add(time.Hour)); len(due) != 0 {
		t.Fatalf("not due again within a day: %v", due)
	}
	if due, _ := DueExploreAnnouncements(s.db, now.Add(25*time.Hour)); len(due) != 1 {
		t.Fatalf("due again after a day: %v", due)
	}

	// Another instance keeps it when it checks out, and only a newer one replaces it.
	other, _ := openTemp(t)
	if kept, err := StoreExploreEntry(other.db, raw, now); err != nil || !kept {
		t.Fatalf("store: %v %v", kept, err)
	}
	if kept, _ := StoreExploreEntry(other.db, raw, now); kept {
		t.Fatal("the same entry again is not news")
	}
	older, _, _ := BuildExploreEntry(s.db, lib, ExploreSource{}, key, now.Add(-time.Minute))
	if kept, _ := StoreExploreEntry(other.db, older, now); kept {
		t.Fatal("an older entry does not replace a newer one")
	}
	newer, _, _ := BuildExploreEntry(s.db, lib, ExploreSource{}, key, now.Add(time.Minute))
	if kept, _ := StoreExploreEntry(other.db, newer, now.Add(time.Minute)); !kept {
		t.Fatal("announced again: newer")
	}
	got, _ := ListExploreEntries(other.db, now)
	if len(got) != 1 || got[0].Ticket != "" || got[0].Library != lib {
		t.Fatalf("list: %+v", got)
	}
	if err := PruneExploreEntries(other.db, now.Add(ExploreTTL+2*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got, _ := ListExploreEntries(other.db, now); len(got) != 0 {
		t.Fatalf("expired entries pruned: %+v", got)
	}

	if err := WithdrawFromExplore(s.db, lib); err != nil {
		t.Fatal(err)
	}
	if err := WithdrawFromExplore(s.db, lib); !errors.Is(err, ErrNotInExplore) {
		t.Fatalf("twice: %v", err)
	}
}

func TestVerifyExploreEntryRefusals(t *testing.T) {
	key := newPublisher(t)
	now := time.Now()
	base := ExploreEntry{V: 1, Library: "lib", Version: 1, Name: "Marca", Time: now.Unix(), Expires: now.Add(time.Hour).Unix()}
	base.Publisher = publisherOf(key)
	sign := func(e ExploreEntry) []byte {
		raw, err := SignExploreEntry(e, key)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	if _, err := VerifyExploreEntry(sign(base), now); err != nil {
		t.Fatalf("good: %v", err)
	}
	var s SignedExploreEntry
	_ = json.Unmarshal(sign(base), &s)
	s.Entry = strings.Replace(s.Entry, "Marca", "Marca!", 1)
	tampered, _ := json.Marshal(s)
	mut := func(f func(*ExploreEntry)) []byte {
		e := base
		f(&e)
		return sign(e)
	}
	for name, raw := range map[string][]byte{
		"tampered":     tampered,
		"other key":    mut(func(e *ExploreEntry) { e.Publisher = publisherOf(newPublisher(t)) }),
		"expired":      mut(func(e *ExploreEntry) { e.Expires = now.Add(-time.Second).Unix() }),
		"too long ttl": mut(func(e *ExploreEntry) { e.Expires = now.Add(40 * 24 * time.Hour).Unix() }),
		"future":       mut(func(e *ExploreEntry) { e.Time = now.Add(time.Hour).Unix() }),
		"no name":      mut(func(e *ExploreEntry) { e.Name = "" }),
		"bad tag":      mut(func(e *ExploreEntry) { e.Tags = []string{"Bad Tag"} }),
		"http actor":   mut(func(e *ExploreEntry) { e.Actor = "ftp://x" }),
		"too large":    mut(func(e *ExploreEntry) { e.Description = strings.Repeat("a", MaxExploreEntry) }),
		"version 2":    mut(func(e *ExploreEntry) { e.V = 2 }),
	} {
		if _, err := VerifyExploreEntry(raw, now); !errors.Is(err, ErrBadExploreItem) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// A package manifest's signature (no domain string) never passes for an entry.
	body, _ := json.Marshal(base)
	bare, _ := json.Marshal(SignedExploreEntry{Entry: string(body), Sig: rawSig(key, body)})
	if _, err := VerifyExploreEntry(bare, now); err == nil {
		t.Error("signature without the Explore domain accepted")
	}
}

func TestBuildExploreEntryShrinksTheDescription(t *testing.T) {
	s, _ := openTemp(t)
	lib := packagedLibrary(t, s)
	if _, err := s.db.Exec(`UPDATE documents SET description = ? WHERE id = ?`, strings.Repeat("ção ", 400), lib); err != nil {
		t.Fatal(err)
	}
	if err := PublishToExplore(s.db, lib, nil, ""); err != nil {
		t.Fatal(err)
	}
	raw, e, err := BuildExploreEntry(s.db, lib, ExploreSource{Ticket: strings.Repeat("t", 2500)}, newPublisher(t), time.Now())
	if err != nil || len(raw) > MaxExploreEntry || e.Description == "" {
		t.Fatalf("%d bytes, %q, %v", len(raw), e.Description, err)
	}
	if _, err := VerifyExploreEntry(raw, time.Now()); err != nil {
		t.Fatal(err)
	}
}

func publisherOf(key ed25519.PrivateKey) string {
	return libpkg.PublisherID(key.Public().(ed25519.PublicKey))
}

func rawSig(key ed25519.PrivateKey, body []byte) string {
	return base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, body))
}
