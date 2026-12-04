package server

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
)

const AccessCookie = "paprika_access"

const accessTokenParam = "token"

type accessGate struct {
	token   string
	cookie  string
	claimed atomic.Bool
}

func newAccessGate(token string) *accessGate {
	g := &accessGate{token: token}
	if token != "" {
		mac := hmac.New(sha256.New, []byte(token))
		mac.Write([]byte("paprika-browser-access/1"))
		g.cookie = hex.EncodeToString(mac.Sum(nil))
	}
	return g
}

func (g *accessGate) enabled() bool { return g.token != "" }

func sameSecret(given, want string) bool {
	a := sha256.Sum256([]byte(given))
	b := sha256.Sum256([]byte(want))
	return subtle.ConstantTimeCompare(a[:], b[:]) == 1
}

func (g *accessGate) bearerOK(r *http.Request) bool {
	scheme, given, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	return ok && strings.EqualFold(scheme, "Bearer") && sameSecret(strings.TrimSpace(given), g.token)
}

func (g *accessGate) cookieOK(r *http.Request) bool {
	c, err := r.Cookie(AccessCookie)
	return err == nil && sameSecret(c.Value, g.cookie)
}

func (g *accessGate) authorized(r *http.Request) bool {
	return !g.enabled() || g.bearerOK(r) || g.cookieOK(r)
}

func loopbackRemote(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func secureContext(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	host = strings.Trim(host, "[]")
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (g *accessGate) setCookie(w http.ResponseWriter, r *http.Request) {
	g.claimed.Store(true)
	http.SetCookie(w, &http.Cookie{Name: AccessCookie, Value: g.cookie, Path: "/", HttpOnly: true, Secure: secureContext(r), SameSite: http.SameSiteLaxMode})
}

func withoutToken(u *url.URL) string {
	q := u.Query()
	q.Del(accessTokenParam)
	out := url.URL{Path: u.Path, RawQuery: q.Encode()}
	if out.Path == "" {
		out.Path = "/"
	}
	return out.String()
}

const accessDeniedPage = "This Paprika requires an access credential.\n\n" +
	"Open this address once with ?token=<your token> appended, or send Authorization: Bearer <token>.\n" +
	"The token is the value of PAPRIKA_TOKEN given to the server.\n"

func isAPIPath(p string) bool {
	return p == "/mcp" || p == "/ws" || p == "/api" || strings.HasPrefix(p, "/api/")
}

func (g *accessGate) check(w http.ResponseWriter, r *http.Request) bool {
	if !g.enabled() {
		return true
	}
	p := r.URL.Path
	page := !isAPIPath(p) && (r.Method == http.MethodGet || r.Method == http.MethodHead)
	if given := r.URL.Query().Get(accessTokenParam); page && given != "" && sameSecret(given, g.token) {
		g.setCookie(w, r)
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, withoutToken(r.URL), http.StatusSeeOther)
		return false
	}
	if g.authorized(r) || p == "/api/health" {
		return true
	}
	switch {
	case p == "/mcp":
		w.Header().Set("WWW-Authenticate", `Bearer realm="paprika"`)
		jsonRPCHTTPError(w, http.StatusUnauthorized, -32001, "Unauthorized: this server requires Authorization: Bearer <PAPRIKA_TOKEN>", nil)
		return false
	case isAPIPath(p):
		w.Header().Set("WWW-Authenticate", `Bearer realm="paprika"`)
		send(w, http.StatusUnauthorized, errBody("unauthorized: send Authorization: Bearer <PAPRIKA_TOKEN> or open the app with ?token= once"), "")
		return false
	}
	if page && !r.URL.Query().Has(accessTokenParam) && loopbackRemote(r) && g.claimed.CompareAndSwap(false, true) {
		g.setCookie(w, r)
		return true
	}
	send(w, http.StatusUnauthorized, accessDeniedPage, "text/plain; charset=utf-8")
	return false
}
