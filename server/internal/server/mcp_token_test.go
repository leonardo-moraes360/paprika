package server

import (
	"net/http"
	"testing"
)

func TestMCPTokenGuardsOnlyTheMCPEndpoint(t *testing.T) {
	s, _ := openTemp(t)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0, MCPToken: "s3cret"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	c := mcpHTTP{t, srv.URL}
	list := `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{` + modernMeta + `}}`
	for name, auth := range map[string]string{"no header": "", "wrong token": "Bearer nope", "wrong scheme": "Basic s3cret", "token without scheme": "s3cret"} {
		h := modernHeaders("tools/list", "")
		if auth != "" {
			h["Authorization"] = auth
		}
		code, hdr, res := c.post(h, list)
		if code != 401 || hdr.Get("WWW-Authenticate") == "" || errCode(res) != -32001 {
			t.Errorf("%s: %d %q", name, code, hdr.Get("WWW-Authenticate"))
		}
	}
	for _, auth := range []string{"Bearer s3cret", "bearer s3cret"} {
		h := modernHeaders("tools/list", "")
		h["Authorization"] = auth
		if code, _, res := c.post(h, list); code != 200 || res.Obj("result") == nil {
			t.Errorf("%q: %d", auth, code)
		}
	}
	resp, err := httpGet(srv.URL + "/api/health")
	if err != nil || resp != 200 {
		t.Fatalf("/api/health stays open: %d %v", resp, err)
	}
}

func TestNoMCPTokenKeepsTheEndpointOpen(t *testing.T) {
	c, _ := startMCPHTTP(t)
	if code, _, _ := c.post(modernHeaders("tools/list", ""), `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{`+modernMeta+`}}`); code != 200 {
		t.Fatalf("open endpoint: %d", code)
	}
}

func httpGet(url string) (int, error) {
	res, err := http.Get(url)
	if err != nil {
		return 0, err
	}
	res.Body.Close()
	return res.StatusCode, nil
}
