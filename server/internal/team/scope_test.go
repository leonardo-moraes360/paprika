package team

import (
	"errors"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func TestTokenScopeReplacesTheAgentCap(t *testing.T) {
	svc := &Service{access: access{role: "editor", agentCap: "commenter", shared: map[string]bool{"w1": true}}}
	svc.SetAgentScope(func(actor string) string {
		return map[string]string{"agent:leitor": "viewer", "agent:editor": "editor"}[actor]
	})
	if err := svc.guard("w1", "agent:editor", false); err != nil {
		t.Fatalf("an editor token passes the instance cap: %v", err)
	}
	err := svc.guard("w1", "agent:leitor", true)
	if !errors.Is(err, server.ErrReadOnly) || !strings.Contains(err.Error(), "token is viewer") {
		t.Fatalf("viewer token: %v", err)
	}
	if err := svc.guard("w1", "agent:sem-token", false); err == nil || !strings.Contains(err.Error(), "capped at commenter") {
		t.Fatalf("an agent without a token keeps the cap: %v", err)
	}
	if err := svc.guard("w1", "user", false); err != nil {
		t.Fatalf("the person is not an agent: %v", err)
	}
	if err := svc.guard("local", "agent:leitor", false); err != nil {
		t.Fatalf("an unshared workspace is not guarded: %v", err)
	}
	svc.access.role = "commenter"
	if err := svc.guard("w1", "agent:editor", false); err == nil || !strings.Contains(err.Error(), "your role in the team is commenter") {
		t.Fatalf("a token never goes above the member's role: %v", err)
	}
}
