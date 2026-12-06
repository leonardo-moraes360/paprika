package ap

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

type fakeSource struct {
	gone  bool
	down  bool
	libs  map[string]*Library
	vers  []Version
	pkg   []byte
	asked int64
}

func (f *fakeSource) Instance(context.Context) (Instance, error) {
	if f.down {
		return Instance{}, ErrUnavailable
	}
	return Instance{Version: "1.2.3", PublicKeyPEM: "INSTANCE-PEM", Libraries: len(f.libs), Versions: len(f.vers)}, nil
}

func (f *fakeSource) Library(_ context.Context, handle string) (*Library, error) {
	if f.down {
		return nil, ErrUnavailable
	}
	if f.gone {
		return nil, ErrGone
	}
	return f.libs[handle], nil
}

func (f *fakeSource) Versions(context.Context, string) ([]Version, error) { return f.vers, nil }

func (f *fakeSource) Package(_ context.Context, _ string, v int64) ([]byte, error) {
	f.asked = v
	return f.pkg, nil
}

func newTest(t *testing.T) (*fakeSource, *httptest.Server) {
	t.Helper()
	src := &fakeSource{
		libs: map[string]*Library{"marca": {ID: "lib1", Handle: "marca", Name: "Marca <b>", Description: "Botões\n\nda marca", PublicKeyPEM: "LIB-PEM", PublishedAt: time.Unix(1700000000, 0)}},
		vers: []Version{
			{Number: 1, Notes: "primeira", Fingerprint: "f1", License: "MIT", CreatedAt: time.Unix(1700000000, 0)},
			{Number: 2, Notes: "<script>x</script>", Fingerprint: "f2", License: "MIT", CreatedAt: time.Unix(1700001000, 0)},
		},
		pkg: []byte("PK-package"),
	}
	base, _ := url.Parse("https://fed.example.org")
	srv := httptest.NewServer(&Handler{Base: base, Source: src})
	t.Cleanup(srv.Close)
	return src, srv
}

func get(t *testing.T, srv *httptest.Server, path string) (*http.Response, map[string]any) {
	t.Helper()
	res, err := http.Get(srv.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var body map[string]any
	if strings.Contains(res.Header.Get("Content-Type"), "json") {
		_ = json.NewDecoder(res.Body).Decode(&body)
	}
	return res, body
}

func TestWebFingerAndNodeInfo(t *testing.T) {
	_, srv := newTest(t)
	res, body := get(t, srv, "/.well-known/webfinger?resource=acct:marca@fed.example.org")
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != jrdJSON || body["subject"] != "acct:marca@fed.example.org" {
		t.Fatalf("webfinger: %d %v", res.StatusCode, body)
	}
	self := body["links"].([]any)[0].(map[string]any)
	if self["href"] != "https://fed.example.org/fed/libraries/marca" || self["type"] != ActivityJSON {
		t.Fatalf("self link: %v", self)
	}
	for path, want := range map[string]int{
		"/.well-known/webfinger?resource=acct:marca@other.org":            404,
		"/.well-known/webfinger?resource=acct:nobody@fed.example.org":     404,
		"/.well-known/webfinger?resource=acct:Bad-Handle@fed.example.org": 404,
		"/.well-known/webfinger?resource=https://x":                       400,
		"/api/workspaces": 404,
		"/mcp":            404,
		"/":               404,
	} {
		if res, _ := get(t, srv, path); res.StatusCode != want {
			t.Errorf("%s: %d, want %d", path, res.StatusCode, want)
		}
	}
	_, body = get(t, srv, "/.well-known/nodeinfo")
	if body["links"].([]any)[0].(map[string]any)["href"] != "https://fed.example.org/nodeinfo/2.1" {
		t.Fatalf("nodeinfo links: %v", body)
	}
	_, body = get(t, srv, "/nodeinfo/2.1")
	if body["software"].(map[string]any)["name"] != "paprika" || body["openRegistrations"] != false {
		t.Fatalf("nodeinfo: %v", body)
	}
	_, body = get(t, srv, "/fed/actor")
	if body["type"] != "Application" || body["publicKey"].(map[string]any)["publicKeyPem"] != "INSTANCE-PEM" {
		t.Fatalf("instance actor: %v", body)
	}
}

func TestLibraryActorOutboxAndVersions(t *testing.T) {
	src, srv := newTest(t)
	res, actor := get(t, srv, "/fed/libraries/marca")
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != ActivityJSON || actor["type"] != "Service" || actor["preferredUsername"] != "marca" {
		t.Fatalf("actor: %d %v", res.StatusCode, actor)
	}
	if actor["summary"] != "<p>Botões</p><p>da marca</p>" || actor["inbox"] != "https://fed.example.org/fed/libraries/marca/inbox" {
		t.Fatalf("actor fields: %v", actor)
	}
	if k := actor["publicKey"].(map[string]any); k["id"] != "https://fed.example.org/fed/libraries/marca#main-key" || k["publicKeyPem"] != "LIB-PEM" {
		t.Fatalf("key: %v", k)
	}
	if res.Header.Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(res.Header.Get("Content-Security-Policy"), "default-src 'none'") {
		t.Fatal("security headers")
	}

	_, out := get(t, srv, "/fed/libraries/marca/outbox")
	items := out["orderedItems"].([]any)
	if out["totalItems"] != 4.0 || len(items) != 4 {
		t.Fatalf("outbox: %v", out)
	}
	first := items[0].(map[string]any)
	obj := first["object"].(map[string]any)
	if first["type"] != "Create" || obj["type"] != "LibraryVersion" || obj["version"] != 2.0 {
		t.Fatalf("newest first, LibraryVersion then Note: %v", first)
	}
	note := items[1].(map[string]any)["object"].(map[string]any)
	if note["type"] != "Note" || strings.Contains(note["content"].(string), "<script>") || !strings.Contains(note["content"].(string), "&lt;script&gt;") {
		t.Fatalf("note escapes the notes: %v", note["content"])
	}
	if strings.Contains(note["content"].(string), "attachment") || note["attachment"] != nil {
		t.Fatal("the Note never carries the package")
	}

	_, v := get(t, srv, "/fed/libraries/marca/versions/1")
	att := v["attachment"].([]any)[0].(map[string]any)
	if v["type"] != "LibraryVersion" || v["license"] != "MIT" || att["href"] != "https://fed.example.org/fed/libraries/marca/versions/1.paprika-lib" || att["mediaType"] != PackageType {
		t.Fatalf("version: %v", v)
	}
	for _, p := range []string{"/fed/libraries/marca/versions/1/note", "/fed/libraries/marca/versions/1/activity", "/fed/libraries/marca/versions/1/note/activity", "/fed/libraries/marca/followers", "/fed/libraries/marca/featured"} {
		if res, _ := get(t, srv, p); res.StatusCode != 200 {
			t.Errorf("%s: %d", p, res.StatusCode)
		}
	}
	res, _ = get(t, srv, "/fed/libraries/marca/versions/2.paprika-lib")
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != PackageType || src.asked != 2 || res.Header.Get("ETag") == "" || !strings.HasPrefix(res.Header.Get("Digest"), "sha-256=") {
		t.Fatalf("package: %d %v", res.StatusCode, res.Header)
	}
	for _, p := range []string{"/fed/libraries/marca/versions/3", "/fed/libraries/marca/versions/01", "/fed/libraries/marca/versions/x", "/fed/libraries/marca/nope", "/fed/libraries/nobody", "/fed/libraries/../etc"} {
		if res, _ := get(t, srv, p); res.StatusCode != 404 {
			t.Errorf("%s: %d", p, res.StatusCode)
		}
	}
}

func TestMethodsGoneAndLocked(t *testing.T) {
	src, srv := newTest(t)
	res, err := http.Post(srv.URL+"/fed/libraries/marca/inbox", ActivityJSON, strings.NewReader("{}"))
	if err != nil || res.StatusCode != http.StatusNotImplemented {
		t.Fatalf("inbox comes with PAP-A-170: %v %v", res.StatusCode, err)
	}
	res, _ = http.Post(srv.URL+"/fed/libraries/marca", ActivityJSON, strings.NewReader("{}"))
	if res.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("POST elsewhere: %d", res.StatusCode)
	}
	req, _ := http.NewRequest(http.MethodDelete, srv.URL+"/fed/libraries/marca", nil)
	if res, _ := http.DefaultClient.Do(req); res.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("DELETE: %d", res.StatusCode)
	}
	src.gone = true
	res, body := get(t, srv, "/fed/libraries/marca/versions/1")
	if res.StatusCode != http.StatusGone || body["type"] != "Tombstone" {
		t.Fatalf("withdrawn: %d %v", res.StatusCode, body)
	}
	src.gone, src.down = false, true
	if res, _ := get(t, srv, "/fed/libraries/marca"); res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("locked or off: %d", res.StatusCode)
	}
}

func TestParseBase(t *testing.T) {
	for raw, ok := range map[string]bool{
		"https://fed.example.org":      true,
		"https://fed.example.org/":     true,
		"https://fed.example.org:8443": true,
		"http://paprika.test":          true,
		"http://localhost:4778":        true,
		"http://fed.example.org":       false,
		"https://fed.example.org/x":    false,
		"https://u:p@fed.example.org":  false,
		"https://fed.example.org/?a=1": false,
		"fed.example.org":              false,
		"":                             false,
	} {
		if _, err := ParseBase(raw); (err == nil) != ok {
			t.Errorf("%q: %v", raw, err)
		}
	}
}

func TestListenLimitsRate(t *testing.T) {
	base, _ := url.Parse("http://localhost")
	l, err := Listen("127.0.0.1:0", &Handler{Base: base, Source: &fakeSource{}})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Shutdown(context.Background())
	limited := 0
	for range 100 {
		res, err := http.Get("http://" + l.Addr + "/nodeinfo/2.1")
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode == http.StatusTooManyRequests {
			limited++
		}
	}
	if limited == 0 {
		t.Fatal("a burst past the limit gets 429")
	}
}
