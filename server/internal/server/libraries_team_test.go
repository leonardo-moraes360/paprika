package server

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestPublishLibraryFollowsTeamRoles(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	lib := structured(t, m, "create_library", obj("name", "Marca")).Obj("library").Str("id")
	structured(t, m, "create_nodes", obj("workspaceId", lib, "nodes", []any{obj("type", "frame", "id", "btn", "name", "Botão", "width", 80.0, "height", 32.0, "component", true)}))
	role := "commenter"
	s.SetWriteGuard(func(docID, actor string, comment bool) error {
		if docID != lib || role == "editor" {
			return nil
		}
		return fmt.Errorf("%w: your role in the team is %s", ErrReadOnly, role)
	})
	if _, err := s.PublishLibrary(lib, "", "user", true); err != nil {
		t.Fatalf("a dry run only reads: %v", err)
	}
	if _, err := s.PublishLibrary(lib, "", "user", false); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("a commenter cannot publish: %v", err)
	}
	if txt, isErr := callText(t, m, "publish_library", obj("libraryId", lib)); !isErr || !strings.Contains(txt, "commenter") {
		t.Fatalf("the MCP says why: %v %q", isErr, txt)
	}
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	if code, body, _ := httpDo(t, srv, "POST", "/api/libraries/"+lib+"/publish", map[string]string{"Content-Type": "application/json"}, `{}`); code != 403 {
		t.Fatalf("HTTP answers 403: %d %s", code, body)
	}
	role = "editor"
	if out, err := s.PublishLibrary(lib, "", "user", false); err != nil || out.Version != 1 {
		t.Fatalf("an editor publishes: %+v %v", out, err)
	}
}
