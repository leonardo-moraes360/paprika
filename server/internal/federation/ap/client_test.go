package ap

import (
	"context"
	"errors"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestCheckAddr(t *testing.T) {
	lab := []netip.Prefix{netip.MustParsePrefix("172.16.0.0/12")}
	for addr, ok := range map[string]bool{
		"8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "10.0.0.1": false, "192.168.1.1": false, "169.254.169.254": false, "::1": false,
		"fe80::1": false, "fc00::1": false, "100.64.0.1": false, "0.0.0.0": false, "224.0.0.1": false, "203.0.113.9": false,
		"172.30.0.10": false,
	} {
		err := checkAddr(netip.MustParseAddr(addr), nil)
		if (err == nil) != ok || (err != nil && !errors.Is(err, ErrForbiddenAddress)) {
			t.Errorf("%s: %v", addr, err)
		}
	}
	if err := checkAddr(netip.MustParseAddr("172.30.0.10"), lab); err != nil {
		t.Errorf("allowed lab range: %v", err)
	}
}

func TestParseAllow(t *testing.T) {
	got, err := ParseAllow(" 172.16.0.0/12, 10.1.2.3/8 ,")
	if err != nil || len(got) != 2 || got[1].String() != "10.0.0.0/8" {
		t.Fatalf("%v %v", got, err)
	}
	if _, err := ParseAllow("10.0.0.1"); err == nil {
		t.Fatal("a CIDR is required")
	}
}

func TestParseActor(t *testing.T) {
	id := "https://a.example/users/ana"
	good := map[string]any{
		"id": id, "type": "Person", "inbox": id + "/inbox", "outbox": id + "/outbox",
		"endpoints": map[string]any{"sharedInbox": "https://a.example/inbox"},
		"publicKey": map[string]any{"id": id + "#main-key", "owner": id, "publicKeyPem": "PEM"},
	}
	a, err := ParseActor(good, id)
	if err != nil || a.DeliveryInbox() != "https://a.example/inbox" || a.KeyID != id+"#main-key" {
		t.Fatalf("%+v %v", a, err)
	}
	bad := func(edit func(m map[string]any)) map[string]any {
		m := maps.Clone(good)
		edit(m)
		return m
	}
	for name, m := range map[string]map[string]any{
		"other id":      bad(func(m map[string]any) { m["id"] = "https://a.example/users/bia" }),
		"no inbox":      bad(func(m map[string]any) { delete(m, "inbox") }),
		"foreign inbox": bad(func(m map[string]any) { m["inbox"] = "https://evil.example/inbox" }),
		"http inbox":    bad(func(m map[string]any) { m["inbox"] = "http" + strings.TrimPrefix(id, "https") + "/inbox" }),
		"key of another": bad(func(m map[string]any) {
			m["publicKey"] = map[string]any{"id": id + "#k", "owner": "https://a.example/x"}
		}),
	} {
		if _, err := ParseActor(m, id); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestClientWebFingerAndSoftware(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/webfinger":
			if r.URL.Query().Get("resource") != "acct:marca@"+r.Host {
				w.WriteHeader(404)
				return
			}
			_, _ = w.Write([]byte(`{"links":[{"rel":"self","type":"application/activity+json","href":"` + srv.URL + `/fed/libraries/marca"}]}`))
		case "/.well-known/nodeinfo":
			_, _ = w.Write([]byte(`{"links":[{"rel":"` + "https://" + nodeInfoSchemaPrefix + `2.0","href":"` + srv.URL + `/ni"}]}`))
		case "/ni":
			_, _ = w.Write([]byte(`{"software":{"name":"Mastodon"}}`))
		case "/big":
			_, _ = w.Write(make([]byte, MaxBody+1))
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	c := &Client{HTTP: NewHTTPClient([]netip.Prefix{netip.MustParsePrefix("127.0.0.0/8")}, srv.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs)}
	host := strings.TrimPrefix(srv.URL, "https://")
	ctx := context.Background()
	if uri, err := c.WebFinger(ctx, "@marca@"+host); err != nil || uri != srv.URL+"/fed/libraries/marca" {
		t.Fatalf("webfinger: %q %v", uri, err)
	}
	if _, err := c.WebFinger(ctx, "bia@"+host); err == nil {
		t.Fatal("unknown handle")
	}
	if _, err := c.WebFinger(ctx, "marca@a/b"); err == nil {
		t.Fatal("bad host")
	}
	if sw, err := c.Software(ctx, host); err != nil || sw != "mastodon" {
		t.Fatalf("software: %q %v", sw, err)
	}
	if _, err := c.GetJSON(ctx, srv.URL+"/big"); err == nil {
		t.Fatal("over 1 MiB")
	}
	var se *StatusError
	if _, err := c.GetJSON(ctx, srv.URL+"/none"); !errors.As(err, &se) || !se.Permanent() {
		t.Fatalf("404: %v", err)
	}
	if _, err := c.GetJSON(ctx, "http"+strings.TrimPrefix(srv.URL, "https")+"/x"); err == nil {
		t.Fatal("plain http refused")
	}
	strict := &Client{HTTP: NewHTTPClient(nil, srv.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs)}
	if _, err := strict.GetJSON(ctx, srv.URL+"/ni"); !errors.Is(err, ErrForbiddenAddress) {
		t.Fatalf("loopback without allow: %v", err)
	}
}
