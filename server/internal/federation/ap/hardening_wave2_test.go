package ap

import (
	"context"
	"crypto"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"testing"
)

func TestWave2NonPublicIPv6PrefixesBlocked(t *testing.T) {
	blocked := []string{
		"0.0.0.1",
		"64:ff9b:1::1",
		"100::1",
		"2001:2::1",
		"2002:c000:0201::1",
		"fec0::1",
	}
	for _, s := range blocked {
		ip := netip.MustParseAddr(s)
		if err := checkAddr(ip, nil); !errors.Is(err, ErrForbiddenAddress) {
			t.Errorf("checkAddr(%s): got %v, want ErrForbiddenAddress", s, err)
		}
	}
}

func TestWave2ClientBlocksCrossHostRedirects(t *testing.T) {
	c := NewHTTPClient(nil, nil)
	via := []*http.Request{httptest.NewRequest("GET", "https://a.example/actor", nil)}
	same := httptest.NewRequest("GET", "https://a.example/actor2", nil)
	if err := c.CheckRedirect(same, via); err != nil {
		t.Fatalf("same-host https redirect refused: %v", err)
	}
	cross := httptest.NewRequest("GET", "https://b.example/actor", nil)
	if err := c.CheckRedirect(cross, via); err == nil {
		t.Fatal("cross-host redirect was allowed")
	}
}

type failOnFetchReceiver struct {
	fetched int
}

func (f *failOnFetchReceiver) Blocked(context.Context, string) (bool, error) { return false, nil }
func (f *failOnFetchReceiver) Known(context.Context, string) (bool, error)   { return false, nil }
func (f *failOnFetchReceiver) ActorKey(context.Context, string, bool) (crypto.PublicKey, string, error) {
	f.fetched++
	return nil, "", errors.New("should not fetch")
}
func (f *failOnFetchReceiver) Receive(context.Context, Activity) error { return nil }

func TestWave2InboxRejectsWrongHostAndCrossHostKeyBeforeFetch(t *testing.T) {
	base, _ := url.Parse("https://paprika.example")
	rec := &failOnFetchReceiver{}
	h := &Handler{Base: base, Inbox: rec}

	// Wrong Host header must fail before fetching any key.
	req := httptest.NewRequest("POST", "https://other.example/fed/inbox", strings.NewReader(`{}`))
	req.Host = "other.example"
	if err := h.verify(context.Background(), req, []byte(`{}`), "https://remote.example/u/a"); err == nil {
		t.Fatal("expected mismatched Host header to be rejected")
	}
	if rec.fetched != 0 {
		t.Fatalf("ActorKey called on mismatched Host: %d", rec.fetched)
	}

	// Matching Host but Signature keyId on a different host than actor must fail before ActorKey.
	req2 := httptest.NewRequest("POST", "https://paprika.example/fed/inbox", strings.NewReader(`{}`))
	req2.Host = "paprika.example"
	req2.Header.Set("Date", "Fri, 11 Dec 2026 19:00:00 GMT")
	req2.Header.Set("Digest", "SHA-256=RBNvo1WzZ4oRRq0W9+hknpT7T8If536DEMBg9hyq/4o=")
	req2.Header.Set("Signature", `keyId="https://evil.example/k#main",algorithm="rsa-sha256",headers="(request-target) host date digest",signature="AAAA"`)
	if err := h.verify(context.Background(), req2, []byte(`{}`), "https://remote.example/u/a"); err == nil {
		t.Fatal("expected cross-host keyId to be rejected")
	}
	if rec.fetched != 0 {
		t.Fatalf("ActorKey called for cross-host keyId: %d", rec.fetched)
	}
}
