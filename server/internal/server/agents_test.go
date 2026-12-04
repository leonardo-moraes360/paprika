package server

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

type agentCall struct{ b *browser }

func (e *loginEnv) agent(t *testing.T, token string) agentCall {
	b := e.browser(t)
	b.header["Authorization"] = "Bearer " + token
	b.header["User-Agent"] = "spoofed-client/1.0"
	b.header["Accept"] = "application/json, text/event-stream"
	b.header["Content-Type"] = "application/json"
	return agentCall{b}
}

func (a agentCall) tool(name string, args map[string]any) reply {
	return a.b.do("POST", "/mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
}

func toolError(r reply) string {
	res, _ := r.body["result"].(map[string]any)
	if res == nil || res["isError"] != true {
		return ""
	}
	content, _ := res["content"].([]any)
	if len(content) == 0 {
		return "error"
	}
	first, _ := content[0].(map[string]any)
	text, _ := first["text"].(string)
	return text
}

func createAgent(t *testing.T, owner *browser, name, scope string, days int) (string, map[string]any) {
	t.Helper()
	r := owner.do("POST", "/api/auth/agents", map[string]any{"name": name, "scope": scope, "expiresInDays": days})
	if r.status != http.StatusCreated {
		t.Fatalf("create %s: %d %s", name, r.status, r.raw)
	}
	token, _ := r.body["token"].(string)
	agent, _ := r.body["agent"].(map[string]any)
	if !strings.HasPrefix(token, AgentTokenPrefix) || agent["scope"] != scope || agent["name"] != name {
		t.Fatalf("create %s: %s", name, r.raw)
	}
	if strings.Contains(agent["hint"].(string), token[len(AgentTokenPrefix)+4:len(token)-4]) {
		t.Fatal("the hint must not carry the secret")
	}
	return token, agent
}

func TestAgentTokensNeedTheOwnerSession(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	anon := e.browser(t)
	if r := anon.do("GET", "/api/auth/agents", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("list without session: %d %s", r.status, r.raw)
	}
	if r := anon.do("POST", "/api/auth/agents", map[string]any{"name": "x"}); r.status != http.StatusUnauthorized {
		t.Fatalf("create without session: %d %s", r.status, r.raw)
	}
	token, _ := createAgent(t, owner, "Claude no notebook", ScopeEditor, 0)
	agent := e.agent(t, token)
	if r := agent.b.do("GET", "/api/auth/agents", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("an agent token must not manage tokens: %d %s", r.status, r.raw)
	}
	if r := agent.b.do("GET", "/api/workspaces", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("an agent token only opens /mcp: %d %s", r.status, r.raw)
	}
	r := owner.do("GET", "/api/auth/agents", nil)
	list, _ := r.body["agents"].([]any)
	if r.status != 200 || len(list) != 1 || strings.Contains(r.raw, token) {
		t.Fatalf("list: %d %s", r.status, r.raw)
	}
}

func TestAgentTokenOpensMCPAndNamesTheActor(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	if r := e.agent(t, AgentTokenPrefix+"nope").tool("get_document_outline", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("unknown token: %d %s", r.status, r.raw)
	}
	token, _ := createAgent(t, owner, "Claude no notebook", ScopeEditor, 0)
	agent := e.agent(t, token)
	r := agent.tool("create_nodes", map[string]any{"nodes": []any{map[string]any{"type": "rect", "id": "r1", "width": 10, "height": 10}}})
	if r.status != 200 || toolError(r) != "" {
		t.Fatalf("editor create_nodes: %d %s", r.status, r.raw)
	}
	entries := e.store.history.Entries()
	if last := entries[len(entries)-1]; last.Actor != "agent:Claude no notebook" {
		t.Fatalf("actor = %q, want the token's name over the User-Agent", last.Actor)
	}
	list := owner.do("GET", "/api/auth/agents", nil).body["agents"].([]any)
	if list[0].(map[string]any)["lastUsedAt"] == nil {
		t.Fatal("lastUsedAt not recorded")
	}
	e.restart(t, "")
	if r := e.agent(t, token).tool("get_document_outline", nil); r.status != http.StatusLocked {
		t.Fatalf("a locked server refuses tokens too: %d %s", r.status, r.raw)
	}
}

func TestAgentScopesLimitTools(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	viewerToken, _ := createAgent(t, owner, "leitor", ScopeViewer, 30)
	commenterToken, _ := createAgent(t, owner, "revisor", ScopeCommenter, 30)
	viewer, commenter := e.agent(t, viewerToken), e.agent(t, commenterToken)
	create := map[string]any{"nodes": []any{map[string]any{"type": "rect", "width": 10, "height": 10}}}

	if r := viewer.tool("get_document_outline", nil); toolError(r) != "" {
		t.Fatalf("viewer read: %s", r.raw)
	}
	if msg := toolError(viewer.tool("create_nodes", create)); !strings.Contains(msg, "viewer") {
		t.Fatalf("viewer write: %q", msg)
	}
	if msg := toolError(viewer.tool("reply_pin", map[string]any{"id": "p1", "text": "oi"})); !strings.Contains(msg, "viewer") {
		t.Fatalf("viewer reply: %q", msg)
	}
	if msg := toolError(commenter.tool("create_nodes", create)); !strings.Contains(msg, "commenter") {
		t.Fatalf("commenter write: %q", msg)
	}
	if msg := toolError(commenter.tool("reply_pin", map[string]any{"id": "p1", "text": "oi"})); strings.Contains(msg, "commenter") {
		t.Fatalf("commenter must reach reply_pin: %q", msg)
	}
}

func TestAgentTokensExpireAndRevoke(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	short, _ := createAgent(t, owner, "curto", ScopeEditor, 1)
	if r := e.agent(t, short).tool("get_document_outline", nil); r.status != 200 {
		t.Fatalf("fresh token: %d %s", r.status, r.raw)
	}
	e.clock.add(25 * time.Hour)
	if r := e.agent(t, short).tool("get_document_outline", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("expired token: %d %s", r.status, r.raw)
	}
	owner.do("POST", "/api/auth/unlock", map[string]string{"password": ownerPassword})
	long, agent := createAgent(t, owner, "longo", ScopeEditor, 0)
	if r := owner.do("POST", "/api/auth/agents", map[string]any{"name": "LONGO"}); r.status != http.StatusConflict {
		t.Fatalf("same active name: %d %s", r.status, r.raw)
	}
	r := owner.do("POST", "/api/auth/agents/"+agent["id"].(string)+"/revoke", nil)
	if r.status != 200 || r.body["agent"].(map[string]any)["active"] != false {
		t.Fatalf("revoke: %d %s", r.status, r.raw)
	}
	if r := e.agent(t, long).tool("get_document_outline", nil); r.status != http.StatusUnauthorized {
		t.Fatalf("revoked token: %d %s", r.status, r.raw)
	}
	if r := owner.do("POST", "/api/auth/agents/nada/revoke", nil); r.status != http.StatusNotFound {
		t.Fatalf("unknown id: %d %s", r.status, r.raw)
	}
	createAgent(t, owner, "longo", ScopeEditor, 0)
}

func TestAgentTokenInputIsChecked(t *testing.T) {
	e := startLogin(t, "")
	owner, _ := setupOwner(t, e)
	for _, body := range []map[string]any{
		{"name": ""},
		{"name": strings.Repeat("a", maxAgentName+1)},
		{"name": "bad<name>"},
		{"name": "ok", "scope": "admin"},
		{"name": "ok", "expiresInDays": maxAgentDays + 1},
		{"name": "ok", "expiresInDays": -1},
	} {
		if r := owner.do("POST", "/api/auth/agents", body); r.status != http.StatusBadRequest {
			t.Fatalf("%v: %d %s", body, r.status, r.raw)
		}
	}
	r := owner.do("POST", "/api/auth/agents", map[string]any{"name": "padrão"})
	if r.status != http.StatusCreated || r.body["agent"].(map[string]any)["scope"] != ScopeEditor || r.body["agent"].(map[string]any)["expiresAt"] != nil {
		t.Fatalf("defaults: %d %s", r.status, r.raw)
	}
}

func TestScopeRefusalFollowsTheContract(t *testing.T) {
	if len(readOnlyTools) < 20 || !readOnlyTools["get_document_outline"] || readOnlyTools["create_nodes"] {
		t.Fatalf("read-only tools from the contract: %v", readOnlyTools)
	}
	for tool := range commenterTools {
		if readOnlyTools[tool] {
			t.Fatalf("%s is read-only; it does not belong to the commenter list", tool)
		}
		if _, ok := NewMCP(nil, "", nil).tools[tool]; !ok {
			t.Fatalf("%s is not a tool", tool)
		}
	}
	if scopeRefusal("", "delete_nodes") != "" || scopeRefusal(ScopeEditor, "delete_nodes") != "" {
		t.Fatal("editor runs everything")
	}
}

func TestAgentScopeFollowsTheActiveToken(t *testing.T) {
	s, _ := openTemp(t)
	now := time.Unix(1_800_000_000, 0)
	l := &login{store: s, now: func() time.Time { return now }, logf: func(string) {}}
	a, _, err := l.createAgent("leitor", ScopeViewer, 1)
	if err != nil {
		t.Fatal(err)
	}
	v := loginVault{l}
	if got := v.AgentScope("agent:leitor"); got != ScopeViewer {
		t.Fatalf("scope = %q", got)
	}
	for _, actor := range []string{"agent:outro", "leitor", "user", "agent:"} {
		if got := v.AgentScope(actor); got != "" {
			t.Fatalf("%s: scope = %q", actor, got)
		}
	}
	now = now.Add(25 * time.Hour)
	if got := v.AgentScope("agent:leitor"); got != "" {
		t.Fatalf("expired token still scopes: %q", got)
	}
	now = now.Add(-25 * time.Hour)
	if _, err := l.revokeAgent(a.ID); err != nil {
		t.Fatal(err)
	}
	if got := v.AgentScope("agent:leitor"); got != "" {
		t.Fatalf("revoked token still scopes: %q", got)
	}
}
