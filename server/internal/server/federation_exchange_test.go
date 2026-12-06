package server

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rsa"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/federation/ap"
	"github.com/leonardo-moraes360/paprika/server/internal/federation/httpsig"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

// fedNode is one Paprika on the federation: a store, its listener on a TLS test server and its Federation.
type fedNode struct {
	s   *Store
	srv *httptest.Server
	h   *ap.Handler
	fed *Federation
	log []string
}

func newFedNode(t *testing.T) *fedNode {
	t.Helper()
	s, _ := openTemp(t)
	if _, err := RecordFederationConsent(s.db, "test"); err != nil {
		t.Fatal(err)
	}
	n := &fedNode{s: s}
	key := newPublisher(t)
	src := &FederationSource{
		DB:        func() *sql.DB { return s.db },
		Publisher: func() (ed25519.PrivateKey, []libpkg.Rotation, error) { return key, nil, nil },
	}
	n.h = &ap.Handler{Source: src, Log: func(m string) { n.log = append(n.log, m) }}
	n.srv = httptest.NewUnstartedServer(n.h)
	n.srv.StartTLS()
	t.Cleanup(n.srv.Close)
	n.h.Base, _ = url.Parse(n.srv.URL)
	hc := ap.NewHTTPClient([]netip.Prefix{netip.MustParsePrefix("127.0.0.0/8")}, n.srv.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs)
	n.fed = &Federation{Source: src, AP: n.h, Client: &ap.Client{HTTP: hc}, Log: n.h.Log}
	n.h.Inbox = n.fed
	return n
}

func (n *fedNode) host() string { return n.h.Base.Host }

func (n *fedNode) tick(t *testing.T) {
	t.Helper()
	n.fed.Tick(context.Background())
}

func countRows(t *testing.T, db *sql.DB, q string, args ...any) int {
	t.Helper()
	var c int
	if err := db.QueryRow(q, args...).Scan(&c); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestFederationFollowDeliverAndWithdraw(t *testing.T) {
	pub, sub := newFedNode(t), newFedNode(t)
	lib := packagedLibrary(t, pub.s)
	if _, err := PublishOutside(pub.s.db, lib, "marca", "MIT", "Leo"); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	// Following brings the newest version at once, read-only, from the outbox.
	l, n, err := sub.fed.FollowLibrary(ctx, sub.s.db, "@marca@"+pub.host())
	if err != nil || n != 1 || l.LibraryID != lib || l.State != followNew || l.LastVersion != 1 {
		t.Fatalf("follow: %+v %d %v", l, n, err)
	}
	if o, _ := libraryOrigin(sub.s.db, lib); o == nil || o.Source != sourcePrefix+pub.h.ActorURL("marca") {
		t.Fatalf("origin: %+v", o)
	}

	// The Follow goes out signed by the instance actor; the publisher answers Accept.
	sub.tick(t)
	if got := countRows(t, pub.s.db, `SELECT COUNT(*) FROM federation_followers WHERE library_id = ? AND paprika = 1`, lib); got != 1 {
		t.Fatalf("follower recorded as a Paprika: %d (log %v)", got, pub.log)
	}
	pub.tick(t)
	if f, _ := ListFollowing(sub.s.db); f[0].State != followAccepted {
		t.Fatalf("accepted: %+v (log %v %v)", f, pub.log, sub.log)
	}

	// A new version reaches the follower through its inbox.
	m := NewMCP(pub.s, "agent:test", nil)
	structured(t, m, "create_nodes", obj("workspaceId", lib, "nodes", []any{obj("type", "frame", "id", "b2", "name", "B2", "width", 10.0, "height", 10.0, "component", true)}))
	if _, err := pub.s.PublishLibrary(lib, "segunda", "user", false); err != nil {
		t.Fatal(err)
	}
	if _, err := pub.s.db.Exec(`UPDATE documents SET description = 'nova' WHERE id = ?`, lib); err != nil {
		t.Fatal(err)
	}
	pub.tick(t)
	if f, _ := ListFollowing(sub.s.db); f[0].LastVersion != 2 {
		t.Fatalf("v2 delivered: %+v (log %v %v)", f, pub.log, sub.log)
	}
	if got := countRows(t, sub.s.db, `SELECT COUNT(*) FROM library_versions WHERE library_id = ?`, lib); got != 2 {
		t.Fatalf("versions here: %d", got)
	}
	if q, _ := QueuedDeliveries(pub.s.db); q != 0 {
		t.Fatalf("queue drained: %d", q)
	}
	pub.tick(t) // nothing new: nothing queued
	if q, _ := QueuedDeliveries(pub.s.db); q != 0 {
		t.Fatalf("nothing to announce again: %d", q)
	}

	// Withdrawing tells the follower, which keeps its copy.
	if _, err := WithdrawOutside(pub.s.db, lib); err != nil {
		t.Fatal(err)
	}
	pub.tick(t)
	if f, _ := ListFollowing(sub.s.db); f[0].WithdrawnAt == 0 {
		t.Fatalf("withdrawn: %+v (log %v %v)", f, pub.log, sub.log)
	}
	if got := countRows(t, pub.s.db, `SELECT COUNT(*) FROM federation_followers`); got != 0 {
		t.Fatalf("followers gone with the Delete: %d", got)
	}

	// Unfollowing sends the Undo and forgets the row; the library stays.
	if err := UnfollowLibrary(sub.s.db, "marca@"+pub.host()); err != nil {
		t.Fatal(err)
	}
	sub.tick(t)
	if f, _ := ListFollowing(sub.s.db); len(f) != 0 {
		t.Fatalf("unfollowed: %+v", f)
	}
	if o, _ := libraryOrigin(sub.s.db, lib); o == nil {
		t.Fatal("the copy stays")
	}
}

func TestFederationInboxRefusals(t *testing.T) {
	pub, other := newFedNode(t), newFedNode(t)
	lib := packagedLibrary(t, pub.s)
	if _, err := PublishOutside(pub.s.db, lib, "marca", "MIT", ""); err != nil {
		t.Fatal(err)
	}
	inbox := pub.h.ActorURL("marca") + "/inbox"
	follow := ap.Follow(other.h.InstanceURL()+"#f1", other.h.InstanceURL(), pub.h.ActorURL("marca"))
	body, _ := json.Marshal(follow)
	key, err := actorKey(other.s.db, "instance")
	if err != nil {
		t.Fatal(err)
	}
	signer := httpsig.Signer{KeyID: other.h.InstanceURL() + "#main-key", Key: key}
	post := func(b []byte, ct string, sign *httpsig.Signer) int {
		req, _ := http.NewRequest(http.MethodPost, inbox, bytes.NewReader(b))
		req.Header.Set("Content-Type", ct)
		if sign != nil {
			if err := sign.SignCavage(req, b); err != nil {
				t.Fatal(err)
			}
		}
		res, err := pub.srv.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if got := post(body, "text/plain", &signer); got != http.StatusUnsupportedMediaType {
		t.Errorf("content type: %d", got)
	}
	if got := post(body, ap.ActivityJSON, nil); got != http.StatusUnauthorized {
		t.Errorf("unsigned: %d", got)
	}
	forged := httpsig.Signer{KeyID: signer.KeyID, Key: mustRSA(t, pub.s.db)}
	if got := post(body, ap.ActivityJSON, &forged); got != http.StatusUnauthorized {
		t.Errorf("forged: %d", got)
	}
	notMine := ap.Follow(other.h.InstanceURL()+"#f2", pub.h.InstanceURL(), pub.h.ActorURL("marca"))
	b2, _ := json.Marshal(notMine)
	if got := post(b2, ap.ActivityJSON, &signer); got != http.StatusUnauthorized {
		t.Errorf("signed by someone else than the actor: %d", got)
	}
	big := append([]byte(`{"type":"Follow","actor":"https://x","pad":"`), bytes.Repeat([]byte("a"), ap.MaxBody)...)
	if got := post(append(big, '"', '}'), ap.ActivityJSON, &signer); got != http.StatusRequestEntityTooLarge {
		t.Errorf("too large: %d", got)
	}
	if got := post(body, ap.ActivityJSON, &signer); got != http.StatusAccepted {
		t.Fatalf("signed follow: %d %v", got, pub.log)
	}
	// An unknown actor's account deletion is dropped without fetching anything.
	del, _ := json.Marshal(ap.Delete("https://gone.example/users/x"))
	if got := post(del, ap.ActivityJSON, nil); got != http.StatusAccepted {
		t.Errorf("unknown delete: %d", got)
	}
	// A version from an actor this instance does not follow is refused.
	create := map[string]any{"id": other.h.InstanceURL() + "#c", "type": "Create", "actor": other.h.InstanceURL(),
		"object": map[string]any{"type": "LibraryVersion", "attributedTo": other.h.InstanceURL()}}
	b3, _ := json.Marshal(create)
	if got := post(b3, ap.ActivityJSON, &signer); got != http.StatusForbidden {
		t.Errorf("unfollowed create: %d", got)
	}

	// Blocking the domain refuses its activities and drops it from the followers.
	if err := Block(pub.s.db, "domain", "127.0.0.1"); err != nil {
		t.Fatal(err)
	}
	if got := countRows(t, pub.s.db, `SELECT COUNT(*) FROM federation_followers`); got != 0 {
		t.Fatalf("blocked follower dropped: %d", got)
	}
	if got := post(body, ap.ActivityJSON, &signer); got != http.StatusForbidden {
		t.Errorf("blocked: %d", got)
	}
	if bs, _ := ListBlocks(pub.s.db); len(bs) != 1 || bs[0].Value != "127.0.0.1" {
		t.Fatalf("blocks: %+v", bs)
	}
	if err := Block(pub.s.db, "domain", "a/b"); err == nil {
		t.Error("not a domain")
	}
	if err := Unblock(pub.s.db, "domain", "127.0.0.1"); err != nil {
		t.Fatal(err)
	}
	if err := Unblock(pub.s.db, "domain", "127.0.0.1"); err == nil {
		t.Error("already unblocked")
	}
}

func mustRSA(t *testing.T, db *sql.DB) *rsa.PrivateKey {
	t.Helper()
	k, err := actorKey(db, "someone-else")
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestFederationPollWithoutAddressAndRetries(t *testing.T) {
	pub := newFedNode(t)
	lib := packagedLibrary(t, pub.s)
	if _, err := PublishOutside(pub.s.db, lib, "marca", "", ""); err != nil {
		t.Fatal(err)
	}
	// A consumer without a public address: AP is nil, the Follow is never sent and the outbox is read.
	sub := newFedNode(t)
	sub.fed.AP = nil
	sub.h.Inbox = nil
	ctx := context.Background()
	if _, n, err := sub.fed.FollowLibrary(ctx, sub.s.db, "marca@"+pub.host()); err != nil || n != 1 {
		t.Fatalf("follow: %d %v", n, err)
	}
	sub.tick(t)
	f, _ := ListFollowing(sub.s.db)
	if f[0].State != followPolling || countRows(t, pub.s.db, `SELECT COUNT(*) FROM federation_followers`) != 0 {
		t.Fatalf("polling, no Follow sent: %+v", f)
	}
	m := NewMCP(pub.s, "agent:test", nil)
	structured(t, m, "create_nodes", obj("workspaceId", lib, "nodes", []any{obj("type", "frame", "id", "b2", "name", "B2", "width", 10.0, "height", 10.0, "component", true)}))
	if _, err := pub.s.PublishLibrary(lib, "segunda", "user", false); err != nil {
		t.Fatal(err)
	}
	sub.tick(t) // polled a moment ago: not due
	if f, _ := ListFollowing(sub.s.db); f[0].LastVersion != 1 {
		t.Fatalf("not due yet: %+v", f)
	}
	later := time.Now().Add(pollEvery + time.Minute)
	sub.fed.Now = func() time.Time { return later }
	sub.tick(t)
	if f, _ := ListFollowing(sub.s.db); f[0].LastVersion != 2 {
		t.Fatalf("polled: %+v %v", f, sub.log)
	}

	// A delivery to a server that fails is tried again later, then dropped after maxAttempts.
	down := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusServiceUnavailable) }))
	defer down.Close()
	if err := pub.fed.enqueue(ctx, pub.s.db, "instance", down.URL+"/inbox", map[string]any{"type": "Note"}); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	pub.fed.Now = func() time.Time { return now }
	for i := range maxAttempts {
		pub.tick(t)
		if q, _ := QueuedDeliveries(pub.s.db); (i < maxAttempts-1) != (q == 1) {
			t.Fatalf("attempt %d: queued %d", i+1, q)
		}
		now = now.Add(13 * time.Hour)
	}
	gone := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusGone) }))
	defer gone.Close()
	_ = pub.fed.enqueue(ctx, pub.s.db, "instance", gone.URL+"/inbox", map[string]any{"type": "Note"})
	pub.tick(t)
	if q, _ := QueuedDeliveries(pub.s.db); q != 0 {
		t.Fatalf("a 410 is final: %d", q)
	}
}

func TestBackoff(t *testing.T) {
	if backoff(0) != 30*time.Second || backoff(3) != 4*time.Minute || backoff(20) != 12*time.Hour {
		t.Fatal(backoff(0), backoff(3), backoff(20))
	}
}
