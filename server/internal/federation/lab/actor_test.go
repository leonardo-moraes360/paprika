//go:build fedlab

package lab

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/federation/httpsig"
)

const (
	domain   = "paprika.test"
	base     = "https://" + domain
	asType   = "application/activity+json"
	ldType   = `application/ld+json; profile="https://www.w3.org/ns/activitystreams"`
	nsPap    = "https://paprikaspice.org/ns/v1"
	asPublic = "https://www.w3.org/ns/activitystreams#Public"
)

type actor struct {
	name    string
	kind    string
	key     crypto.Signer
	pemText string
}

func (a *actor) id() string    { return base + "/libs/" + a.name }
func (a *actor) keyID() string { return a.id() + "#main-key" }

type inboxEvent struct {
	Actor    string
	Type     string
	Scheme   string
	KeyID    string
	Verified bool
	Err      string
	Body     map[string]any
	At       time.Time
}

type lab struct {
	client    *http.Client
	actors    map[string]*actor
	instance  *actor
	mu        sync.Mutex
	followers map[string]map[string]string
	events    []inboxEvent
	fetches   []string
	objects   map[string]map[string]any
	blobs     map[string][]byte
	keyCache  map[string]crypto.PublicKey
	gone      map[string]bool
	scheme    string
}

func newLab() (*lab, error) {
	pool, err := x509.SystemCertPool()
	if err != nil {
		pool = x509.NewCertPool()
	}
	root, err := os.ReadFile("root.crt")
	if err != nil {
		return nil, fmt.Errorf("root.crt missing: run ./lab.sh up first: %w", err)
	}
	pool.AppendCertsFromPEM(root)
	tr := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool}, Proxy: nil}
	l := &lab{
		client:    &http.Client{Transport: tr, Timeout: 30 * time.Second},
		actors:    map[string]*actor{},
		followers: map[string]map[string]string{},
		objects:   map[string]map[string]any{},
		blobs:     map[string][]byte{},
		keyCache:  map[string]crypto.PublicKey{},
		gone:      map[string]bool{},
		scheme:    httpsig.SchemeCavage,
	}
	inst, err := newActor("instance", "Application", false)
	if err != nil {
		return nil, err
	}
	l.instance = inst
	l.actors[inst.name] = inst
	for _, spec := range []struct {
		name string
		ed   bool
	}{{"brand", false}, {"edlib", true}} {
		a, err := newActor(spec.name, "Service", spec.ed)
		if err != nil {
			return nil, err
		}
		l.actors[a.name] = a
	}
	return l, nil
}

func newActor(name, kind string, ed bool) (*actor, error) {
	key, err := loadOrMakeKey("keys/"+name+".pem", ed)
	if err != nil {
		return nil, err
	}
	p, err := httpsig.PublicKeyPEM(key.Public())
	if err != nil {
		return nil, err
	}
	return &actor{name: name, kind: kind, key: key, pemText: p}, nil
}

func loadOrMakeKey(path string, ed bool) (crypto.Signer, error) {
	if b, err := os.ReadFile(path); err == nil {
		block, _ := pem.Decode(b)
		if block == nil {
			return nil, fmt.Errorf("%s: no PEM", path)
		}
		k, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return nil, err
		}
		return k.(crypto.Signer), nil
	}
	var key crypto.Signer
	var err error
	if ed {
		_, key, err = ed25519.GenerateKey(rand.Reader)
	} else {
		key, err = rsa.GenerateKey(rand.Reader, 2048)
	}
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll("keys", 0o700); err != nil {
		return nil, err
	}
	return key, os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), 0o600)
}

func (l *lab) signer(a *actor) httpsig.Signer {
	return httpsig.Signer{KeyID: a.keyID(), Key: a.key}
}

func (l *lab) actorDoc(a *actor) map[string]any {
	return map[string]any{
		"@context":                  []any{"https://www.w3.org/ns/activitystreams", "https://w3id.org/security/v1", nsPap},
		"id":                        a.id(),
		"type":                      a.kind,
		"preferredUsername":         a.name,
		"name":                      "Paprika · " + a.name,
		"summary":                   "A component library published from a Paprika instance.",
		"url":                       a.id(),
		"inbox":                     a.id() + "/inbox",
		"outbox":                    a.id() + "/outbox",
		"followers":                 a.id() + "/followers",
		"manuallyApprovesFollowers": false,
		"discoverable":              true,
		"publicKey": map[string]any{
			"id":           a.keyID(),
			"owner":        a.id(),
			"publicKeyPem": a.pemText,
		},
		"endpoints": map[string]any{"sharedInbox": base + "/inbox"},
	}
}

func (l *lab) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/webfinger", func(w http.ResponseWriter, r *http.Request) {
		res := r.URL.Query().Get("resource")
		name := strings.TrimSuffix(strings.TrimPrefix(res, "acct:"), "@"+domain)
		a, ok := l.actors[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		writeJSON(w, "application/jrd+json", map[string]any{
			"subject": "acct:" + a.name + "@" + domain,
			"links": []any{
				map[string]any{"rel": "self", "type": asType, "href": a.id()},
			},
		})
	})
	mux.HandleFunc("GET /.well-known/nodeinfo", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, "application/json", map[string]any{"links": []any{map[string]any{
			"rel": "http://nodeinfo.diaspora.software/ns/schema/2.1", "href": base + "/nodeinfo/2.1",
		}}})
	})
	mux.HandleFunc("GET /nodeinfo/2.1", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, "application/json", map[string]any{
			"version":           "2.1",
			"software":          map[string]any{"name": "paprika", "version": "0.6.0-fedlab", "homepage": "https://paprikaspice.org"},
			"protocols":         []string{"activitypub"},
			"services":          map[string]any{"inbound": []any{}, "outbound": []any{}},
			"openRegistrations": false,
			"usage":             map[string]any{"users": map[string]any{"total": 1}, "localPosts": 0},
			"metadata":          map[string]any{},
		})
	})
	mux.HandleFunc("GET /libs/{name}", func(w http.ResponseWriter, r *http.Request) {
		l.noteFetch(r)
		a, ok := l.actors[r.PathValue("name")]
		if !ok {
			http.NotFound(w, r)
			return
		}
		writeJSON(w, asType, l.actorDoc(a))
	})
	mux.HandleFunc("GET /libs/{name}/outbox", func(w http.ResponseWriter, r *http.Request) {
		l.noteFetch(r)
		a, ok := l.actors[r.PathValue("name")]
		if !ok {
			http.NotFound(w, r)
			return
		}
		l.mu.Lock()
		var items []any
		for _, o := range l.objects {
			if o["type"] == "Create" && o["actor"] == a.id() {
				items = append(items, o)
			}
		}
		l.mu.Unlock()
		writeJSON(w, asType, map[string]any{
			"@context": []any{"https://www.w3.org/ns/activitystreams", nsPap},
			"id":       a.id() + "/outbox", "type": "OrderedCollection",
			"totalItems": len(items), "orderedItems": items,
		})
	})
	mux.HandleFunc("GET /libs/{name}/followers", func(w http.ResponseWriter, r *http.Request) {
		a := r.PathValue("name")
		l.mu.Lock()
		n := len(l.followers[a])
		l.mu.Unlock()
		writeJSON(w, asType, map[string]any{
			"@context": "https://www.w3.org/ns/activitystreams",
			"id":       base + "/libs/" + a + "/followers", "type": "OrderedCollection", "totalItems": n,
		})
	})
	mux.HandleFunc("GET /objects/{id}", func(w http.ResponseWriter, r *http.Request) {
		l.noteFetch(r)
		l.mu.Lock()
		o, ok := l.objects[base+"/objects/"+r.PathValue("id")]
		gone := l.gone[base+"/objects/"+r.PathValue("id")]
		l.mu.Unlock()
		if gone {
			http.Error(w, "gone", http.StatusGone)
			return
		}
		if !ok {
			http.NotFound(w, r)
			return
		}
		writeJSON(w, asType, o)
	})
	mux.HandleFunc("GET /blobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		l.noteFetch(r)
		l.mu.Lock()
		b, ok := l.blobs[r.PathValue("id")]
		l.mu.Unlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		if strings.HasSuffix(r.PathValue("id"), ".png") {
			w.Header().Set("Content-Type", "image/png")
		} else {
			w.Header().Set("Content-Type", "application/vnd.paprika.lib+zip")
		}
		w.Write(b)
	})
	inbox := func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		ev := inboxEvent{Actor: r.PathValue("name"), At: time.Now()}
		_ = json.Unmarshal(body, &ev.Body)
		ev.Type, _ = ev.Body["type"].(string)
		v := httpsig.Verifier{Resolve: l.resolveKey, Scheme: "https"}
		res, verr := v.Verify(r.Context(), r, body)
		ev.Scheme, ev.KeyID, ev.Verified = res.Scheme, res.KeyID, verr == nil
		if verr != nil {
			ev.Err = verr.Error()
		}
		l.mu.Lock()
		l.events = append(l.events, ev)
		l.mu.Unlock()
		if verr != nil {
			http.Error(w, verr.Error(), http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusAccepted)
		go l.handleActivity(ev)
	}
	mux.HandleFunc("POST /libs/{name}/inbox", inbox)
	mux.HandleFunc("POST /inbox", inbox)
	return mux
}

func (l *lab) noteFetch(r *http.Request) {
	scheme := "unsigned"
	if r.Header.Get("Signature-Input") != "" {
		scheme = "rfc9421"
	} else if r.Header.Get("Signature") != "" {
		scheme = "cavage"
	}
	l.mu.Lock()
	l.fetches = append(l.fetches, fmt.Sprintf("%s %s %s ua=%q", r.Method, r.URL.Path, scheme, r.UserAgent()))
	l.mu.Unlock()
}

func (l *lab) handleActivity(ev inboxEvent) {
	switch ev.Type {
	case "Follow":
		target, _ := ev.Body["object"].(string)
		name := strings.TrimPrefix(target, base+"/libs/")
		a, ok := l.actors[name]
		follower, _ := ev.Body["actor"].(string)
		if !ok || follower == "" {
			return
		}
		doc, err := l.fetchJSON(context.Background(), follower, l.instance, l.scheme)
		if err != nil {
			return
		}
		inboxURL := sharedInbox(doc)
		l.mu.Lock()
		if l.followers[name] == nil {
			l.followers[name] = map[string]string{}
		}
		l.followers[name][follower] = inboxURL
		l.mu.Unlock()
		accept := map[string]any{
			"@context": "https://www.w3.org/ns/activitystreams",
			"id":       a.id() + "/accept/" + randomID(),
			"type":     "Accept", "actor": a.id(), "object": ev.Body,
		}
		_, _ = l.deliver(context.Background(), a, inboxURL, accept, l.scheme)
	case "Undo":
		obj, _ := ev.Body["object"].(map[string]any)
		if obj["type"] == "Follow" {
			target, _ := obj["object"].(string)
			follower, _ := ev.Body["actor"].(string)
			l.mu.Lock()
			delete(l.followers[strings.TrimPrefix(target, base+"/libs/")], follower)
			l.mu.Unlock()
		}
	}
}

func sharedInbox(doc map[string]any) string {
	if ep, ok := doc["endpoints"].(map[string]any); ok {
		if s, ok := ep["sharedInbox"].(string); ok && s != "" {
			return s
		}
	}
	s, _ := doc["inbox"].(string)
	return s
}

func (l *lab) resolveKey(ctx context.Context, keyID string) (crypto.PublicKey, error) {
	l.mu.Lock()
	k, ok := l.keyCache[keyID]
	l.mu.Unlock()
	if ok {
		return k, nil
	}
	if strings.HasPrefix(keyID, base) {
		for _, a := range l.actors {
			if a.keyID() == keyID {
				return a.key.Public(), nil
			}
		}
	}
	doc, err := l.fetchJSON(ctx, keyID, l.instance, httpsig.SchemeCavage)
	if err != nil {
		return nil, err
	}
	pemText := ""
	if pk, ok := doc["publicKey"].(map[string]any); ok {
		pemText, _ = pk["publicKeyPem"].(string)
	} else {
		pemText, _ = doc["publicKeyPem"].(string)
	}
	k, err = httpsig.ParsePublicKeyPEM(pemText)
	if err != nil {
		return nil, err
	}
	l.mu.Lock()
	l.keyCache[keyID] = k
	l.mu.Unlock()
	return k, nil
}

func (l *lab) fetchJSON(ctx context.Context, url string, as *actor, scheme string) (map[string]any, error) {
	code, body, err := l.get(ctx, url, as, scheme)
	if err != nil {
		return nil, err
	}
	if code != http.StatusOK {
		return nil, fmt.Errorf("GET %s: %d %s", url, code, truncate(body, 200))
	}
	var doc map[string]any
	return doc, json.Unmarshal(body, &doc)
}

func (l *lab) get(ctx context.Context, url string, as *actor, scheme string) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Accept", ldType+", "+asType)
	if strings.Contains(url, "/.well-known/") {
		req.Header.Set("Accept", "application/jrd+json, application/json")
	}
	req.Header.Set("User-Agent", "Paprika/0.6.0-fedlab (+https://paprikaspice.org)")
	if as != nil {
		if err := sign(l.signer(as), req, nil, scheme); err != nil {
			return 0, nil, err
		}
	}
	resp, err := l.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	return resp.StatusCode, b, nil
}

func (l *lab) deliver(ctx context.Context, from *actor, inboxURL string, activity map[string]any, scheme string) (int, error) {
	body, err := json.Marshal(activity)
	if err != nil {
		return 0, err
	}
	return l.deliverRaw(ctx, from, inboxURL, body, scheme)
}

func (l *lab) deliverRaw(ctx context.Context, from *actor, inboxURL string, body []byte, scheme string) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, inboxURL, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", asType)
	req.Header.Set("User-Agent", "Paprika/0.6.0-fedlab (+https://paprikaspice.org)")
	if err := sign(l.signer(from), req, body, scheme); err != nil {
		return 0, err
	}
	resp, err := l.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	return resp.StatusCode, nil
}

func sign(s httpsig.Signer, req *http.Request, body []byte, scheme string) error {
	switch scheme {
	case httpsig.SchemeCavage:
		return s.SignCavage(req, body)
	case httpsig.SchemeRFC9421:
		return s.SignRFC9421(req, body)
	}
	return nil
}

func writeJSON(w http.ResponseWriter, ct string, v any) {
	w.Header().Set("Content-Type", ct)
	_ = json.NewEncoder(w).Encode(v)
}

func randomID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%x", b)
}

func truncate(b []byte, n int) string {
	if len(b) > n {
		return string(b[:n]) + "…"
	}
	return string(b)
}
