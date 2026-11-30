package core

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestShadowTokenVariables(t *testing.T) {
	ops, err := jsonv.Parse([]byte(`[
		{"op": "set_tokens", "tokens": {"ink": "#10182880"}, "type": "color"},
		{"op": "set_tokens", "tokens": {"elev.2": "0 4px 12px $ink, 0 1px 2px #0000001a"}, "type": "shadow"},
		{"op": "set_tokens", "mode": "dark", "tokens": {"elev.2": "0 6px 16px #000000cc"}},
		{"op": "create", "node": {"type": "rect", "id": "card", "width": 100, "height": 60, "shadow": "$elev.2"}}
	]`))
	if err != nil {
		t.Fatal(err)
	}
	res, err := ApplyOps(CreateDocument("t", "d"), ops.([]any))
	if err != nil {
		t.Fatal(err)
	}
	css := TokenStylesheet(res.Doc)
	for _, want := range []string{`--elev\.2:0px 4px 12px 0px var(--ink), 0px 1px 2px 0px #0000001a`, `[data-paprika-mode="dark"]{--elev\.2:0px 6px 16px 0px #000000cc}`} {
		if !strings.Contains(css, want) {
			t.Fatalf("stylesheet %q lacks %q", css, want)
		}
	}
	card := GetNode(res.Doc, "card")
	if got := NodeStyleVars(res.Doc, card, false, true).Str("boxShadow"); got != `var(--elev\.2)` {
		t.Fatalf("vars boxShadow = %q", got)
	}
	if got := NodeStyle(res.Doc, card, false).Str("boxShadow"); got != "0px 4px 12px 0px #10182880, 0px 1px 2px 0px #0000001a" {
		t.Fatalf("boxShadow = %q", got)
	}
}
