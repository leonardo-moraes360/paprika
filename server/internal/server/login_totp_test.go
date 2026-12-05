package server

import (
	"encoding/base32"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/totp"
)

func totpSecret(t *testing.T, r reply) []byte {
	t.Helper()
	s, _ := r.body["secret"].(string)
	raw, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(s)
	if err != nil || len(raw) != totp.SecretSize {
		t.Fatalf("secret: %s", r.raw)
	}
	if uri, _ := r.body["uri"].(string); !strings.HasPrefix(uri, "otpauth://totp/Paprika:Leonardo?") {
		t.Fatalf("uri: %s", r.raw)
	}
	return raw
}

func TestTwoFactorOnUnlock(t *testing.T) {
	e := startLogin(t, "")
	owner, codes := setupOwner(t, e)
	if r := owner.do("GET", "/api/auth/state", nil); r.body["twoFactor"] != false {
		t.Fatalf("state before: %s", r.raw)
	}
	if r := e.browser(t).do("POST", "/api/auth/2fa/setup", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("setup without a session: %d", r.status)
	}
	if r := owner.do("POST", "/api/auth/2fa/enable", map[string]string{"code": "123456"}); r.status != http.StatusConflict {
		t.Fatalf("enable before setup: %d", r.status)
	}
	secret := totpSecret(t, owner.do("POST", "/api/auth/2fa/setup", nil))
	if r := owner.do("POST", "/api/auth/2fa/enable", map[string]string{"code": "000000"}); r.status != http.StatusUnauthorized {
		t.Fatalf("wrong code: %d", r.status)
	}
	now := e.clock.now()
	if r := owner.do("POST", "/api/auth/2fa/enable", map[string]string{"code": totp.Code(secret, totp.Step(now))}); r.status != 200 {
		t.Fatalf("enable: %d %s", r.status, r.raw)
	}
	if r := owner.do("GET", "/api/auth/state", nil); r.body["twoFactor"] != true {
		t.Fatalf("state after: %s", r.raw)
	}

	e.restart(t, "")
	b := e.browser(t)
	r := b.do("POST", "/api/auth/unlock", map[string]string{"password": ownerPassword})
	if r.status != http.StatusUnauthorized || r.body["twoFactor"] != true {
		t.Fatalf("password alone: %d %s", r.status, r.raw)
	}
	if r := b.do("GET", "/api/document", nil); r.status != http.StatusLocked {
		t.Fatalf("still locked: %d", r.status)
	}
	if r := b.do("POST", "/api/auth/unlock", map[string]string{"password": "wrong password!!", "totp": "123456"}); r.status != http.StatusUnauthorized || r.body["twoFactor"] != nil {
		t.Fatalf("wrong password must not reveal 2FA: %d %s", r.status, r.raw)
	}
	e.clock.mu.Lock()
	e.clock.t = e.clock.t.Add(2 * time.Minute)
	e.clock.mu.Unlock()
	now = e.clock.now()
	if r := b.do("POST", "/api/auth/unlock", map[string]string{"password": ownerPassword, "totp": "000000"}); r.status != http.StatusUnauthorized || r.body["twoFactor"] != true {
		t.Fatalf("wrong code: %d %s", r.status, r.raw)
	}
	code := totp.Code(secret, totp.Step(now))
	if r := b.do("POST", "/api/auth/unlock", map[string]string{"password": ownerPassword, "totp": code}); r.status != 200 {
		t.Fatalf("password and code: %d %s", r.status, r.raw)
	}
	other := e.browser(t)
	if r := other.do("POST", "/api/auth/unlock", map[string]string{"password": ownerPassword, "totp": code}); r.status != http.StatusUnauthorized {
		t.Fatalf("a used code signed in another browser: %d", r.status)
	}

	e.restart(t, "")
	c := e.browser(t)
	if r := c.do("POST", "/api/auth/unlock", map[string]string{"code": codes[0], "newPassword": "a brand new password"}); r.status != 200 {
		t.Fatalf("recovery code without the phone: %d %s", r.status, r.raw)
	}
	if r := c.do("GET", "/api/auth/state", nil); r.body["twoFactor"] != true {
		t.Fatalf("a recovery code turned 2FA off: %s", r.raw)
	}
	if r := c.do("POST", "/api/auth/2fa/disable", map[string]string{"password": ownerPassword}); r.status != http.StatusUnauthorized {
		t.Fatalf("disable with the old password: %d", r.status)
	}
	if r := c.do("POST", "/api/auth/2fa/disable", map[string]string{"password": "a brand new password"}); r.status != 200 {
		t.Fatalf("disable: %d %s", r.status, r.raw)
	}
	e.restart(t, "")
	if r := e.browser(t).do("POST", "/api/auth/unlock", map[string]string{"password": "a brand new password"}); r.status != 200 {
		t.Fatalf("password alone after disabling: %d %s", r.status, r.raw)
	}
}
