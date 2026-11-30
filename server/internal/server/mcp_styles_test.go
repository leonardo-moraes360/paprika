package server

import (
	"strings"
	"testing"
)

func TestDesignGuideStylesTopic(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	guide, _ := callText(t, m, "get_design_guide", obj())
	if !strings.HasPrefix(guide, "# Paprika: guide for agents") || !strings.Contains(guide, `get_design_guide {topic: "styles"}`) {
		t.Fatalf("default topic is not the guide, or it does not point to the style recipes")
	}
	styles, isErr := callText(t, m, "get_design_guide", obj("topic", "styles"))
	if isErr || !strings.HasPrefix(styles, "# Paprika: visual style recipes") {
		t.Fatalf("styles topic: %v %.60q", isErr, styles)
	}
	ptBR, _ := callText(t, m, "get_design_guide", obj("topic", "styles", "language", "pt-BR"))
	if !strings.HasPrefix(ptBR, "# Paprika: receitas de estilos visuais") {
		t.Fatalf("styles in pt-BR: %.60q", ptBR)
	}
	for _, h := range []string{"Flat", "Minimalism", "Dark mode", "Neubrutalism", "Glassmorphism", "Neumorphism", "Claymorphism", "Material", "Aurora", "Bento grid"} {
		if !strings.Contains(styles, "\n## "+h) {
			t.Errorf("styles: no recipe for %s", h)
		}
	}
	for _, h := range []string{"Flat", "Minimalismo", "Modo escuro", "Neubrutalismo", "Glassmorphism", "Neumorfismo", "Claymorphism", "Material", "Aurora", "Bento grid"} {
		if !strings.Contains(ptBR, "\n## "+h) {
			t.Errorf("styles pt-BR: no recipe for %s", h)
		}
	}
	if strings.Count(styles, "\n## ") != strings.Count(ptBR, "\n## ") {
		t.Errorf("EN and pt-BR recipes differ in count")
	}
	if _, isErr := callText(t, m, "get_design_guide", obj("topic", "colors")); !isErr {
		t.Errorf("an unknown topic was accepted")
	}
}
