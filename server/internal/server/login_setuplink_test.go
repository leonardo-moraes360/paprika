package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

type bridgeBrowser struct {
	t       *testing.T
	env     *loginEnv
	cookies map[string]string
}

func (e *loginEnv) bridge(t *testing.T) *bridgeBrowser {
	return &bridgeBrowser{t: t, env: e, cookies: map[string]string{}}
}

func (b *bridgeBrowser) do(method, path string, body any) reply {
	b.t.Helper()
	var payload string
	if body != nil {
		data, _ := json.Marshal(body)
		payload = string(data)
	}
	r := httptest.NewRequest(method, path, strings.NewReader(payload))
	r.RemoteAddr = "172.17.0.1:40000"
	r.Host = "localhost:" + strconv.Itoa(b.env.srv.Port)
	for k, v := range b.cookies {
		r.AddCookie(&http.Cookie{Name: k, Value: v})
	}
	w := httptest.NewRecorder()
	(*b.env.srv.handler.Load()).ServeHTTP(w, r)
	res := w.Result()
	for _, c := range res.Cookies() {
		if c.MaxAge < 0 {
			delete(b.cookies, c.Name)
		} else {
			b.cookies[c.Name] = c.Value
		}
	}
	out := reply{status: res.StatusCode, header: res.Header, raw: w.Body.String()}
	_ = json.Unmarshal(w.Body.Bytes(), &out.body)
	return out
}

func setupLinkPath(t *testing.T, e *loginEnv) string {
	t.Helper()
	r := e.browser(t).do("POST", SetupLinkPath, nil)
	path, _ := r.body["path"].(string)
	if r.status != 200 || !strings.HasPrefix(path, "/?setup=") {
		t.Fatalf("setup link: %d %s", r.status, r.raw)
	}
	return path
}

func TestBridgeBrowserCannotClaimTheSetupAlone(t *testing.T) {
	e := startLogin(t, "")
	b := e.bridge(t)
	if r := b.do("GET", "/", nil); r.status == http.StatusSeeOther || b.cookies[SetupCookie] != "" {
		t.Fatalf("a browser behind the Docker bridge claimed the setup: %d %v", r.status, b.cookies)
	}
	if r := b.do("POST", SetupLinkPath, nil); r.status != http.StatusForbidden {
		t.Fatalf("setup link from the bridge: %d %s", r.status, r.raw)
	}
	if r := b.do("POST", "/api/auth/setup", map[string]string{"name": "Leo", "password": ownerPassword}); r.status != http.StatusForbidden {
		t.Fatalf("setup from the bridge without a link: %d %s", r.status, r.raw)
	}
	if r := b.do("GET", "/?setup=guess", nil); r.status != http.StatusSeeOther || b.cookies[SetupCookie] != "" {
		t.Fatalf("a guessed link: %d %v", r.status, b.cookies)
	}
}

func TestSetupLinkLetsABridgeBrowserFinishTheSetup(t *testing.T) {
	e := startLogin(t, "")
	path := setupLinkPath(t, e)
	b := e.bridge(t)
	r := b.do("GET", path+"&lang=pt-BR", nil)
	if r.status != http.StatusSeeOther || r.header.Get("Location") != "/?lang=pt-BR" || b.cookies[SetupCookie] == "" {
		t.Fatalf("visiting the link: %d %q %v", r.status, r.header.Get("Location"), b.cookies)
	}
	if r.header.Get("Referrer-Policy") != "no-referrer" || r.header.Get("Cache-Control") != "no-store" {
		t.Fatalf("link redirect headers: %v", r.header)
	}
	s := b.do("GET", "/api/auth/state", nil)
	if setup, _ := s.body["setup"].(map[string]any); setup["mine"] != true || setup["from"] != "172.17.0.1" {
		t.Fatalf("state after the link: %s", s.raw)
	}
	codes := codesOf(t, b.do("POST", "/api/auth/setup", map[string]string{"name": "Leo", "password": ownerPassword}))
	if r := b.do("POST", "/api/auth/setup/confirm", map[string]string{"code": codes[2]}); r.status != 200 || b.cookies[SessionCookie] == "" {
		t.Fatalf("confirm through the bridge: %d %s", r.status, r.raw)
	}
	if r := b.do("GET", "/api/document", nil); r.status != 200 {
		t.Fatalf("owner through the bridge: %d", r.status)
	}
	if r := e.browser(t).do("POST", SetupLinkPath, nil); r.status != http.StatusConflict {
		t.Fatalf("setup link after setup: %d %s", r.status, r.raw)
	}
}

func TestSetupLinkIsSingleUseShortLivedAndReplaced(t *testing.T) {
	e := startLogin(t, "")
	old := setupLinkPath(t, e)
	path := setupLinkPath(t, e)
	if b := e.bridge(t); b.do("GET", old, nil).status != http.StatusSeeOther || b.cookies[SetupCookie] != "" {
		t.Fatal("a replaced link still claims the setup")
	}
	e.clock.add(setupLinkWindow + time.Second)
	if b := e.bridge(t); b.do("GET", path, nil).status != http.StatusSeeOther || b.cookies[SetupCookie] != "" {
		t.Fatal("an expired link still claims the setup")
	}
	path = setupLinkPath(t, e)
	first := e.bridge(t)
	first.do("GET", path, nil)
	if first.cookies[SetupCookie] == "" {
		t.Fatal("a fresh link did not claim the setup")
	}
	second := e.bridge(t)
	if second.do("GET", path, nil); second.cookies[SetupCookie] != "" {
		t.Fatal("a used link claimed the setup twice")
	}
	if r := e.browser(t).do("POST", SetupLinkPath, nil); r.status != http.StatusConflict {
		t.Fatalf("setup link while a setup is in progress: %d %s", r.status, r.raw)
	}
	e.clock.add(setupWindow + time.Second)
	if r := e.browser(t).do("POST", SetupLinkPath, nil); r.status != http.StatusGone {
		t.Fatalf("setup link after the window expired: %d %s", r.status, r.raw)
	}
	for _, line := range e.logs {
		if strings.Contains(line, strings.TrimPrefix(path, "/?setup=")) {
			t.Fatalf("the link secret reached the log: %q", line)
		}
	}
}

func TestSetupLinkNeedsPost(t *testing.T) {
	e := startLogin(t, "")
	if r := e.browser(t).do("GET", SetupLinkPath, nil); r.status != http.StatusMethodNotAllowed {
		t.Fatalf("GET setup link: %d", r.status)
	}
}

func TestSetupLinkIsOffInTheDesktopApp(t *testing.T) {
	e, _, _ := startDesktop(t, "none")
	if r := e.browser(t).do("POST", SetupLinkPath, nil); r.status != http.StatusConflict {
		t.Fatalf("setup link in the desktop app: %d %s", r.status, r.raw)
	}
}

func TestSetupStateSaysWhenItRunsInDocker(t *testing.T) {
	t.Setenv("PAPRIKA_INSTALL", "docker")
	e := startLogin(t, "")
	s := e.bridge(t).do("GET", "/api/auth/state", nil)
	if setup, _ := s.body["setup"].(map[string]any); setup["docker"] != true || setup["claimed"] != false {
		t.Fatalf("state in Docker: %s", s.raw)
	}
}
