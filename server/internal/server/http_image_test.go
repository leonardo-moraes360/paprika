package server

import (
	"bytes"
	"strings"
	"testing"
)

func TestHTTPImageExportsEveryServerFormatOfAnyWorkspaceWithoutOpeningIt(t *testing.T) {
	s, _ := openTemp(t)
	active := s.DocID()
	other, err := s.CreateWorkspace("outro", "user")
	if err != nil {
		t.Fatal(err)
	}
	ops := parseOps(t, `[{"op":"create","parentId":null,"node":{"type":"frame","id":"f1","width":40,"height":20,"fill":"#EE4A35"}}]`)
	if _, _, err := s.ApplyIn(other.ID, ops, "user", "frame", ""); err != nil {
		t.Fatal(err)
	}
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()

	cases := []struct {
		format string
		mime   string
		magic  func([]byte) bool
	}{
		{"png", "image/png", func(b []byte) bool { return bytes.HasPrefix(b, []byte("\x89PNG")) }},
		{"jpeg", "image/jpeg", func(b []byte) bool { return bytes.HasPrefix(b, []byte{0xFF, 0xD8, 0xFF}) }},
		{"webp", "image/webp", func(b []byte) bool { return len(b) > 12 && string(b[0:4]) == "RIFF" && string(b[8:12]) == "WEBP" }},
		{"avif", "image/avif", func(b []byte) bool { return len(b) > 12 && string(b[4:12]) == "ftypavif" }},
		{"pdf", "application/pdf", func(b []byte) bool { return bytes.HasPrefix(b, []byte("%PDF-")) }},
	}
	for _, c := range cases {
		code, body, headers := httpDo(t, srv, "GET", "/api/image?workspaceId="+other.ID+"&root=f1&scale=2&format="+c.format, nil, "")
		if code != 200 {
			t.Fatalf("%s: status %d body=%s", c.format, code, body)
		}
		if got := headers.Get("content-type"); !strings.HasPrefix(got, c.mime) {
			t.Fatalf("%s: content-type %q want %q", c.format, got, c.mime)
		}
		if !c.magic([]byte(body)) {
			t.Fatalf("%s: body is not a %s file (%q)", c.format, c.format, body[:min(len(body), 16)])
		}
	}
	if s.DocID() != active {
		t.Fatalf("exporting changed the open workspace: %s, want %s", s.DocID(), active)
	}
	code, body, _ := httpDo(t, srv, "GET", "/api/image?workspaceId="+other.ID+"&root=missing", nil, "")
	if code != 500 || !strings.Contains(body, "missing") {
		t.Fatalf("missing root: %d %s", code, body)
	}
}
