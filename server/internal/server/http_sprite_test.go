package server

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

func TestHTTPSpriteExport(t *testing.T) {
	s, _ := openTemp(t)
	other, err := s.CreateWorkspace("outro", "user")
	if err != nil {
		t.Fatal(err)
	}
	cel := core.EncodeCel([]byte{1}, 1)
	ops := parseOps(t, `[{"op":"create","parentId":null,"node":{"type":"sprite","id":"hero","name":"Hero","gridWidth":1,"gridHeight":1,
		"palette":[{"color":"#00000000"},{"color":"#ff0000"}],"frames":[{"duration":100},{"duration":100}],
		"tags":[{"name":"walk","from":0,"to":1}],
		"children":[{"type":"sprite_layer","id":"l","cels":{"0":{"x":0,"y":0,"w":1,"h":1,"data":"`+cel+`"}}}]}}]`)
	if _, _, err := s.ApplyIn(other.ID, ops, "user", "sprite", ""); err != nil {
		t.Fatal(err)
	}
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	base := "/api/sprite?workspaceId=" + other.ID + "&id=hero&name=Hero%2F..%2Fx"

	code, body, headers := httpDo(t, srv, "GET", base+"&scale=4&padding=2", nil, "")
	if code != 200 || !bytes.HasPrefix([]byte(body), []byte("\x89PNG")) {
		t.Fatalf("sheet: %d %q", code, body[:min(len(body), 40)])
	}
	if got := headers.Get("x-paprika-sprite"); got != "10x4;frames=2" {
		t.Fatalf("size header %q", got)
	}
	if got := headers.Get("content-disposition"); !strings.Contains(got, "filename=Hero..x-sheet.png") {
		t.Fatalf("disposition %q", got)
	}

	code, body, _ = httpDo(t, srv, "GET", base+"&part=json&json=aseprite&tag=walk", nil, "")
	var ase struct{ Meta struct{ Image string } }
	if code != 200 || json.Unmarshal([]byte(body), &ase) != nil || ase.Meta.Image != "Hero..x-sheet.png" {
		t.Fatalf("json: %d %s", code, body)
	}

	code, body, _ = httpDo(t, srv, "GET", base+"&part=meta&json=godot&tag=walk", nil, "")
	if code != 200 || !strings.Contains(body, `[gd_resource type="SpriteFrames"`) || !strings.Contains(body, `"name": &"walk"`) {
		t.Fatalf("godot: %d %s", code, body)
	}

	code, body, _ = httpDo(t, srv, "GET", base+"&format=filmstrip&scale=4&onion=true", nil, "")
	if code != 200 || !bytes.HasPrefix([]byte(body), []byte("\x89PNG")) {
		t.Fatalf("filmstrip: %d %q", code, body[:min(len(body), 40)])
	}

	for format, magic := range map[string]string{"gif": "GIF89a", "webp": "RIFF", "frames": "PK"} {
		code, body, _ = httpDo(t, srv, "GET", base+"&format="+format+"&once=true", nil, "")
		if code != 200 || !strings.HasPrefix(body, magic) {
			t.Fatalf("%s: %d %q", format, code, body[:min(len(body), 16)])
		}
	}

	for _, c := range []struct {
		query string
		code  int
		want  string
	}{
		{"&layout=grid", 400, "layout must be"},
		{"&json=xml", 400, "json must be"},
		{"&format=gif&part=json", 400, "part must be"},
		{"&scale=x", 400, "scale must be"},
		{"&scale=0", 400, "scale must be"},
		{"&tag=run", 400, "tags: walk"},
		{"&format=bmp", 400, "unsupported sprite format"},
	} {
		code, body, _ := httpDo(t, srv, "GET", base+c.query, nil, "")
		if code != c.code || !strings.Contains(body, c.want) {
			t.Fatalf("%s: %d %s", c.query, code, body)
		}
	}
	if code, body, _ := httpDo(t, srv, "GET", "/api/sprite?workspaceId=missing&id=hero", nil, ""); code != 404 {
		t.Fatalf("missing workspace: %d %s", code, body)
	}
	if code, _, _ := httpDo(t, srv, "POST", base, nil, ""); code != 405 {
		t.Fatalf("post: %d", code)
	}
	if spriteBaseName("  ") != "sprite" || spriteBaseName(strings.Repeat("é", 200)) != strings.Repeat("é", 120) {
		t.Fatal("base name")
	}
}
