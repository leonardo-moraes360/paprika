package server

import (
	"crypto/ed25519"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/paprikaoss/paprika/server/internal/libpkg"
	"github.com/paprikaoss/paprika/server/internal/totp"
)

func TestPublisherRotateWithLogin(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	keyPath := strings.TrimSuffix(e.keys, ".keys") + libpkg.KeySuffix

	if r := owner.do("GET", PublisherRotatePath, nil); r.status != http.StatusMethodNotAllowed {
		t.Fatalf("GET rotate: %d %s", r.status, r.raw)
	}
	if r := e.bridge(t).do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword}); r.status != http.StatusUnauthorized {
		t.Fatalf("remote without session: %d %s", r.status, r.raw)
	}
	if r := owner.do("POST", PublisherRotatePath, map[string]string{}); r.status != http.StatusBadRequest {
		t.Fatalf("missing password: %d %s", r.status, r.raw)
	}
	if r := owner.do("POST", PublisherRotatePath, map[string]string{"password": "wrong password!!"}); r.status != http.StatusUnauthorized {
		t.Fatalf("wrong password: %d %s", r.status, r.raw)
	}
	// Before any publisher key exists, rotating is refused with 409.
	if r := owner.do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword}); r.status != http.StatusConflict {
		t.Fatalf("rotate without key: %d %s", r.status, r.raw)
	}

	// Create the first publisher key in the keystore.
	v := loginVault{e.srv.env.lg}
	first, err := libpkg.EnsureVaultKey(v, keyPath)
	if err != nil {
		t.Fatal(err)
	}
	firstFP := libpkg.KeyFingerprint(first.Key.Public().(ed25519.PublicKey))

	// Owner session rotates with password.
	r := owner.do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword})
	if r.status != http.StatusOK {
		t.Fatalf("owner rotate: %d %s", r.status, r.raw)
	}
	if r.body["old"] != firstFP || r.body["new"] == firstFP || r.body["new"] == "" {
		t.Fatalf("unexpected fingerprints: %s", r.raw)
	}
	if r.body["rotations"] != keyPath+libpkg.RotationsSuffix {
		t.Fatalf("rotations path = %v", r.body["rotations"])
	}
	secondFP, _ := r.body["new"].(string)
	if _, err := os.Stat(keyPath); !os.IsNotExist(err) {
		t.Fatalf("rotate with login wrote a key file on disk: %v", err)
	}

	// Loopback CLI caller without a session cookie can also rotate with password.
	r2 := e.browser(t).do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword})
	if r2.status != http.StatusOK || r2.body["old"] != secondFP || r2.body["new"] == secondFP {
		t.Fatalf("loopback rotate: %d %s", r2.status, r2.raw)
	}
	rs, err := libpkg.LoadRotations(keyPath)
	if err != nil || len(rs) != 2 {
		t.Fatalf("rotations chain = %d, %v", len(rs), err)
	}

	// Enable 2FA: loopback caller must also supply TOTP, while owner session only needs password.
	secret := totpSecret(t, owner.do("POST", "/api/auth/2fa/setup", nil))
	now := e.clock.now()
	if r := owner.do("POST", "/api/auth/2fa/enable", map[string]string{"code": totp.Code(secret, totp.Step(now))}); r.status != http.StatusOK {
		t.Fatalf("enable 2fa: %d %s", r.status, r.raw)
	}
	e.clock.add(time.Minute)
	if r := e.browser(t).do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword}); r.status != http.StatusUnauthorized || r.body["twoFactor"] != true {
		t.Fatalf("loopback without 2fa: %d %s", r.status, r.raw)
	}
	code := totp.Code(secret, totp.Step(e.clock.now()))
	if r := e.browser(t).do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword, "totp": code}); r.status != http.StatusOK {
		t.Fatalf("loopback with 2fa: %d %s", r.status, r.raw)
	}
	if r := owner.do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword}); r.status != http.StatusOK {
		t.Fatalf("owner session with 2fa enabled: %d %s", r.status, r.raw)
	}

	// Locking refuses rotation with 423.
	if r := owner.do("POST", "/api/auth/lock", nil); r.status != http.StatusOK {
		t.Fatalf("lock: %d %s", r.status, r.raw)
	}
	if r := e.browser(t).do("POST", PublisherRotatePath, map[string]string{"password": ownerPassword}); r.status != http.StatusLocked {
		t.Fatalf("locked rotate: %d %s", r.status, r.raw)
	}
}
