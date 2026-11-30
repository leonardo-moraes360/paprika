package server

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func startResume(t *testing.T) (*Store, string, context.Context) {
	t.Helper()
	s, _ := openTemp(t)
	seedPages(t, s)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	return s, srv.URL, ctx
}

func resumeView(id string, since int64, epoch float64, extra string) string {
	return fmt.Sprintf(`{"type":"view","workspaceId":%q,"since":%d,"epoch":%v%s,"reqId":"r"}`, id, since, epoch, extra)
}

func TestWebSocketResumeSendsOnlyWhatChanged(t *testing.T) {
	s, url, ctx := startResume(t)
	id := s.DocID()
	tab := dialPages(t, ctx, url)
	tab.send(fmt.Sprintf(`{"type":"view","workspaceId":%q,"reqId":"v"}`, id))
	var cache deltaModel
	m := tab.next("doc")
	cache.snapshot(m.Obj("doc"), int64(m.Num("version")))
	ack := tab.next("ack")
	epoch := ack.Num("epoch")
	if epoch == 0 || ack.Bool("resumed") {
		t.Fatalf("first ack: %s", jsonv.Stringify(ack, ""))
	}
	tab.c.CloseNow()

	for _, ops := range []string{
		`[{"op":"update","id":"r1","props":{"opacity":0.5}}]`,
		`[{"op":"create","parentId":"f1","node":{"type":"rect","id":"r3"}}]`,
		`[{"op":"delete","id":"r2"}]`,
		`[{"op":"update","id":"r3","props":{"opacity":0.2}}]`,
	} {
		if _, err := s.Apply(parseOps(t, ops), "agent:x", "w"); err != nil {
			t.Fatal(err)
		}
	}

	again := dialPages(t, ctx, url)
	again.send(resumeView(id, cache.version, epoch, ""))
	d := again.next("delta", "doc")
	if d.Str("type") != "delta" {
		t.Fatalf("want a resume delta, got %s", jsonv.Stringify(d, ""))
	}
	if set := d.Obj("nodes").Obj("set"); set.Len() != 4 || !set.Has("r1") || !set.Has("r3") || !set.Has("f1") || !set.Has("f2") {
		t.Fatalf("set: %s", jsonv.Stringify(d, ""))
	}
	if !slices.Equal(d.Obj("nodes").Strings("del"), []string{"r2"}) {
		t.Fatalf("del: %s", jsonv.Stringify(d, ""))
	}
	cache.apply(t, jsonv.Stringify(d, ""))
	if a := again.next("ack"); !a.Bool("resumed") || int64(a.Num("version")) != s.Version() {
		t.Fatalf("ack: %s", jsonv.Stringify(a, ""))
	}
	if got, want := jsonv.Stringify(core.Nodes(cache.doc), ""), jsonv.Stringify(core.Nodes(s.Doc()), ""); got != want {
		t.Fatalf("cache after resume differs:\n%s\n%s", got, want)
	}

	same := dialPages(t, ctx, url)
	same.send(resumeView(id, s.Version(), epoch, ""))
	if d := same.next("delta", "doc"); d.Str("type") != "delta" || d.Has("nodes") || int64(d.Num("base")) != s.Version() {
		t.Fatalf("unchanged: %s", jsonv.Stringify(d, ""))
	}
}

func TestWebSocketResumeFallsBackToTheSnapshot(t *testing.T) {
	s, url, ctx := startResume(t)
	id := s.DocID()
	epoch := float64(s.DocEpoch(id))
	since := s.Version()
	for i := range 3 {
		if _, err := s.Apply(parseOps(t, fmt.Sprintf(`[{"op":"update","id":"r1","props":{"opacity":0.%d}}]`, i+1)), "agent:x", "w"); err != nil {
			t.Fatal(err)
		}
	}
	for name, view := range map[string]string{
		"wrong epoch": resumeView(id, since, epoch+1, ""),
		"no epoch":    fmt.Sprintf(`{"type":"view","workspaceId":%q,"since":%d,"reqId":"r"}`, id, since),
		"ahead":       resumeView(id, s.Version()+5, epoch, ""),
		"partial tab": resumeView(id, since, epoch, `,"cachedPages":["p1"]`),
	} {
		tab := dialPages(t, ctx, url)
		tab.send(view)
		if m := tab.next("delta", "doc"); m.Str("type") != "doc" {
			t.Fatalf("%s: want the snapshot, got %s", name, jsonv.Stringify(m, ""))
		}
		if a := tab.next("ack"); a.Bool("resumed") {
			t.Fatalf("%s: ack says resumed", name)
		}
	}
	if _, err := s.DB().Exec(`DELETE FROM doc_changes WHERE doc_id = ? AND version = ?`, id, since+2); err != nil {
		t.Fatal(err)
	}
	tab := dialPages(t, ctx, url)
	tab.send(resumeView(id, since, epoch, ""))
	if m := tab.next("delta", "doc"); m.Str("type") != "doc" {
		t.Fatalf("a gap in the log: want the snapshot, got %s", jsonv.Stringify(m, ""))
	}
}

func TestWebSocketResumeOfCachedPages(t *testing.T) {
	s, url, ctx := startResume(t)
	id := s.DocID()
	if _, err := s.Apply(parseOps(t, `[
		{"op":"create","parentId":"p2","node":{"type":"frame","id":"btn","component":true,"children":[]}},
		{"op":"create","parentId":"btn","node":{"type":"rect","id":"btn-bg"}}
	]`), "user", "lib"); err != nil {
		t.Fatal(err)
	}
	tab := dialPages(t, ctx, url)
	tab.send(`{"type":"hello","renderer":"dom","pages":true,"reqId":"h"}`)
	tab.send(fmt.Sprintf(`{"type":"view","workspaceId":%q,"pageId":"p1","reqId":"v"}`, id))
	var cache deltaModel
	m := tab.next("doc")
	cache.snapshot(m.Obj("doc"), int64(m.Num("version")))
	epoch := tab.next("ack").Num("epoch")
	tab.c.CloseNow()

	for _, ops := range []string{
		`[{"op":"move","id":"f2","parentId":"p1"}]`,
		`[{"op":"update","id":"btn-bg","props":{"opacity":0.3}}]`,
		`[{"op":"create","parentId":"f1","node":{"type":"frame","id":"use","instanceOf":"btn","children":[]}}]`,
		`[{"op":"create","parentId":"p2","node":{"type":"rect","id":"far"}}]`,
		`[{"op":"delete","id":"r1"}]`,
	} {
		if _, err := s.Apply(parseOps(t, ops), "agent:x", "w"); err != nil {
			t.Fatal(err)
		}
	}

	again := dialPages(t, ctx, url)
	again.send(`{"type":"hello","renderer":"dom","pages":true,"reqId":"h"}`)
	again.send(resumeView(id, cache.version, epoch, `,"cachedPages":["p1"]`))
	d := again.next("delta", "doc")
	if d.Str("type") != "delta" || !slices.Equal(d.Strings("loaded"), []string{"p1"}) {
		t.Fatalf("resume of p1: %s", jsonv.Stringify(d, ""))
	}
	if set := d.Obj("nodes").Obj("set"); set.Has("far") || !set.Has("r2") || !set.Has("btn-bg") {
		t.Fatalf("set: %s", jsonv.Stringify(d, ""))
	}
	cache.apply(t, jsonv.Stringify(d, ""))
	head := s.Doc()
	c := computeClosure(head, []string{"p1"})
	for nid := range c.nodes {
		got, want := core.Nodes(cache.doc).Obj(nid), core.Nodes(head).Obj(nid)
		if jsonv.Stringify(got, "") != jsonv.Stringify(want, "") {
			t.Errorf("node %s: cache %s, head %s", nid, jsonv.Stringify(got, ""), jsonv.Stringify(want, ""))
		}
	}
	if core.Nodes(cache.doc).Has("r1") {
		t.Error("r1 was deleted")
	}

	if _, err := s.Apply(parseOps(t, `[{"op":"update","id":"far","props":{"opacity":0.4}},{"op":"update","id":"r2","props":{"opacity":0.6}}]`), "agent:x", "w"); err != nil {
		t.Fatal(err)
	}
	again.next("ack")
	live := again.next("delta")
	if set := live.Obj("nodes").Obj("set"); set.Has("far") || !set.Has("r2") {
		t.Fatalf("deltas after a resume follow the cached pages: %s", jsonv.Stringify(live, ""))
	}
}
