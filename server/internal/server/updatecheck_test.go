package server

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func releaseServer(t *testing.T, body string, status int) (*httptest.Server, *atomic.Int32) {
	return repoServer(t, map[string]response{"/releases/latest": {status, body}})
}

type response struct {
	status int
	body   string
}

func repoServer(t *testing.T, routes map[string]response) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		res, ok := routes[r.URL.Path]
		if !ok {
			res = response{404, `{"message":"Not Found"}`}
		}
		if ua := r.Header.Get("User-Agent"); !strings.HasPrefix(ua, "paprika/") {
			t.Errorf("User-Agent %q", ua)
		}
		if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
			t.Errorf("the check must not send credentials")
		}
		w.WriteHeader(res.status)
		io.WriteString(w, res.body)
	}))
	t.Cleanup(srv.Close)
	return srv, &hits
}

const release020 = `{"tag_name":"v0.2.0","html_url":"https://github.com/leonardo-moraes360/paprika/releases/tag/v0.2.0","published_at":"2026-12-10T12:00:00Z","draft":false,"prerelease":false}`

func newChecker(t *testing.T, current, url string) *UpdateChecker {
	t.Helper()
	s, _ := openTemp(t)
	t.Setenv("PAPRIKA_UPDATE_CHECK", "")
	u := NewUpdateChecker(s.DB(), current)
	u.API = url
	return u
}

func TestSemverOrder(t *testing.T) {
	ordered := []string{"0.1.0-alpha", "0.1.0-alpha.1", "0.1.0-alpha.beta", "0.1.0-beta.2", "0.1.0-beta.11", "0.1.0-rc.1", "0.1.0", "0.1.1", "0.2.0", "1.0.0", "10.0.0"}
	for i := 0; i+1 < len(ordered); i++ {
		a, okA := parseSemver(ordered[i])
		b, okB := parseSemver(ordered[i+1])
		if !okA || !okB {
			t.Fatalf("parse %q %q", ordered[i], ordered[i+1])
		}
		if compareSemver(a, b) >= 0 || compareSemver(b, a) <= 0 {
			t.Fatalf("%s should come before %s", ordered[i], ordered[i+1])
		}
	}
	a, _ := parseSemver("0.1.0+src")
	b, _ := parseSemver("v0.1.0")
	if compareSemver(a, b) != 0 {
		t.Fatal("build metadata must not change the order")
	}
	for _, bad := range []string{"dev", "", "1.2", "1.2.3.4", "01.2.3", "1.2.3-", "x.y.z"} {
		if _, ok := parseSemver(bad); ok {
			t.Fatalf("%q should not parse", bad)
		}
	}
}

func TestUpdateCheckIsOffByDefaultAndSendsNothing(t *testing.T) {
	srv, hits := releaseServer(t, release020, 200)
	u := newChecker(t, "0.1.0", srv.URL)
	if u.Enabled() {
		t.Fatal("the check must start off")
	}
	if err := u.Check(context.Background()); !errors.Is(err, ErrUpdateDisabled) {
		t.Fatalf("Check while off: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { u.Run(ctx); close(done) }()
	time.Sleep(50 * time.Millisecond)
	cancel()
	<-done
	if hits.Load() != 0 {
		t.Fatalf("%d requests while off", hits.Load())
	}
	st := u.Status()
	if st.Has("latest") || st.Has("checkedAt") {
		t.Fatalf("status while off: %v", st)
	}
	if v, _ := st.Get("updateAvailable"); v != false {
		t.Fatalf("updateAvailable %v", v)
	}
}

func TestUpdateCheckFindsANewerRelease(t *testing.T) {
	srv, hits := releaseServer(t, release020, 200)
	u := newChecker(t, "0.1.0+src", srv.URL)
	var logged []string
	u.Log = func(s string) { logged = append(logged, s) }
	if err := u.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	if err := u.Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	st := u.Status()
	if v, _ := st.Get("updateAvailable"); v != true {
		t.Fatalf("status %v", st)
	}
	latest := st.Obj("latest")
	if latest.Str("version") != "0.2.0" || !strings.Contains(latest.Str("url"), "/releases/tag/v0.2.0") {
		t.Fatalf("latest %v", latest)
	}
	if hits.Load() != 1 || len(logged) != 1 || !strings.Contains(logged[0], "0.2.0") {
		t.Fatalf("hits %d log %v", hits.Load(), logged)
	}
	if u.due() {
		t.Fatal("a check just answered should wait a day")
	}
	u.Now = func() time.Time { return time.Now().Add(25 * time.Hour) }
	if !u.due() {
		t.Fatal("a day later the check is due")
	}
	if err := u.SetEnabled(false); err != nil {
		t.Fatal(err)
	}
	if st := u.Status(); st.Has("latest") {
		t.Fatalf("turning it off forgets the answer: %v", st)
	}
}

func TestUpdateCheckSameOrOlderRelease(t *testing.T) {
	srv, _ := releaseServer(t, release020, 200)
	for _, current := range []string{"0.2.0", "0.3.0-rc.1", "1.0.0"} {
		u := newChecker(t, current, srv.URL)
		_ = u.SetEnabled(true)
		if err := u.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if v, _ := u.Status().Get("updateAvailable"); v != false {
			t.Fatalf("%s: update offered", current)
		}
	}
}

func TestUpdateCheckFailures(t *testing.T) {
	for _, c := range []struct {
		body   string
		status int
	}{
		{"{}", 500},
		{"{}", 404},
		{"not json", 200},
		{`{"tag_name":"v0.3.0-rc.1","prerelease":true}`, 200},
		{`{"tag_name":"nightly"}`, 200},
	} {
		srv, _ := releaseServer(t, c.body, c.status)
		u := newChecker(t, "0.1.0", srv.URL)
		_ = u.SetEnabled(true)
		if err := u.Check(context.Background()); err == nil {
			t.Fatalf("%q: no error", c.body)
		}
		st := u.Status()
		if st.Str("error") == "" || st.Has("latest") {
			t.Fatalf("%q: status %v", c.body, st)
		}
		if u.due() {
			t.Fatal("a failure waits an hour before the next try")
		}
	}
}

func TestUpdateCheckLocks(t *testing.T) {
	srv, _ := releaseServer(t, release020, 200)
	dev := newChecker(t, "dev", srv.URL)
	if dev.Locked() != "dev" || dev.Enabled() || !errors.Is(dev.SetEnabled(true), ErrUpdateDev) {
		t.Fatal("a dev build cannot turn the check on")
	}
	s, _ := openTemp(t)
	t.Setenv("PAPRIKA_UPDATE_CHECK", "on")
	on := NewUpdateChecker(s.DB(), "0.1.0")
	if on.Locked() != "env" || !on.Enabled() || !errors.Is(on.SetEnabled(false), ErrUpdateLocked) {
		t.Fatal("PAPRIKA_UPDATE_CHECK=on forces the check on")
	}
	t.Setenv("PAPRIKA_UPDATE_CHECK", "off")
	off := NewUpdateChecker(s.DB(), "0.1.0")
	if off.Enabled() || off.Locked() != "env" {
		t.Fatal("PAPRIKA_UPDATE_CHECK=off forces the check off")
	}
}

func TestUpdateInstallKind(t *testing.T) {
	t.Setenv("PAPRIKA_INSTALL", "docker")
	if got := detectInstall("0.1.0+src"); got != "compose" {
		t.Fatalf("compose build: %s", got)
	}
	if got := detectInstall("0.1.0"); got != "image" {
		t.Fatalf("published image: %s", got)
	}
}

func TestUpdateCheckHTTP(t *testing.T) {
	srv, _ := releaseServer(t, release020, 200)
	s, _ := openTemp(t)
	t.Setenv("PAPRIKA_UPDATE_CHECK", "")
	u := NewUpdateChecker(s.DB(), "0.1.0")
	u.API = srv.URL
	h, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0, Updates: u})
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	for _, c := range []struct {
		method, path, body string
		status             int
		sub                string
	}{
		{"GET", "/api/version", "", 200, `"enabled":false`},
		{"POST", "/api/version", "", 405, "method not allowed"},
		{"POST", "/api/version/check", "", 409, "update check is off"},
		{"PUT", "/api/version/check", `{"enabled":"yes"}`, 400, ""},
		{"PUT", "/api/version/check", `{"enabled":true}`, 200, `"enabled":true`},
		{"POST", "/api/version/check", "", 200, `"updateAvailable":true`},
		{"GET", "/api/version", "", 200, `"version":"0.2.0"`},
		{"DELETE", "/api/version/check", "", 405, "method not allowed"},
		{"PUT", "/api/version/check", `{"enabled":false}`, 200, `"updateAvailable":false`},
	} {
		status, body, _ := httpDo(t, h, c.method, c.path, nil, c.body)
		if status != c.status || !strings.Contains(body, c.sub) {
			t.Fatalf("%s %s: %d %s", c.method, c.path, status, body)
		}
	}
}

func TestUpdateCheckFallsBackToTagsWithoutReleases(t *testing.T) {
	srv, _ := repoServer(t, map[string]response{
		"/tags": {200, `[{"name":"v0.10.0-rc.1"},{"name":"v0.2.0"},{"name":"v0.9.1"},{"name":"nightly"},{"name":"v0.1.0"}]`},
	})
	u := newChecker(t, "0.2.0", srv.URL)
	_ = u.SetEnabled(true)
	if err := u.Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	latest := u.Status().Obj("latest")
	if latest.Str("version") != "0.9.1" || latest.Str("url") != "https://github.com/leonardo-moraes360/paprika/releases/tag/v0.9.1" {
		t.Fatalf("latest %v", latest)
	}
}
