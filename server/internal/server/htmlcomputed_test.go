package server

import (
	"strings"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/core"
	"github.com/paprikaoss/paprika/server/internal/jsonv"
)

func TestImportHTMLComputed(t *testing.T) {
	s, _ := openTemp(t)
	// Works with shot == nil (no browser / no Chromium required).
	m := NewMCP(s, "agent:test", nil)
	out, isErr := callText(t, m, "import_html", obj(
		"html", `<style>.card{display:flex;gap:8px;background:#abcdef;width:120px;padding:4px;color:#112233}.label{font-size:20px;color:#c43d27}</style><div class="card"><p class="label">Olá</p></div>`,
		"computed", true,
	))
	if isErr || !strings.Contains(out, "resolved from <style> rules") {
		t.Fatalf("computed: isErr=%v %q", isErr, out)
	}
	foundText := false
	foundFrame := false
	for _, id := range core.Nodes(s.Doc()).Keys() {
		n := core.GetNode(s.Doc(), id)
		if n.Str("type") == "text" && n.Str("text") == "Olá" && n.Str("color") == "#c43d27" && n.Num("fontSize") == 20 {
			foundText = true
		}
		if n.Str("type") == "frame" && n.Num("width") == 120 {
			if layout := n.Obj("layout"); layout != nil && layout.Str("mode") == "row" && layout.Num("gap") == 8 {
				foundFrame = true
			}
		}
	}
	if !foundText || !foundFrame {
		t.Fatalf("styled nodes missing (text=%v frame=%v):\n%s", foundText, foundFrame, jsonv.Stringify(s.Doc(), "  "))
	}
}

func TestComputedHTMLParserCascade(t *testing.T) {
	html := `<style>
		:root { --brand: #c43d27; font-size: 16px; }
		.card { display: flex; flex-direction: column; gap: 0.5rem; background: #abcdef; width: 120px; padding: 4px; color: #112233; }
		.card > span { color: var(--brand); font-size: 1.25rem; }
		.card > span:hover { color: #00ff00; }
	</style><div class="card"><span>Oi</span></div>`
	r, err := core.ImportHTML(html, core.ImportOptions{Computed: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Nodes) != 1 || r.Nodes[0].Str("type") != "frame" {
		t.Fatalf("frame: %s warnings %v", jsonv.Stringify(jsonv.NewObject("nodes", nodesAnyImport(r)), ""), r.Warnings)
	}
	frame := r.Nodes[0]
	if frame.Num("width") != 120 {
		t.Fatalf("width: %s", jsonv.Stringify(frame, ""))
	}
	layout := frame.Obj("layout")
	if layout == nil || layout.Str("mode") != "column" || layout.Num("gap") != 8 {
		t.Fatalf("layout: %s", jsonv.Stringify(frame, ""))
	}
	var text *jsonv.Object
	for _, ch := range frame.Arr("children") {
		n := ch.(*jsonv.Object)
		if n.Str("type") == "text" && n.Str("text") == "Oi" {
			text = n
		}
	}
	if text == nil || text.Str("color") != "#c43d27" || text.Num("fontSize") != 20 {
		t.Fatalf("text style: %s", jsonv.Stringify(frame, ""))
	}
}

func nodesAnyImport(r core.ImportResult) []any {
	out := make([]any, len(r.Nodes))
	for i, n := range r.Nodes {
		out[i] = n
	}
	return out
}
