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
	// Before the consent the listener starts but answers nothing; turning federation on (app or CLI) needs no restart.
	if err := r.startFederation("127.0.0.1:0", false); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(r.shutdown)
	base := "http://" + r.federation.Addr
	if res, err := http.Get(base + "/.well-known/webfinger?resource=acct:marca@paprika.test"); err != nil || res.StatusCode == 200 {
		t.Fatalf("no answer before consent: %v %v", res, err)
	} else {
		res.Body.Close()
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

func TestFederationFollowAndBlockCommands(t *testing.T) {
	fixedEnv(t)
	db := filepath.Join(t.TempDir(), "paprika.db")
	fed := func(o federationOptions) (string, string, error) {
		var out, errOut bytes.Buffer
		o.DB = db
		err := runFederation(o, strings.NewReader(""), &out, &errOut)
		return out.String(), errOut.String(), err
	}
	if _, _, err := fed(federationOptions{Action: "follow", Library: "marca@example.org"}); err == nil || !strings.Contains(err.Error(), "consent") {
		t.Fatalf("follow needs the consent: %v", err)
	}
	if _, _, err := fed(federationOptions{Action: "consent", Yes: true}); err != nil {
		t.Fatal(err)
	}
	// Nothing on the loopback is fetched: the address is not public.
	if _, _, err := fed(federationOptions{Action: "follow", Library: "marca@127.0.0.1:1"}); err == nil || !strings.Contains(err.Error(), "not public") {
		t.Fatalf("loopback refused: %v", err)
	}
	if _, _, err := fed(federationOptions{Action: "follow", Library: "sem-servidor"}); err == nil {
		t.Fatal("handle@host required")
	}
	if _, _, err := fed(federationOptions{Action: "unfollow", Library: "marca@example.org"}); err == nil {
		t.Fatal("not followed")
	}
	if _, msg, err := fed(federationOptions{Action: "block", Kind: "domain", Library: "Spam.Example"}); err != nil || !strings.Contains(msg, "bloqueado") {
		t.Fatalf("block: %s %v", msg, err)
	}
	if _, _, err := fed(federationOptions{Action: "block", Kind: "server", Library: "x"}); err == nil {
		t.Fatal("kind is domain or actor")
	}
	if _, msg, err := fed(federationOptions{Action: "poll"}); err != nil || !strings.Contains(msg, "0 versão") {
		t.Fatalf("poll with nothing followed: %s %v", msg, err)
	}
	out, _, err := fed(federationOptions{Action: "status"})
	var status map[string]any
	if err != nil || json.Unmarshal([]byte(out), &status) != nil {
		t.Fatalf("status: %s %v", out, err)
	}
	if b := status["blocks"].([]any); len(b) != 1 || b[0].(map[string]any)["value"] != "spam.example" || status["queuedDeliveries"] != 0.0 {
		t.Fatalf("status blocks: %v", status)
	}
	if _, _, err := fed(federationOptions{Action: "unblock", Kind: "domain", Library: "spam.example"}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PAPRIKA_FEDERATION_ALLOW_PRIVATE", "nope")
	if _, _, err := fed(federationOptions{Action: "follow", Library: "marca@example.org"}); err == nil || !strings.Contains(err.Error(), "ALLOW_PRIVATE") {
		t.Fatalf("bad allow list: %v", err)
	}
	t.Setenv("PAPRIKA_FEDERATION", "off")
	if _, _, err := fed(federationOptions{Action: "poll"}); err == nil {
		t.Fatal("locked off")
	}
}
