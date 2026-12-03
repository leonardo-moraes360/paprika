package core

import (
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestDesignLintInheritedRulesComeFirstWithTheirSource(t *testing.T) {
	doc, err := ParseDocument(jsonv.NewObject("format", "paprika/1", "id", "d", "tokens", jsonv.NewObject("ink", "#1d1a1f"), "rootIds", []any{"card"},
		"nodes", jsonv.NewObject("card", jsonv.NewObject("type", "frame", "id", "card", "name", "Card", "width", 10.0, "height", 10.0, "fill", "#123456"))))
	if err != nil {
		t.Fatal(err)
	}
	doc.Set("designSystem", jsonv.NewObject("rules", []any{jsonv.NewObject("id", "own", "text", "Local.", "check", jsonv.NewObject("kind", "token-only", "props", []any{"fill"}))}))
	lib := InheritedDesignSystem{LibraryID: "brand", Version: 3, DesignSystem: jsonv.NewObject("rules", []any{jsonv.NewObject("id", "r2", "text", "Colors from tokens.", "check", jsonv.NewObject("kind", "token-only", "props", []any{"fill"}))})}
	got := DesignLint(doc, []string{"card"}, []InheritedDesignSystem{lib})
	if len(got) != 2 || got[0].RuleID != "r2" || got[1].RuleID != "own" || got[0].Suggest != "$ink" {
		t.Fatalf("findings: %+v", got)
	}
	if s := jsonv.Stringify(jsonv.FromGo(got[0].Source), ""); s != `{"libraryId":"brand","version":3}` {
		t.Fatalf("source: %s", s)
	}
	if got := LintDocumentOpts(doc, LintOpts{MinSeverity: "error", Inherited: []InheritedDesignSystem{lib}}); len(got) != 0 {
		t.Fatalf("minSeverity error kept: %+v", got)
	}
}
