package server

import (
	"bytes"
	"context"
	"strings"
	"testing"
)

func TestInitializeReportsTheBuildVersion(t *testing.T) {
	prev := Version
	Version = "9.8.7-test"
	t.Cleanup(func() { Version = prev })
	s, _ := openTemp(t)
	in := strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}
`)
	var out bytes.Buffer
	if err := ServeStdio(context.Background(), NewMCP(s, "agent:stdio", nil), in, &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), `"serverInfo":{"name":"paprika","version":"9.8.7-test"}`) {
		t.Fatalf("initialize: %s", out.String())
	}
}

func TestDefaultVersionIsDev(t *testing.T) {
	if Version != "dev" {
		t.Skipf("built with -ldflags -X ...Version=%s", Version)
	}
	if got := serverInfo().Str("version"); got != "dev" {
		t.Fatalf("serverInfo version %q", got)
	}
}
