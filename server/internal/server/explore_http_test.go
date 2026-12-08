package server

import (
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestExploreHTTP(t *testing.T) {
	src, _ := openTemp(t)
	lib := packagedLibrary(t, src)
	key := newPublisher(t)
	now := time.Now()
	if err := PublishToExplore(src.db, lib, []string{"ui"}, "MIT"); err != nil {
		t.Fatal(err)
	}
	pkg, _, err := ExportLibraryPackage(src.db, lib, PackageOptions{}, key)
	if err != nil {
		t.Fatal(err)
	}
	entry, e, err := BuildExploreEntry(src.db, lib, ExploreSource{Ticket: "good", Size: int64(len(pkg))}, key, now)
	if err != nil {
		t.Fatal(err)
	}

	dst, _ := openTemp(t)
	if kept, err := StoreExploreEntry(dst.db, entry, now); err != nil || !kept {
		t.Fatalf("store: %v %v", kept, err)
	}
	dst.SetOutside(Outside{FetchExplore: exploreFetcher(map[string][]byte{"good": pkg})})
	srv, err := StartHTTP(dst, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	id := e.Publisher + "/" + lib

	// Off: nothing to search or install.
	if status, body, _ := httpDo(t, srv, "GET", "/api/explore", nil, ""); status != 409 || !strings.Contains(body, `"off":true`) {
		t.Fatalf("search while off: %d %s", status, body)
	}
	if status, _, _ := httpDo(t, srv, "POST", "/api/explore/install", nil, `{"exploreId":"`+id+`"}`); status != 409 {
		t.Fatalf("install while off: %d", status)
	}
	if status, _, _ := httpDo(t, srv, "POST", "/api/community/explore/consent", nil, `{"version":1,"understood":true}`); status != 200 {
		t.Fatalf("consent: %d", status)
	}

	search := func(q string) []any {
		t.Helper()
		status, body, _ := httpDo(t, srv, "GET", "/api/explore"+q, nil, "")
		if status != 200 {
			t.Fatalf("search %s: %d %s", q, status, body)
		}
		v, _ := jsonv.Parse([]byte(body))
		return v.(*jsonv.Object).Arr("entries")
	}
	got := search("?q=marca")
	if len(got) != 1 {
		t.Fatalf("search: %v", got)
	}
	first := got[0].(*jsonv.Object)
	if first.Str("exploreId") != id || !first.Bool("untrusted") || first.Bool("installed") {
		t.Fatalf("entry: %v", first)
	}
	if len(search("?tag=charts")) != 0 {
		t.Fatal("tag filter")
	}

	status, body, _ := httpDo(t, srv, "POST", "/api/explore/install", nil, `{"exploreId":"`+id+`"}`)
	if status != 200 || !strings.Contains(body, `"libraryId":"`+lib+`"`) {
		t.Fatalf("install: %d %s", status, body)
	}
	if !search("?q=marca")[0].(*jsonv.Object).Bool("installed") {
		t.Fatal("installed flag")
	}

	// Blocking the publisher hides the entry; an agent's token may not block or announce.
	block := `{"kind":"publisher","value":"` + e.Publisher + `","reason":"spam"}`
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/block", map[string]string{"Authorization": "Bearer ppk_x"}, block); status != 403 {
		t.Fatalf("agent block: %d", status)
	}
	status, body, _ = httpDo(t, srv, "POST", "/api/explore/block", nil, block)
	ex, _ := communityState(t, body)
	if status != 200 || len(ex.Arr("blocks")) != 1 || len(search("")) != 0 {
		t.Fatalf("block: %d %s", status, body)
	}
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/unblock", nil, block); status != 200 {
		t.Fatalf("unblock: %d", status)
	}
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/unblock", nil, block); status != 404 {
		t.Fatalf("unblock twice: %d", status)
	}

	// Announcing needs a local, published library: the installed one comes from outside.
	if status, body, _ = httpDo(t, srv, "POST", "/api/explore/publish", nil, `{"libraryId":"`+lib+`","tags":["ui"]}`); status != 409 {
		t.Fatalf("publish a library from outside: %d %s", status, body)
	}
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/publish", nil, `{"libraryId":"`+dst.DocID()+`"}`); status != 422 {
		t.Fatalf("publish a workspace: %d", status)
	}
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/withdraw", nil, `{"libraryId":"`+lib+`"}`); status != 404 {
		t.Fatalf("withdraw what is not announced: %d", status)
	}

	// Block lists: a bad URL or key is refused, a good one shows in the state and goes away.
	if status, _, _ = httpDo(t, srv, "POST", "/api/explore/blocklists/subscribe", nil, `{"url":"http://x.example/l.json","key":"`+e.Publisher+`"}`); status != 422 {
		t.Fatalf("http list: %d", status)
	}
	listURL := `https://lists.example.org/paprika.json`
	status, body, _ = httpDo(t, srv, "POST", "/api/explore/blocklists/subscribe", nil, `{"url":"`+listURL+`","key":"`+e.Publisher+`"}`)
	ex, _ = communityState(t, body)
	// The block above dropped the entry it hid: nothing heard is left until it is announced again.
	if status != 200 || len(ex.Arr("blocklists")) != 1 || int(ex.Num("heard")) != 0 {
		t.Fatalf("subscribe: %d %s", status, body)
	}
	status, body, _ = httpDo(t, srv, "POST", "/api/explore/blocklists/unsubscribe", nil, `{"url":"`+listURL+`"}`)
	if ex, _ = communityState(t, body); status != 200 || len(ex.Arr("blocklists")) != 0 {
		t.Fatalf("unsubscribe: %d %s", status, body)
	}
}

func TestExplorePublishHTTP(t *testing.T) {
	s, _ := openTemp(t)
	lib := packagedLibrary(t, s)
	if _, err := RecordExploreConsent(s.db, "cli:ana"); err != nil {
		t.Fatal(err)
	}
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	if status, _, _ := httpDo(t, srv, "POST", "/api/explore/publish", nil, `{"libraryId":"`+lib+`","tags":["Bad Tag"]}`); status != 422 {
		t.Fatalf("bad tag: %d", status)
	}
	status, body, _ := httpDo(t, srv, "POST", "/api/explore/publish", nil, `{"libraryId":"`+lib+`","tags":["ui","forms"],"license":"MIT"}`)
	ex, _ := communityState(t, body)
	if status != 200 || len(ex.Arr("published")) != 1 {
		t.Fatalf("publish: %d %s", status, body)
	}
	status, body, _ = httpDo(t, srv, "POST", "/api/explore/withdraw", nil, `{"libraryId":"`+lib+`"}`)
	if ex, _ = communityState(t, body); status != 200 || len(ex.Arr("published")) != 0 {
		t.Fatalf("withdraw: %d %s", status, body)
	}
}
