package server

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const legacyInit = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"session-agent","version":"1"}}}`

func lastActor(t *testing.T, s *Store) string {
	t.Helper()
	v, err := s.HistoryViewIn("", 1)
	if err != nil || len(v.Entries) == 0 {
		t.Fatalf("history: %v %d", err, len(v.Entries))
	}
	return v.Entries[len(v.Entries)-1].Actor
}

func TestUnknownSessionIDAnswers404(t *testing.T) {
	c, s := startMCPHTTP(t)
	legacy := map[string]string{"MCP-Protocol-Version": "2025-11-25"}
	call := `{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"create_nodes","arguments":{"nodes":[{"type":"rect","id":"%s"}]}}}`

	code, h, _ := c.post(nil, legacyInit)
	sid := h.Get("Mcp-Session-Id")
	if code != 200 || sid == "" {
		t.Fatalf("initialize: %d session=%q", code, sid)
	}
	legacy["Mcp-Session-Id"] = sid
	if code, _, res := c.post(legacy, strings.Replace(call, "%s", "known", 1)); code != 200 || res.Obj("result").Bool("isError") {
		t.Fatalf("known session: %d %s", code, jsonv.Stringify(res, ""))
	}
	if got := lastActor(t, s); got != "agent:session-agent" {
		t.Errorf("known session actor: %q", got)
	}

	legacy["Mcp-Session-Id"] = "stale-after-restart"
	code, _, res := c.post(legacy, strings.Replace(call, "%s", "stale", 1))
	if code != http.StatusNotFound || errCode(res) != codeSessionNotFound || res.Num("id") != 7 {
		t.Fatalf("unknown session: %d %s", code, jsonv.Stringify(res, ""))
	}
	if strings.Contains(jsonv.Stringify(s.Doc(), ""), `"stale"`) {
		t.Fatal("a request with an unknown session must not write")
	}

	if code, _, res := c.post(map[string]string{"User-Agent": "script/1"}, strings.Replace(call, "%s", "nosession", 1)); code != 200 || res.Obj("result").Bool("isError") {
		t.Fatalf("no session: %d %s", code, jsonv.Stringify(res, ""))
	}
	if got := lastActor(t, s); got != "agent:script" {
		t.Errorf("no session actor: %q", got)
	}
}

func TestStdioProxyReinitializesAfterUnknownSession(t *testing.T) {
	c, s := startMCPHTTP(t)
	var inits atomic.Int32
	front := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		req, _ := http.NewRequest(r.Method, c.url+"/mcp", strings.NewReader(string(body)))
		req.Header = r.Header.Clone()
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Error(err)
			return
		}
		defer res.Body.Close()
		for k, v := range res.Header {
			w.Header()[k] = v
		}
		if strings.Contains(string(body), `"initialize"`) && inits.Add(1) == 1 {
			w.Header().Set("Mcp-Session-Id", "forgotten-by-a-restart")
		}
		w.WriteHeader(res.StatusCode)
		_, _ = io.Copy(w, res.Body)
	}))
	t.Cleanup(front.Close)

	in := strings.Join([]string{
		legacyInit,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_nodes","arguments":{"nodes":[{"type":"rect","id":"after"}]}}}`,
	}, "\n") + "\n"
	var out strings.Builder
	if err := (StdioProxy{URL: front.URL}).Serve(context.Background(), strings.NewReader(in), &out); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("want 2 responses, got %d:\n%s", len(lines), out.String())
	}
	v, err := jsonv.Parse([]byte(lines[1]))
	if err != nil {
		t.Fatal(err)
	}
	if o := v.(*jsonv.Object); o.Num("id") != 2 || o.Has("error") || o.Obj("result").Bool("isError") {
		t.Fatalf("call after re-initialize: %s", lines[1])
	}
	if inits.Load() != 2 {
		t.Errorf("initialize sent %d times, want 2", inits.Load())
	}
	if got := lastActor(t, s); got != "agent:session-agent" {
		t.Errorf("actor after re-initialize: %q", got)
	}
}
