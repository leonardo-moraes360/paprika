package server

import (
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func signedEntry(t *testing.T, key ed25519.PrivateKey, lib, name, desc string, tags []string, now time.Time) []byte {
	t.Helper()
	raw, err := SignExploreEntry(ExploreEntry{V: 1, Publisher: publisherOf(key), Library: lib, Version: 1, Name: name,
		Description: desc, Tags: tags, Components: 3, Time: now.Unix(), Expires: now.Add(ExploreTTL).Unix()}, key)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func names(es []ExploreEntry) []string {
	out := []string{}
	for _, e := range es {
		out = append(out, e.Name)
	}
	return out
}

func TestSearchExploreEntries(t *testing.T) {
	s, _ := openTemp(t)
	now := time.Now()
	a, b := newPublisher(t), newPublisher(t)
	for _, raw := range [][]byte{
		signedEntry(t, a, "l1", "Botões da Marca", "Botões e ícones", []string{"ui"}, now),
		signedEntry(t, a, "l2", "Gráficos", "Barras e linhas para painéis", []string{"charts"}, now.Add(-time.Minute)),
		signedEntry(t, b, "l3", "Formulários", "Campos, botões de envio", []string{"ui", "forms"}, now.Add(-2*time.Minute)),
	} {
		if ok, err := StoreExploreEntry(s.db, raw, now); !ok || err != nil {
			t.Fatalf("store: %v %v", ok, err)
		}
	}
	got := func(q ExploreSearch) []string {
		t.Helper()
		es, err := SearchExploreEntries(s.db, q, now)
		if err != nil {
			t.Fatal(err)
		}
		return names(es)
	}
	if n := got(ExploreSearch{}); len(n) != 3 || n[0] != "Botões da Marca" {
		t.Fatalf("all, newest first: %v", n)
	}
	// Prefixes, without accents, best match first: the name weighs more than the description.
	if n := got(ExploreSearch{Query: "botoes"}); len(n) != 2 || n[0] != "Botões da Marca" {
		t.Fatalf("botoes: %v", n)
	}
	if n := got(ExploreSearch{Query: "pain"}); len(n) != 1 || n[0] != "Gráficos" {
		t.Fatalf("prefix: %v", n)
	}
	if n := got(ExploreSearch{Query: "botões", Tag: "forms"}); len(n) != 1 || n[0] != "Formulários" {
		t.Fatalf("tag: %v", n)
	}
	if n := got(ExploreSearch{Tag: "UI"}); len(n) != 2 {
		t.Fatalf("tag only: %v", n)
	}
	if n := got(ExploreSearch{Query: `"); DROP TABLE x; --`}); len(n) != 0 {
		t.Fatalf("odd input is just words: %v", n)
	}
	// A newer version replaces the indexed text.
	newer, _ := SignExploreEntry(ExploreEntry{V: 1, Publisher: publisherOf(a), Library: "l2", Version: 2, Name: "Mapas",
		Time: now.Unix(), Expires: now.Add(ExploreTTL).Unix()}, a)
	if ok, _ := StoreExploreEntry(s.db, newer, now); !ok {
		t.Fatal("newer")
	}
	if n := got(ExploreSearch{Query: "graficos"}); len(n) != 0 {
		t.Fatalf("old text left the index: %v", n)
	}
	if n := got(ExploreSearch{Query: "mapas"}); len(n) != 1 {
		t.Fatalf("new text: %v", n)
	}
	// Expired entries are not found, and pruning keeps the index in step.
	later := now.Add(ExploreTTL + time.Hour)
	if es, _ := SearchExploreEntries(s.db, ExploreSearch{Query: "botoes"}, later); len(es) != 0 {
		t.Fatalf("expired: %v", names(es))
	}
	if err := PruneExploreEntries(s.db, later); err != nil {
		t.Fatal(err)
	}
	var n int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM explore_entries_fts WHERE explore_entries_fts MATCH 'botoes*'`).Scan(&n)
	if n != 0 {
		t.Fatalf("index after prune: %d", n)
	}
}

func TestExploreBlocks(t *testing.T) {
	s, _ := openTemp(t)
	now := time.Now()
	a, b := newPublisher(t), newPublisher(t)
	for _, raw := range [][]byte{
		signedEntry(t, a, "l1", "Um", "", nil, now),
		signedEntry(t, a, "l2", "Dois", "", nil, now),
		signedEntry(t, b, "l3", "Três", "", nil, now),
	} {
		if _, err := StoreExploreEntry(s.db, raw, now); err != nil {
			t.Fatal(err)
		}
	}
	if err := AddExploreBlock(s.db, ExploreBlock{Kind: "node", Value: "x"}, now); !errors.Is(err, ErrBadBlock) {
		t.Fatalf("kind: %v", err)
	}
	if err := AddExploreBlock(s.db, ExploreBlock{Kind: BlockLibrary, Value: "l1"}, now); !errors.Is(err, ErrBadBlock) {
		t.Fatalf("library without publisher: %v", err)
	}
	if err := AddExploreBlock(s.db, ExploreBlock{Kind: BlockLibrary, Value: publisherOf(a) + "/l1", Reason: "spam"}, now); err != nil {
		t.Fatal(err)
	}
	all, _ := SearchExploreEntries(s.db, ExploreSearch{}, now)
	if len(all) != 2 {
		t.Fatalf("library block drops it: %v", names(all))
	}
	if ok, _ := StoreExploreEntry(s.db, signedEntry(t, a, "l1", "Um", "", nil, now.Add(time.Second)), now); ok {
		t.Fatal("a blocked library is not stored again")
	}
	if err := AddExploreBlock(s.db, ExploreBlock{Kind: BlockPublisher, Value: publisherOf(b)}, now); err != nil {
		t.Fatal(err)
	}
	if all, _ = SearchExploreEntries(s.db, ExploreSearch{}, now); len(all) != 1 || all[0].Name != "Dois" {
		t.Fatalf("publisher block: %v", names(all))
	}
	pubs, libs, _ := BlockedPublishers(s.db)
	if len(pubs) != 1 || len(libs) != 1 {
		t.Fatalf("for the sidecar: %v %v", pubs, libs)
	}
	if ok, _ := RemoveExploreBlock(s.db, BlockPublisher, publisherOf(b)); !ok {
		t.Fatal("unblock")
	}
	if ok, _ := StoreExploreEntry(s.db, signedEntry(t, b, "l3", "Três", "", nil, now), now); !ok {
		t.Fatal("unblocked publisher is heard again")
	}
}

func TestBlocklists(t *testing.T) {
	s, _ := openTemp(t)
	now := time.Now()
	list, spammer, other := newPublisher(t), newPublisher(t), newPublisher(t)
	url := "https://lists.example.org/paprika.json"
	if _, err := StoreExploreEntry(s.db, signedEntry(t, spammer, "s1", "Spam", "", nil, now), now); err != nil {
		t.Fatal(err)
	}
	if err := SubscribeBlocklist(s.db, "http://lists.example.org/x", publisherOf(list), now); !errors.Is(err, ErrBadBlocklist) {
		t.Fatalf("http: %v", err)
	}
	if err := SubscribeBlocklist(s.db, url, publisherOf(list), now); err != nil {
		t.Fatal(err)
	}
	if due, _ := DueBlocklists(s.db, now); len(due) != 1 {
		t.Fatalf("due at once: %v", due)
	}
	v1, err := SignBlocklist(testList(now, ExploreBlock{Kind: BlockPublisher, Value: publisherOf(spammer), Reason: "spam"}), list)
	if err != nil {
		t.Fatal(err)
	}
	// Signed by another key, or tampered with: refused, and recorded.
	forged, _ := SignBlocklist(testList(now), other)
	if _, err := ApplyBlocklist(s.db, url, forged, now); !errors.Is(err, ErrBadBlocklist) {
		t.Fatalf("other key: %v", err)
	}
	var w SignedBlocklist
	_ = json.Unmarshal(v1, &w)
	w.List = `{"v":1,"name":"x","issued":1,"entries":[]}`
	tampered, _ := json.Marshal(w)
	if _, err := ApplyBlocklist(s.db, url, tampered, now); !errors.Is(err, ErrBadBlocklist) {
		t.Fatalf("tampered: %v", err)
	}
	subs, _ := ListBlocklists(s.db)
	if subs[0].LastError == "" {
		t.Fatal("the failure shows")
	}
	if _, err := ApplyBlocklist(s.db, url, v1, now); err != nil {
		t.Fatal(err)
	}
	if all, _ := SearchExploreEntries(s.db, ExploreSearch{}, now); len(all) != 0 {
		t.Fatalf("the list hides the spammer: %v", names(all))
	}
	subs, _ = ListBlocklists(s.db)
	if subs[0].Entries != 1 || subs[0].LastError != "" || subs[0].Name != "test list" {
		t.Fatalf("subscription: %+v", subs[0])
	}
	if due, _ := DueBlocklists(s.db, now.Add(time.Hour)); len(due) != 0 {
		t.Fatal("not due within a day")
	}
	// An older list cannot lift the blocks; a newer one replaces them.
	old, _ := SignBlocklist(testList(now.Add(-time.Hour)), list)
	if _, err := ApplyBlocklist(s.db, url, old, now); !errors.Is(err, ErrStaleBlocklist) {
		t.Fatalf("stale: %v", err)
	}
	v2, _ := SignBlocklist(testList(now.Add(time.Minute)), list)
	if _, err := ApplyBlocklist(s.db, url, v2, now.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if bs, _ := ListExploreBlocks(s.db); len(bs) != 0 {
		t.Fatalf("v2 lifted the block: %v", bs)
	}
	// The person's own blocks stay when a list goes.
	_ = AddExploreBlock(s.db, ExploreBlock{Kind: BlockPublisher, Value: publisherOf(other)}, now)
	if err := UnsubscribeBlocklist(s.db, url); err != nil {
		t.Fatal(err)
	}
	if err := UnsubscribeBlocklist(s.db, url); !errors.Is(err, ErrNoBlocklist) {
		t.Fatalf("twice: %v", err)
	}
	if bs, _ := ListExploreBlocks(s.db); len(bs) != 1 || bs[0].Source != "" {
		t.Fatalf("own block stays: %v", bs)
	}
}

func testList(issued time.Time, entries ...ExploreBlock) Blocklist {
	return Blocklist{Name: "test list", Issued: issued.Unix(), Entries: entries}
}
