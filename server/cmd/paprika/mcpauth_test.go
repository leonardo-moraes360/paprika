package main

import (
	"strings"
	"testing"
)

func TestMCPAuthLine(t *testing.T) {
	cases := []struct {
		token, host string
		team        bool
		want        string
	}{
		{"x", "0.0.0.0", true, "exige Authorization"},
		{"", "127.0.0.1", false, "sem token (só localhost)"},
		{"", "0.0.0.0", false, "aviso:"},
		{"", "127.0.0.1", true, "aviso:"},
	}
	for _, c := range cases {
		if got := mcpAuthLine(c.token, c.host, c.team); !strings.Contains(got, c.want) {
			t.Errorf("%+v: %q", c, got)
		}
	}
}
