package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/contract"
)

func TestGuideShipsTheDrawingLoop(t *testing.T) {
	var c struct {
		Instructions string `json:"instructions"`
	}
	if err := json.Unmarshal(contract.MCP, &c); err != nil {
		t.Fatal(err)
	}
	guides := map[string]struct {
		text  string
		words []string
	}{
		"en":    {c.Instructions, []string{"Drawing loop:", "one visual group per call", "render_screenshot that frame", "spacing", "typography", "contrast", "alignment", "frame fit", "repetition"}},
		"pt-BR": {contract.GuidePtBR, []string{"Ciclo de desenho:", "um grupo visual por chamada", "render_screenshot nesse frame", "espaçamento", "tipografia", "contraste", "alinhamento", "encaixe no frame", "repetição"}},
	}
	for lang, g := range guides {
		for _, w := range g.words {
			if !strings.Contains(g.text, w) {
				t.Errorf("%s guide does not say %q", lang, w)
			}
		}
	}
}
