package main

import (
	"bufio"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoginLine(t *testing.T) {
	dir := t.TempDir()
	keys := filepath.Join(dir, "p.db.keys")
	if got := loginLine(keys); !strings.Contains(got, "primeira configuração") {
		t.Fatalf("without keystore: %q", got)
	}
	if err := os.WriteFile(keys, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := loginLine(keys); !strings.Contains(got, "travado") {
		t.Fatalf("with keystore: %q", got)
	}
}

func TestServeWithLoginStartsInSetup(t *testing.T) {
	if os.Getenv("PAPRIKA_HELPER_LOGIN") == "1" {
		os.Exit(execute([]string{"serve", "--exit-on-stdin-close", "--port", "0", "--db", os.Getenv("PAPRIKA_HELPER_DB")}, os.Stdout, os.Stderr))
	}
	db := filepath.Join(t.TempDir(), "p.db")
	cmd := exec.Command(os.Args[0], "-test.run=^TestServeWithLoginStartsInSetup$")
	cmd.Env = append(os.Environ(), "PAPRIKA_HELPER_LOGIN=1", "PAPRIKA_LOGIN=1", "PAPRIKA_HELPER_DB="+db, "PAPRIKA_TOKEN=", "PAPRIKA_MCP_TOKEN=")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = stdin.Close(); _ = cmd.Wait() }()
	base, sawLogin := "", false
	lines := bufio.NewScanner(stderr)
	for lines.Scan() {
		line := lines.Text()
		if strings.Contains(line, "login: ligado") && strings.Contains(line, db+".keys") {
			sawLogin = true
		}
		if _, rest, ok := strings.Cut(line, "canvas: "); ok {
			base = strings.Fields(rest)[0]
			break
		}
	}
	go func() { _, _ = io.Copy(io.Discard, stderr) }()
	if base == "" || !sawLogin {
		t.Fatalf("server did not start with login (base %q, login line %v)", base, sawLogin)
	}
	res, err := http.Get(base + "/api/document")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusLocked {
		t.Fatalf("/api/document before setup: %d", res.StatusCode)
	}
	res, err = http.Get(base + "/api/auth/state")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if !strings.Contains(string(body), `"state":"setup"`) {
		t.Fatalf("state: %s", body)
	}
}
