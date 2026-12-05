//go:build fedlab

package lab

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/federation/httpsig"
)

type server struct {
	inbox  string
	name   string
	host   string
	token  string
	user   string
	userID string
}

type row struct {
	Scenario string `json:"scenario"`
	Server   string `json:"server"`
	Result   string `json:"result"`
}

var report []row

func record(t *testing.T, scenario, srv, format string, args ...any) {
	r := row{scenario, srv, fmt.Sprintf(format, args...)}
	report = append(report, r)
	t.Logf("%-28s %-10s %s", scenario, srv, r.Result)
}

func tokens(t *testing.T) map[string]string {
	b, err := os.ReadFile("tokens.env")
	if err != nil {
		t.Fatalf("tokens.env missing: run ./lab.sh users: %v", err)
	}
	out := map[string]string{}
	for line := range strings.SplitSeq(string(b), "\n") {
		if k, v, ok := strings.Cut(strings.TrimSpace(line), "="); ok {
			out[k] = v
		}
	}
	return out
}

func (l *lab) api(ctx context.Context, s *server, method, path string, form url.Values, out any) (int, error) {
	var body io.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, "https://"+s.host+path, body)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+s.token)
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	resp, err := l.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if out != nil && resp.StatusCode < 300 {
		if err := json.Unmarshal(b, out); err != nil {
			return resp.StatusCode, fmt.Errorf("%s %s: %w: %s", method, path, err, truncate(b, 200))
		}
	}
	return resp.StatusCode, nil
}

func (l *lab) resolveAccount(ctx context.Context, s *server, handle string) (string, error) {
	var res struct {
		Accounts []struct {
			ID   string `json:"id"`
			Acct string `json:"acct"`
		} `json:"accounts"`
	}
	q := url.Values{"q": {handle}, "resolve": {"true"}, "type": {"accounts"}}
	code, err := l.api(ctx, s, http.MethodGet, "/api/v2/search?"+q.Encode(), nil, &res)
	if err != nil {
		return "", err
	}
	for _, a := range res.Accounts {
		if strings.EqualFold(a.Acct, strings.TrimPrefix(handle, "@")) {
			return a.ID, nil
		}
	}
	return "", fmt.Errorf("search %s: %d, %d accounts", handle, code, len(res.Accounts))
}

func waitFor(timeout time.Duration, cond func() bool) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return true
		}
		time.Sleep(500 * time.Millisecond)
	}
	return cond()
}

func noisePNG(side int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, side, side))
	_, _ = rand.Read(img.Pix)
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func (l *lab) putObject(o map[string]any) {
	l.mu.Lock()
	l.objects[o["id"].(string)] = o
	l.mu.Unlock()
}

func (l *lab) note(a *actor, text string, mention *server, attachments []any) (map[string]any, map[string]any) {
	id := base + "/objects/" + randomID()
	to := []any{asPublic}
	cc := []any{a.id() + "/followers"}
	var tags []any
	if mention != nil {
		cc = append(cc, mention.userID)
		tags = append(tags, map[string]any{"type": "Mention", "href": mention.userID, "name": "@" + mention.user + "@" + mention.host})
		text = fmt.Sprintf(`<p><span class="h-card"><a href="%s" class="u-url mention">@%s</a></span> %s</p>`, mention.userID, mention.user, text)
	}
	now := time.Now().UTC().Format(time.RFC3339)
	n := map[string]any{
		"@context": []any{"https://www.w3.org/ns/activitystreams", nsPap},
		"id":       id, "type": "Note", "attributedTo": a.id(),
		"content": text, "published": now, "to": to, "cc": cc, "url": id,
		"attachment": attachments, "tag": tags,
	}
	create := map[string]any{
		"@context": []any{"https://www.w3.org/ns/activitystreams", nsPap},
		"id":       id + "/create", "type": "Create", "actor": a.id(),
		"published": now, "to": to, "cc": cc, "object": n,
	}
	l.putObject(n)
	l.putObject(create)
	return n, create
}

func (l *lab) statusByURI(ctx context.Context, s *server, uri string) (map[string]any, bool) {
	var res struct {
		Statuses []map[string]any `json:"statuses"`
	}
	q := url.Values{"q": {uri}, "resolve": {"false"}, "type": {"statuses"}}
	_, _ = l.api(ctx, s, http.MethodGet, "/api/v2/search?"+q.Encode(), nil, &res)
	for _, st := range res.Statuses {
		if st["uri"] == uri {
			return st, true
		}
	}
	var tl []map[string]any
	_, _ = l.api(ctx, s, http.MethodGet, "/api/v1/timelines/home?limit=40", nil, &tl)
	for _, st := range tl {
		if st["uri"] == uri {
			return st, true
		}
	}
	var notes []map[string]any
	_, _ = l.api(ctx, s, http.MethodGet, "/api/v1/notifications?limit=40", nil, &notes)
	for _, nt := range notes {
		if st, ok := nt["status"].(map[string]any); ok && st["uri"] == uri {
			return st, true
		}
	}
	return nil, false
}

func TestFedLab(t *testing.T) {
	l, err := newLab()
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "0.0.0.0:4778")
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: l.handler(), ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	defer srv.Close()

	tk := tokens(t)
	servers := []*server{
		{name: "mastodon", host: "masto.test", token: tk["MASTO_TOKEN"], user: "ana"},
		{name: "gotosocial", host: "gts.test", token: tk["GTS_TOKEN"], user: "bia"},
	}
	ctx := context.Background()
	brand, edlib := l.actors["brand"], l.actors["edlib"]

	for _, s := range servers {
		var me struct {
			ID  string `json:"id"`
			URL string `json:"url"`
		}
		if _, err := l.api(ctx, s, http.MethodGet, "/api/v1/accounts/verify_credentials", nil, &me); err != nil {
			t.Fatal(err)
		}
		wf, err := l.fetchJSON(ctx, "https://"+s.host+"/.well-known/webfinger?resource=acct:"+s.user+"@"+s.host, nil, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, link := range wf["links"].([]any) {
			m := link.(map[string]any)
			if m["rel"] == "self" {
				s.userID = m["href"].(string)
			}
		}
		if doc, err := l.fetchJSON(ctx, s.userID, l.instance, httpsig.SchemeCavage); err == nil {
			s.inbox = sharedInbox(doc)
		}

		for _, scheme := range []string{"unsigned", httpsig.SchemeCavage, httpsig.SchemeRFC9421} {
			as := l.instance
			if scheme == "unsigned" {
				as = nil
			}
			code, _, err := l.get(ctx, s.userID, as, scheme)
			record(t, "GET their actor", s.name, "%s → %d %v", scheme, code, errStr(err))
			code, body, err := l.get(ctx, s.userID+"/outbox", as, scheme)
			record(t, "GET their outbox", s.name, "%s → %d %v %s", scheme, code, errStr(err), truncate(body, 80))
		}

		l.mu.Lock()
		before := len(l.fetches)
		l.mu.Unlock()
		start := time.Now()
		id, err := l.resolveAccount(ctx, s, "@brand@"+domain)
		l.mu.Lock()
		fetched := append([]string(nil), l.fetches[before:]...)
		l.mu.Unlock()
		record(t, "resolve @brand", s.name, "id=%s err=%v in %s; fetches: %s", id, errStr(err), time.Since(start).Round(time.Millisecond), strings.Join(fetched, " | "))
		if err != nil {
			continue
		}

		_, _ = l.api(ctx, s, http.MethodPost, "/api/v1/accounts/"+id+"/unfollow", url.Values{}, nil)
		time.Sleep(3 * time.Second)
		l.mu.Lock()
		evBefore := len(l.events)
		l.mu.Unlock()
		var rel map[string]any
		code, err := l.api(ctx, s, http.MethodPost, "/api/v1/accounts/"+id+"/follow", url.Values{}, &rel)
		record(t, "follow @brand (API)", s.name, "%d %v", code, errStr(err))
		var follow inboxEvent
		ok := waitFor(30*time.Second, func() bool {
			l.mu.Lock()
			defer l.mu.Unlock()
			for _, ev := range l.events[evBefore:] {
				if ev.Type == "Follow" {
					follow = ev
					return true
				}
			}
			return false
		})
		record(t, "Follow reaches inbox", s.name, "ok=%v scheme=%s verified=%v err=%s keyId=%s", ok, follow.Scheme, follow.Verified, follow.Err, follow.KeyID)
		ok = waitFor(30*time.Second, func() bool {
			var rels []map[string]any
			_, _ = l.api(ctx, s, http.MethodGet, "/api/v1/accounts/relationships?id[]="+id, nil, &rels)
			return len(rels) == 1 && rels[0]["following"] == true
		})
		record(t, "Accept → following", s.name, "following=%v", ok)
	}

	pkg := make([]byte, 256<<10)
	_, _ = rand.Read(pkg)
	thumb := noisePNG(64)
	l.blobs["brand-1.0.0.paprika-lib"] = pkg
	l.blobs["brand-1.0.0.png"] = thumb
	lv := map[string]any{
		"@context":     []any{"https://www.w3.org/ns/activitystreams", nsPap},
		"id":           base + "/objects/lv-brand-1.0.0",
		"type":         "LibraryVersion",
		"attributedTo": brand.id(),
		"name":         "Brand 1.0.0",
		"version":      "1.0.0",
		"license":      "CC-BY-4.0",
		"published":    time.Now().UTC().Format(time.RFC3339),
		"url": map[string]any{"type": "Link", "href": base + "/blobs/brand-1.0.0.paprika-lib",
			"mediaType": "application/vnd.paprika.lib+zip", "digest": "blake3:…"},
		"to": []any{asPublic}, "cc": []any{brand.id() + "/followers"},
	}
	l.putObject(lv)
	attach := []any{
		map[string]any{"type": "Image", "mediaType": "image/png", "url": base + "/blobs/brand-1.0.0.png", "name": "Brand 1.0.0 preview"},
		map[string]any{"type": "Document", "mediaType": "application/vnd.paprika.lib+zip", "url": base + "/blobs/brand-1.0.0.paprika-lib", "name": "brand-1.0.0.paprika-lib"},
		map[string]any{"type": "Link", "href": lv["id"], "mediaType": "application/activity+json", "name": "LibraryVersion"},
	}
	note, create := l.note(brand, "Brand 1.0.0 is out: 42 components, tokens and the design system rules.", nil, attach)

	inboxes := map[string]string{}
	l.mu.Lock()
	for f, in := range l.followers["brand"] {
		for _, s := range servers {
			if strings.Contains(f, s.host) {
				inboxes[s.name] = in
			}
		}
	}
	l.mu.Unlock()

	for _, s := range servers {
		in, ok := inboxes[s.name]
		if !ok {
			record(t, "publish Note", s.name, "no follower inbox")
			continue
		}
		code, err := l.deliver(ctx, brand, in, create, httpsig.SchemeCavage)
		record(t, "Create(Note) delivered", s.name, "cavage → %d %v", code, errStr(err))
		lvCreate := map[string]any{
			"@context": []any{"https://www.w3.org/ns/activitystreams", nsPap},
			"id":       lv["id"].(string) + "/create", "type": "Create", "actor": brand.id(),
			"to": lv["to"], "cc": lv["cc"], "object": lv,
		}
		l.putObject(lvCreate)
		code, err = l.deliver(ctx, brand, in, lvCreate, httpsig.SchemeCavage)
		record(t, "Create(LibraryVersion)", s.name, "cavage → %d %v", code, errStr(err))
	}
	for _, s := range servers {
		var st map[string]any
		ok := waitFor(30*time.Second, func() bool { st, _ = l.statusByURI(ctx, s, note["id"].(string)); return st != nil })
		var media []string
		if st != nil {
			for _, m := range st["media_attachments"].([]any) {
				mm := m.(map[string]any)
				media = append(media, fmt.Sprintf("%v url=%v remote=%v", mm["type"], short(mm["url"]), short(mm["remote_url"])))
			}
		}
		record(t, "Note visible to follower", s.name, "ok=%v media=[%s]", ok, strings.Join(media, "; "))
		_, lvSeen := l.statusByURI(ctx, s, lv["id"].(string))
		record(t, "LibraryVersion visible", s.name, "as status=%v", lvSeen)
	}
	l.mu.Lock()
	var blobFetches []string
	for _, f := range l.fetches {
		if strings.Contains(f, "/blobs/") || strings.Contains(f, "/objects/lv-") {
			blobFetches = append(blobFetches, f)
		}
	}
	l.mu.Unlock()
	record(t, "who fetched blobs", "both", "%s", strings.Join(blobFetches, " | "))

	for _, s := range servers {
		if _, err := l.resolveAccount(ctx, s, "@edlib@"+domain); err != nil {
			record(t, "resolve @edlib (ed25519)", s.name, "err=%v", err)
		} else {
			record(t, "resolve @edlib (ed25519)", s.name, "ok")
		}
		in := s.inbox
		for _, c := range []struct {
			from   *actor
			scheme string
		}{{brand, httpsig.SchemeCavage}, {brand, httpsig.SchemeRFC9421}, {edlib, httpsig.SchemeCavage}, {edlib, httpsig.SchemeRFC9421}} {
			n, cr := l.note(c.from, fmt.Sprintf("signature test %s/%s", c.from.name, c.scheme), s, nil)
			code, err := l.deliver(ctx, c.from, in, cr, c.scheme)
			ok := code < 300 && waitFor(20*time.Second, func() bool { _, f := l.statusByURI(ctx, s, n["id"].(string)); return f })
			record(t, "signature matrix", s.name, "%s key, %s → %d %v; status created=%v", keyKind(c.from), c.scheme, code, errStr(err), ok)
		}
	}

	for _, s := range servers {
		in := s.inbox
		for _, kb := range []int{64, 512, 1000, 1100, 4096} {
			pad := strings.Repeat("a", kb<<10)
			n, cr := l.note(brand, "size test "+pad, s, nil)
			body, _ := json.Marshal(cr)
			code, err := l.deliverRaw(ctx, brand, in, body, httpsig.SchemeCavage)
			ok := code < 300 && waitFor(15*time.Second, func() bool { _, f := l.statusByURI(ctx, s, n["id"].(string)); return f })
			record(t, "inbox body size", s.name, "%d KiB → %d %v; status created=%v", len(body)>>10, code, errStr(err), ok)
		}
	}

	for _, side := range []int{256, 1024, 2048, 3000} {
		name := fmt.Sprintf("thumb-%d.png", side)
		l.blobs[name] = noisePNG(side)
		size := len(l.blobs[name])
		for _, s := range servers {
			n, cr := l.note(brand, "image size test", s, []any{map[string]any{"type": "Image", "mediaType": "image/png", "url": base + "/blobs/" + name}})
			code, _ := l.deliver(ctx, brand, s.inbox, cr, httpsig.SchemeCavage)
			var st map[string]any
			waitFor(30*time.Second, func() bool { st, _ = l.statusByURI(ctx, s, n["id"].(string)); return st != nil })
			res := "no status"
			if st != nil {
				var parts []string
				for _, m := range st["media_attachments"].([]any) {
					mm := m.(map[string]any)
					parts = append(parts, fmt.Sprintf("%v local=%v", mm["type"], mm["url"] != nil && !strings.Contains(fmt.Sprint(mm["url"]), domain)))
				}
				res = strings.Join(parts, ",")
			}
			record(t, "image attachment size", s.name, "%.1f MiB (%dpx) → %d; %s", float64(size)/(1<<20), side, code, res)
		}
	}

	for _, s := range servers {
		in := inboxes[s.name]
		if in == "" {
			continue
		}
		doc := l.actorDoc(brand)
		doc["name"] = "Paprika · brand (renamed)"
		upd := map[string]any{"@context": doc["@context"], "id": brand.id() + "#update-" + randomID(), "type": "Update", "actor": brand.id(), "to": []any{asPublic}, "object": doc}
		code, _ := l.deliver(ctx, brand, in, upd, httpsig.SchemeCavage)
		id, _ := l.resolveAccount(ctx, s, "@brand@"+domain)
		ok := waitFor(20*time.Second, func() bool {
			var acc map[string]any
			_, _ = l.api(ctx, s, http.MethodGet, "/api/v1/accounts/"+id, nil, &acc)
			return acc["display_name"] == "Paprika · brand (renamed)"
		})
		record(t, "Update(actor) renames", s.name, "%d; applied=%v", code, ok)

		del := map[string]any{"@context": "https://www.w3.org/ns/activitystreams", "id": note["id"].(string) + "#delete", "type": "Delete", "actor": brand.id(), "to": []any{asPublic},
			"object": map[string]any{"id": note["id"], "type": "Tombstone"}}
		l.mu.Lock()
		delete(l.objects, note["id"].(string))
		l.gone[note["id"].(string)] = true
		l.mu.Unlock()
		code, _ = l.deliver(ctx, brand, in, del, httpsig.SchemeCavage)
		ok = waitFor(20*time.Second, func() bool { _, f := l.statusByURI(ctx, s, note["id"].(string)); return !f })
		record(t, "Delete(Note) withdraws", s.name, "Tombstone, object answers 410 → %d; gone=%v", code, ok)
		if !ok {
			del["id"] = note["id"].(string) + "#delete-2"
			del["object"] = note["id"]
			code, _ = l.deliver(ctx, brand, in, del, httpsig.SchemeCavage)
			ok = waitFor(30*time.Second, func() bool { _, f := l.statusByURI(ctx, s, note["id"].(string)); return !f })
			record(t, "Delete(Note) withdraws", s.name, "id string object → %d; gone=%v", code, ok)
		}

		l.mu.Lock()
		evBefore := len(l.events)
		l.mu.Unlock()
		code, _ = l.api(ctx, s, http.MethodPost, "/api/v1/accounts/"+id+"/unfollow", url.Values{}, nil)
		ok = waitFor(30*time.Second, func() bool {
			l.mu.Lock()
			defer l.mu.Unlock()
			for _, ev := range l.events[evBefore:] {
				if ev.Type == "Undo" {
					return true
				}
			}
			return false
		})
		record(t, "Undo(Follow) on unfollow", s.name, "%d; received=%v", code, ok)
	}

	l.mu.Lock()
	schemes := map[string]int{}
	for _, ev := range l.events {
		schemes[fmt.Sprintf("%s verified=%v", ev.Scheme, ev.Verified)]++
	}
	fetchSchemes := map[string]int{}
	for _, f := range l.fetches {
		parts := strings.Fields(f)
		fetchSchemes[parts[2]+" "+strings.Join(parts[3:], " ")]++
	}
	l.mu.Unlock()
	record(t, "inbound POST schemes", "both", "%v", schemes)
	record(t, "inbound GET schemes", "both", "%v", fetchSchemes)

	out, _ := json.MarshalIndent(report, "", "  ")
	_ = os.WriteFile("report.json", out, 0o644)
}

func keyKind(a *actor) string {
	if _, ok := a.key.(*rsa.PrivateKey); ok {
		return "rsa"
	}
	return "ed25519"
}

func errStr(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func short(v any) string {
	s := fmt.Sprint(v)
	if len(s) > 60 {
		return s[:60] + "…"
	}
	return s
}
