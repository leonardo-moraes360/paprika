package httpsig

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const rfcEd25519Public = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAJrQLj5P/89iXES9+vFgrIy29clF9CC/oPPsw3c5D0bs=
-----END PUBLIC KEY-----`

var fixed = time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)

func clock() time.Time { return fixed }

func resolverFor(id string, pub crypto.PublicKey) KeyResolver {
	return func(_ context.Context, keyID string) (crypto.PublicKey, error) {
		if keyID != id {
			return nil, errors.New("unknown key")
		}
		return pub, nil
	}
}

func rsaKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func edKey(t *testing.T) ed25519.PrivateKey {
	t.Helper()
	_, k, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func post(body []byte) *http.Request {
	req := httptest.NewRequest(http.MethodPost, "https://paprika.test/actors/lib/inbox?x=1", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/activity+json")
	return req
}

func TestRFC9421Ed25519Vector(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "https://example.com/foo?param=Value&Pet=dog", strings.NewReader(`{"hello": "world"}`))
	req.Header.Set("Date", "Tue, 20 Apr 2021 02:07:55 GMT")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Content-Length", "18")
	req.Header.Set("Signature-Input", `sig-b26=("date" "@method" "@path" "@authority" "content-type" "content-length");created=1618884473;keyid="test-key-ed25519"`)
	req.Header.Set("Signature", `sig-b26=:wqcAqbmYJ2ji2glfAMaRy4gruYYnx2nEFN2HN6jrnDnQCK1u02Gb04v9EDgwUPiu4A0w6vuQv5lIp5WPpBKRCw==:`)
	pub, err := ParsePublicKeyPEM(rfcEd25519Public)
	if err != nil {
		t.Fatal(err)
	}
	v := Verifier{Resolve: resolverFor("test-key-ed25519", pub), Now: func() time.Time { return time.Unix(1618884473, 0) }}
	got, err := v.Verify(context.Background(), req, nil)
	if err != nil {
		t.Fatalf("RFC 9421 B.2.6 vector: %v", err)
	}
	if got.Scheme != SchemeRFC9421 || got.KeyID != "test-key-ed25519" {
		t.Fatalf("got %+v", got)
	}
}

func TestRoundTrip(t *testing.T) {
	body := []byte(`{"type":"Follow"}`)
	for _, tc := range []struct {
		name   string
		key    crypto.Signer
		scheme string
	}{
		{"cavage rsa", rsaKey(t), SchemeCavage},
		{"cavage ed25519", edKey(t), SchemeCavage},
		{"rfc9421 rsa", rsaKey(t), SchemeRFC9421},
		{"rfc9421 ed25519", edKey(t), SchemeRFC9421},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := Signer{KeyID: "https://paprika.test/actors/lib#main-key", Key: tc.key, Now: clock}
			req := post(body)
			var err error
			if tc.scheme == SchemeCavage {
				err = s.SignCavage(req, body)
			} else {
				err = s.SignRFC9421(req, body)
			}
			if err != nil {
				t.Fatal(err)
			}
			v := Verifier{Resolve: resolverFor(s.KeyID, tc.key.Public()), Now: clock}
			got, err := v.Verify(context.Background(), req, body)
			if err != nil {
				t.Fatal(err)
			}
			if got.Scheme != tc.scheme || got.KeyID != s.KeyID {
				t.Fatalf("got %+v", got)
			}
			if _, err := v.Verify(context.Background(), req, []byte(`{"type":"Delete"}`)); !errors.Is(err, ErrDigestMismatch) {
				t.Fatalf("tampered body: %v", err)
			}
		})
	}
}

func TestSignedGetWithoutBody(t *testing.T) {
	k := rsaKey(t)
	s := Signer{KeyID: "k", Key: k, Now: clock}
	for _, sign := range []func(*http.Request, []byte) error{s.SignCavage, s.SignRFC9421} {
		req := httptest.NewRequest(http.MethodGet, "https://masto.test/users/ana", nil)
		if err := sign(req, nil); err != nil {
			t.Fatal(err)
		}
		v := Verifier{Resolve: resolverFor("k", k.Public()), Now: clock}
		if _, err := v.Verify(context.Background(), req, nil); err != nil {
			t.Fatal(err)
		}
	}
}

func TestRejects(t *testing.T) {
	k := rsaKey(t)
	body := []byte(`{}`)
	s := Signer{KeyID: "k", Key: k, Now: clock}
	v := Verifier{Resolve: resolverFor("k", k.Public()), Now: clock}
	ctx := context.Background()

	if _, err := v.Verify(ctx, post(body), body); !errors.Is(err, ErrNoSignature) {
		t.Fatalf("unsigned: %v", err)
	}

	stale := Signer{KeyID: "k", Key: k, Now: func() time.Time { return fixed.Add(-2 * time.Hour) }}
	for _, sign := range []func(*http.Request, []byte) error{stale.SignCavage, stale.SignRFC9421} {
		req := post(body)
		if err := sign(req, body); err != nil {
			t.Fatal(err)
		}
		if _, err := v.Verify(ctx, req, body); !errors.Is(err, ErrStale) {
			t.Fatalf("stale: %v", err)
		}
	}

	other := Verifier{Resolve: resolverFor("k", rsaKey(t).Public()), Now: clock}
	for _, sign := range []func(*http.Request, []byte) error{s.SignCavage, s.SignRFC9421} {
		req := post(body)
		if err := sign(req, body); err != nil {
			t.Fatal(err)
		}
		if _, err := other.Verify(ctx, req, body); !errors.Is(err, ErrBadSignature) {
			t.Fatalf("wrong key: %v", err)
		}
	}

	req := post(body)
	if err := s.SignCavage(req, body); err != nil {
		t.Fatal(err)
	}
	req.URL.Path = "/actors/other/inbox"
	if _, err := v.Verify(ctx, req, body); !errors.Is(err, ErrBadSignature) {
		t.Fatalf("moved target: %v", err)
	}

	req = post(body)
	req.Header.Set("Date", fixed.Format(http.TimeFormat))
	req.Header.Set("Signature", `keyId="k",headers="host date",signature="AAAA"`)
	if _, err := v.Verify(ctx, req, body); err == nil || !strings.Contains(err.Error(), "(request-target)") {
		t.Fatalf("uncovered target: %v", err)
	}

	req = post(body)
	req.Header.Set("Signature-Input", `sig1=("@method" "@target-uri");created=1764936000;keyid="k"`)
	req.Header.Set("Signature", `sig1=:AAAA:`)
	if _, err := v.Verify(ctx, req, body); err == nil || !strings.Contains(err.Error(), "content-digest") && !errors.Is(err, ErrStale) {
		t.Fatalf("uncovered digest: %v", err)
	}

	req = post(body)
	req.Header.Set("Signature-Input", `sig1=("@authority");created=1764936000;keyid="k"`)
	req.Header.Set("Signature", `sig1=:AAAA:`)
	if _, err := v.Verify(ctx, req, body); err == nil || !strings.Contains(err.Error(), "@method") {
		t.Fatalf("uncovered method: %v", err)
	}
}

func TestDigests(t *testing.T) {
	body := []byte("hello")
	if err := checkDigestHeader(DigestHeader(body), body); err != nil {
		t.Fatal(err)
	}
	if err := checkContentDigest(ContentDigest(body), body); err != nil {
		t.Fatal(err)
	}
	if err := checkDigestHeader("MD5=abc", body); err == nil {
		t.Fatal("MD5 accepted")
	}
	if err := checkContentDigest("sha-256=:!!:", body); err == nil {
		t.Fatal("bad base64 accepted")
	}
	if err := checkContentDigest(ContentDigest([]byte("other")), body); !errors.Is(err, ErrDigestMismatch) {
		t.Fatalf("mismatch: %v", err)
	}
}

func TestParseDictionary(t *testing.T) {
	d, err := parseDictionary(`sig1=("@method" "content-digest";req);created=1;keyid="a\"b", sig2=:AQID:;x, flag`)
	if err != nil {
		t.Fatal(err)
	}
	if len(d) != 3 || !d[0].inner || len(d[0].items) != 2 || d[0].params["keyid"] != `a"b` {
		t.Fatalf("got %+v", d)
	}
	if string(d[1].bytes) != "\x01\x02\x03" || d[1].params["x"] != "?1" || d[2].raw != "?1" {
		t.Fatalf("got %+v", d[1:])
	}
	for _, bad := range []string{`a=(`, `a=:abc`, `a="x`, `a=1,`, `A=1`, `a=1 b=2`, `a=`, `a=?`} {
		if _, err := parseDictionary(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
}

func TestPEM(t *testing.T) {
	k := rsaKey(t)
	p, err := PublicKeyPEM(k.Public())
	if err != nil {
		t.Fatal(err)
	}
	got, err := ParsePublicKeyPEM(p)
	if err != nil || !k.PublicKey.Equal(got) {
		t.Fatalf("pkix: %v", err)
	}
	pk1 := string(pem.EncodeToMemory(&pem.Block{Type: "RSA PUBLIC KEY", Bytes: x509.MarshalPKCS1PublicKey(&k.PublicKey)}))
	if got, err := ParsePublicKeyPEM(pk1); err != nil || !k.PublicKey.Equal(got) {
		t.Fatalf("pkcs1: %v", err)
	}
	if _, err := ParsePublicKeyPEM("nope"); err == nil {
		t.Fatal("garbage accepted")
	}
	der, err := x509.MarshalPKCS8PrivateKey(edKey(t))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ParsePublicKeyPEM(string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))); err == nil {
		t.Fatal("private key accepted")
	}
}
