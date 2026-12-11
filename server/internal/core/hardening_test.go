package core_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestHardeningHrefRejectsControlChars(t *testing.T) {
	ops, err := jsonv.Parse([]byte(`[{"op":"create","node":{"type":"frame","id":"f","width":10,"height":10,"href":"\u0001javascript:alert(1)"}}]`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := core.ApplyOps(core.CreateDocument("T", "d"), ops.([]any)); err == nil || !strings.Contains(err.Error(), "href") {
		t.Fatalf("expected C0 javascript href to fail, got: %v", err)
	}
	runOps, err := jsonv.Parse([]byte(`[{"op":"create","node":{"type":"text","id":"t","text":"click","runs":[{"start":0,"end":5,"href":"https://example.com/\u0007x"}]}}]`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := core.ApplyOps(core.CreateDocument("T", "d"), runOps.([]any)); err == nil || !strings.Contains(err.Error(), "href") {
		t.Fatalf("expected C0 run href to fail, got: %v", err)
	}
}

func TestHardeningColorTokenAndStyleBreakout(t *testing.T) {
	for _, bad := range []string{
		`#fff}</style><script>alert(1)</script>`,
		`#fff;background-image:url(https://evil.example/x)`,
		`url(https://evil.example/a.png)`,
		`image-set('https://evil.example/a.png' 1x)`,
	} {
		raw := fmt.Sprintf(`[{"op":"set_tokens","tokens":{"evil":%s}},{"op":"create","node":{"type":"rect","id":"r","width":20,"height":20,"fill":"$evil"}}]`, jsonv.Quote(bad))
		ops, err := jsonv.Parse([]byte(raw))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := core.ApplyOps(core.CreateDocument("T", "d"), ops.([]any)); err == nil || !strings.Contains(err.Error(), "expected a color") {
			t.Fatalf("token %q: expected color error, got %v", bad, err)
		}
	}

	ops, err := jsonv.Parse([]byte(`[{"op":"set_tokens","tokens":{"accent":"#ff0000"}},{"op":"create","node":{"type":"frame","id":"card","width":100,"height":100,"fill":"$accent"}}]`))
	if err != nil {
		t.Fatal(err)
	}
	res, err := core.ApplyOps(core.CreateDocument("T", "d"), ops.([]any))
	if err != nil {
		t.Fatal(err)
	}
	core.Tokens(res.Doc).Set("accent", "#fff}</style><script>alert(1)</script>")

	h1, _, err := core.RenderHTML(res.Doc, core.RenderOptions{RootID: "card"})
	if err != nil {
		t.Fatal(err)
	}
	h2, _, err := core.RenderFrameworkHTML(res.Doc, core.RenderOptions{RootID: "card"})
	if err != nil {
		t.Fatal(err)
	}
	sv, err := core.ExportSvelte(res.Doc, "card", false)
	if err != nil {
		t.Fatal(err)
	}
	tw, _, err := core.RenderTailwindHTML(res.Doc, core.RenderOptions{RootID: "card", CSSVariables: true})
	if err != nil {
		t.Fatal(err)
	}
	for name, out := range map[string]string{"html": h1, "framework": h2, "svelte": sv.Source, "tailwind": tw} {
		if strings.Contains(strings.ToLower(out), "<script>alert(1)</script>") {
			t.Fatalf("%s leaked raw <script>: %s", name, out)
		}
	}
}

func TestHardeningSVGUseExpansionBomb(t *testing.T) {
	var defs strings.Builder
	defs.WriteString(`<g id="g0"><rect width="1" height="1" fill="#000"/></g>`)
	for i := 1; i <= 20; i++ {
		fmt.Fprintf(&defs, `<g id="g%d"><use href="#g%d"/><use href="#g%d"/></g>`, i, i-1, i-1)
	}
	bomb := `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs>` + defs.String() + `</defs><use href="#g20"/></svg>`
	if _, err := core.ImportSVG(bomb, core.ImportOptions{}); err == nil || !strings.Contains(err.Error(), "limit exceeded") {
		t.Fatalf("expected SVG expansion limit error, got: %v", err)
	}
}

func TestHardeningParseDocumentEnforcesMaxNesting(t *testing.T) {
	nodes := jsonv.NewObject()
	for i := 1; i <= core.MaxNesting+1; i++ {
		id := fmt.Sprintf("n%d", i)
		var parent any
		if i > 1 {
			parent = fmt.Sprintf("n%d", i-1)
		}
		children := []any{}
		if i <= core.MaxNesting {
			children = []any{fmt.Sprintf("n%d", i+1)}
		}
		nodes.Set(id, jsonv.NewObject(
			"id", id, "type", "frame", "name", "", "parentId", parent,
			"x", 0.0, "y", 0.0, "width", 10.0, "height", 10.0,
			"rotation", 0.0, "opacity", 1.0, "visible", true, "locked", false,
			"radius", 0.0, "children", children,
		))
	}
	raw := jsonv.NewObject("format", core.Format, "id", "deep", "name", "Deep", "tokens", jsonv.NewObject(), "rootIds", []any{"n1"}, "nodes", nodes)
	if _, err := core.ParseDocument(raw); err == nil || !strings.Contains(err.Error(), "nested 65 levels deep") {
		t.Fatalf("expected nesting limit error in ParseDocument, got: %v", err)
	}
}
