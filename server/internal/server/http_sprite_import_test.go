package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/aseprite/asetest"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestHTTPSpriteImport(t *testing.T) {
	s, _ := openTemp(t)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	file := string(asetest.Encode(importAse(), asetest.Options{}))

	code, body, _ := httpDo(t, srv, "POST", "/api/sprite/import?name=Knight.aseprite", nil, file)
	if code != 200 {
		t.Fatalf("import: %d %s", code, body)
	}
	parsed, err := jsonv.Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	res := parsed.(*jsonv.Object)
	node := res.Obj("node")
	if node.Str("type") != "sprite" || node.Str("name") != "Knight" || node.Num("gridWidth") != 4 || node.Num("width") != 128 || len(node.Arr("frames")) != 2 {
		t.Fatalf("node %v", node)
	}
	if w := strings.Join(res.Strings("warnings"), "\n"); !strings.Contains(w, "groups flattened (gear)") {
		t.Fatalf("warnings %q", w)
	}
	if _, err := s.Apply([]any{jsonv.NewObject("op", "create", "parentId", nil, "node", node)}, "user", "import"); err != nil {
		t.Fatalf("the node does not apply: %v", err)
	}

	code, body, _ = httpDo(t, srv, "POST", "/api/sprite/import", nil, file)
	if code != 200 || !strings.Contains(body, `"name":"Sprite"`) {
		t.Fatalf("default name: %d %s", code, body[:min(len(body), 200)])
	}

	for _, c := range []struct {
		method, body string
		code         int
		want         string
	}{
		{"GET", "", 405, "method not allowed"},
		{"POST", "\x89PNG\r\n\x1a\n", 422, "not an Aseprite sprite"},
		{"POST", strings.Repeat("x", MaxImportImageBytes+1), 413, "over"},
	} {
		code, body, _ := httpDo(t, srv, c.method, "/api/sprite/import", nil, c.body)
		if code != c.code || !strings.Contains(body, c.want) {
			t.Errorf("%s %q…: %d %s", c.method, c.body[:min(len(c.body), 8)], code, body)
		}
	}
}

func TestSpriteImportName(t *testing.T) {
	for raw, want := range map[string]string{"Knight.aseprite": "Knight", "hero.ASE": "hero", " walk ": "walk", ".ase": ".ase", "a.ase.png": "a.ase.png"} {
		if got := spriteImportName(raw); got != want {
			t.Errorf("%q: %q, want %q", raw, got, want)
		}
	}
}
