package main

import (
	"strings"
	"testing"
)

func TestAccessLine(t *testing.T) {
	cases := []struct {
		token, host string
		team        bool
		want        string
	}{
		{"x", "0.0.0.0", true, "credencial exigida"},
		{"", "127.0.0.1", false, "sem credencial (só localhost)"},
		{"", "0.0.0.0", false, "AVISO:"},
		{"", "127.0.0.1", true, "AVISO:"},
	}
	for _, c := range cases {
		if got := accessLine(c.token, c.host, c.team); !strings.Contains(got, c.want) {
			t.Errorf("%+v: %q", c, got)
		}
	}
}
