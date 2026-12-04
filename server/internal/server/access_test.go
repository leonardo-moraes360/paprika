package server

import (
	"crypto/tls"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func noRedirect() *http.Client {
	return &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func request(t *testing.T, method, url string, header map[string]string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	res, err := noRedirect().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res, string(body)
}

func accessCookie(res *http.Response) string {
	for _, c := range res.Cookies() {
		if c.Name == AccessCookie {
			return c.Value
		}
	}
	return ""
}

func startGuarded(t *testing.T) *RunningServer {
	t.Helper()
	s, _ := openTemp(t)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0, AccessToken: "s3cret"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	return srv
}

func TestAccessTokenGuardsEveryAPISurface(t *testing.T) {
	srv := startGuarded(t)
	for _, path := range []string{"/api/document", "/api/workspaces", "/api/team", "/api/version", "/ws"} {
		res, _ := request(t, "GET", srv.URL+path, nil)
		if res.StatusCode != 401 || res.Header.Get("WWW-Authenticate") == "" {
			t.Errorf("%s without credential: %d", path, res.StatusCode)
		}
		if accessCookie(res) != "" {
			t.Errorf("%s handed out the browser cookie", path)
		}
		res, _ = request(t, "GET", srv.URL+path, map[string]string{"Authorization": "Bearer nope"})
		if res.StatusCode != 401 {
			t.Errorf("%s with a wrong token: %d", path, res.StatusCode)
		}
	}
	res, _ := request(t, "GET", srv.URL+"/api/document", map[string]string{"Authorization": "Bearer s3cret"})
	if res.StatusCode != 200 {
		t.Fatalf("bearer on /api/document: %d", res.StatusCode)
	}
	res, body := request(t, "GET", srv.URL+"/api/health", nil)
	if res.StatusCode != 200 || strings.Contains(body, "file") {
		t.Fatalf("/api/health without credential must answer only ok: %d %s", res.StatusCode, body)
	}
	_, body = request(t, "GET", srv.URL+"/api/health", map[string]string{"Authorization": "Bearer s3cret"})
	if !strings.Contains(body, "file") {
		t.Fatalf("/api/health with credential lost its details: %s", body)
	}
}

func TestAccessLinkSetsTheCookieAndDropsTheToken(t *testing.T) {
	srv := startGuarded(t)
	res, _ := request(t, "GET", srv.URL+"/w/abc?token=nope&x=1", nil)
	if res.StatusCode != 401 || accessCookie(res) != "" {
		t.Fatalf("wrong token in the link: %d", res.StatusCode)
	}
	res, _ = request(t, "GET", srv.URL+"/w/abc?token=s3cret&x=1", nil)
	cookie := accessCookie(res)
	if res.StatusCode != http.StatusSeeOther || cookie == "" || res.Header.Get("Location") != "/w/abc?x=1" {
		t.Fatalf("link: %d %q %q", res.StatusCode, res.Header.Get("Location"), cookie)
	}
	if strings.Contains(cookie, "s3cret") {
		t.Fatal("the cookie carries the token itself")
	}
	res, _ = request(t, "GET", srv.URL+"/api/document", map[string]string{"Cookie": AccessCookie + "=" + cookie})
	if res.StatusCode != 200 {
		t.Fatalf("cookie on /api/document: %d", res.StatusCode)
	}
	res, body := request(t, "GET", srv.URL+"/", nil)
	if res.StatusCode != 401 || !strings.Contains(body, "?token=") {
		t.Fatalf("the link closes the first-access window: %d %s", res.StatusCode, body)
	}
}

func TestFirstLoopbackAccessClaimsOnce(t *testing.T) {
	srv := startGuarded(t)
	first, _ := request(t, "GET", srv.URL+"/", nil)
	cookie := accessCookie(first)
	if cookie == "" || first.StatusCode == 401 {
		t.Fatalf("first access over loopback: %d", first.StatusCode)
	}
	second, _ := request(t, "GET", srv.URL+"/", nil)
	if second.StatusCode != 401 || accessCookie(second) != "" {
		t.Fatalf("second visitor: %d", second.StatusCode)
	}
	again, _ := request(t, "GET", srv.URL+"/", map[string]string{"Cookie": AccessCookie + "=" + cookie})
	if again.StatusCode == 401 {
		t.Fatal("the claimed browser lost access")
	}
}

func TestFirstAccessNeedsLoopbackRemote(t *testing.T) {
	g := newAccessGate("s3cret")
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "172.17.0.1:5000"
	w := &headerRecorder{h: http.Header{}}
	if g.check(w, r) || w.code != 401 {
		t.Fatalf("remote %s claimed the instance: %d", r.RemoteAddr, w.code)
	}
	r.RemoteAddr = "[::1]:5000"
	if !g.check(&headerRecorder{h: http.Header{}}, r) {
		t.Fatal("loopback over IPv6 could not claim")
	}
}

type headerRecorder struct {
	h    http.Header
	code int
}

func (r *headerRecorder) Header() http.Header         { return r.h }
func (r *headerRecorder) Write(b []byte) (int, error) { return len(b), nil }
func (r *headerRecorder) WriteHeader(code int)        { r.code = code }

func TestNoAccessTokenLeavesTheAPIOpen(t *testing.T) {
	c, _ := startMCPHTTP(t)
	res, _ := request(t, "GET", c.url+"/api/document", nil)
	if res.StatusCode != 200 || accessCookie(res) != "" {
		t.Fatalf("open API: %d", res.StatusCode)
	}
}

func BenchmarkAccessCheck(b *testing.B) {
	for name, token := range map[string]string{"no token": "", "bearer": "s3cret"} {
		g := newAccessGate(token)
		r := httptest.NewRequest("GET", "/api/document", nil)
		r.Header.Set("Authorization", "Bearer s3cret")
		w := &headerRecorder{h: http.Header{}}
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				if !g.check(w, r) {
					b.Fatal("refused")
				}
			}
		})
	}
}

func TestAccessCookieIsSecureOnLoopbackAndTLS(t *testing.T) {
	for host, want := range map[string]bool{"localhost:4777": true, "127.0.0.1:4777": true, "[::1]:4777": true, "192.168.0.10:4777": false, "paprika.lan:4777": false} {
		r := httptest.NewRequest("GET", "/", nil)
		r.Host = host
		if got := secureContext(r); got != want {
			t.Errorf("%s: secure %v", host, got)
		}
	}
	r := httptest.NewRequest("GET", "/", nil)
	r.Host = "paprika.lan"
	r.TLS = &tls.ConnectionState{}
	if !secureContext(r) {
		t.Error("TLS request without Secure")
	}
	srv := startGuarded(t)
	res, _ := request(t, "GET", srv.URL+"/?token=s3cret", nil)
	for _, c := range res.Cookies() {
		if c.Name == AccessCookie && !c.Secure {
			t.Fatal("loopback cookie without Secure")
		}
	}
}
