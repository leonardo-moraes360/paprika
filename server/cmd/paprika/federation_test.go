package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
)

func TestFederationConsentPublishAndListener(t *testing.T) {
	fixedEnv(t)
	home := t.TempDir()
	db := filepath.Join(home, "paprika.db")
	lib := publishLibrary(t, db)
	fed := func(o federationOptions, in string) (string, string, error) {
		var out, errOut bytes.Buffer
		o.DB = db
		err := runFederation(o, strings.NewReader(in), &out, &errOut)
		return out.String(), errOut.String(), err
	}

	if _, msg, err := fed(federationOptions{Action: "consent"}, "sim\n"); err == nil || !strings.Contains(msg, "endereço público") {
		t.Fatalf("without the phrase nothing is turned on: %v %s", err, msg)
	}
	r, _ := newRun(db, "", "127.0.0.1", "", 0)
	if _, err := r.openStore(nil); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PAPRIKA_FEDERATION_URL", "http://paprika.test")
	if err := r.startFederation("127.0.0.1:0", false); err == nil || !strings.Contains(err.Error(), "federation consent") {
		t.Fatalf("no listener before consent: %v", err)
	}
	if _, _, err := fed(federationOptions{Action: "consent"}, "Entendo os riscos\n"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := fed(federationOptions{Action: "publish", Library: lib}, ""); err == nil {
		t.Fatal("publish needs --handle")
	}
	if out, _, err := fed(federationOptions{Action: "publish", Library: lib, Handle: "marca", License: "MIT"}, ""); err != nil || strings.TrimSpace(out) != "marca" {
		t.Fatalf("publish: %q %v", out, err)
	}
	if _, _, err := fed(federationOptions{Action: "publish", Library: "nope", Handle: "x"}, ""); err == nil || !strings.Contains(err.Error(), "não existe") {
		t.Fatalf("unknown library: %v", err)
	}
	out, _, err := fed(federationOptions{Action: "status"}, "")
	var status map[string]any
	if err != nil || json.Unmarshal([]byte(out), &status) != nil || status["on"] != true || len(status["libraries"].([]any)) != 1 {
		t.Fatalf("status: %s %v", out, err)
	}

	for _, c := range []struct{ addr, url, lock, want string }{
		{"0.0.0.0:0", "http://paprika.test", "", "loopback"},
		{"127.0.0.1:0", "", "", "PAPRIKA_FEDERATION_URL"},
		{"127.0.0.1:0", "http://example.org", "", "https"},
		{"127.0.0.1:0", "http://paprika.test", "off", "travada"},
	} {
		t.Setenv("PAPRIKA_FEDERATION_URL", c.url)
		t.Setenv("PAPRIKA_FEDERATION", c.lock)
		if err := r.startFederation(c.addr, false); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%+v: %v", c, err)
		}
	}
	t.Setenv("PAPRIKA_FEDERATION", "")
	t.Setenv("PAPRIKA_FEDERATION_URL", "http://paprika.test")
	if err := r.startFederation("127.0.0.1:0", false); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(r.shutdown)
	base := "http://" + r.federation.Addr
	getJSON := func(path string) (int, map[string]any) {
		res, err := http.Get(base + path)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body map[string]any
		_ = json.NewDecoder(res.Body).Decode(&body)
		return res.StatusCode, body
	}
	if code, body := getJSON("/.well-known/webfinger?resource=acct:marca@paprika.test"); code != 200 || body["subject"] != "acct:marca@paprika.test" {
		t.Fatalf("webfinger: %d %v", code, body)
	}
	if code, body := getJSON("/fed/libraries/marca"); code != 200 || body["name"] != "Marca" {
		t.Fatalf("actor: %d %v", code, body)
	}
	res, err := http.Get(base + "/fed/libraries/marca/versions/1.paprika-lib")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if p, err := libpkg.Open(raw); err != nil || p.Manifest.License != "MIT" {
		t.Fatalf("package over the listener: %v", err)
	}
	for _, p := range []string{"/api/workspaces", "/mcp", "/ws", "/"} {
		if code, _ := getJSON(p); code != 404 {
			t.Errorf("%s exists on the federation listener: %d", p, code)
		}
	}

	if _, _, err := fed(federationOptions{Action: "withdraw", Library: lib}, ""); err != nil {
		t.Fatal(err)
	}
	if code, _ := getJSON("/fed/libraries/marca"); code != http.StatusGone {
		t.Fatalf("withdrawn: %d", code)
	}
	if _, _, err := fed(federationOptions{Action: "off"}, ""); err != nil {
		t.Fatal(err)
	}
	if code, _ := getJSON("/nodeinfo/2.1"); code != http.StatusServiceUnavailable {
		t.Fatalf("off takes effect at once: %d", code)
	}
	t.Setenv("PAPRIKA_FEDERATION", "off")
	if _, _, err := fed(federationOptions{Action: "consent", Yes: true}, ""); err == nil {
		t.Fatal("locked off: no consent")
	}
}
