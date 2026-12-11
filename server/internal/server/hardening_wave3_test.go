package server

import (
	"strings"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/jsonv"
)

func TestWave3ViewerAndCommenterCannotReadLocalFilesViaAnalyzeOrCompare(t *testing.T) {
	for _, scope := range []string{ScopeViewer, ScopeCommenter} {
		for _, tool := range []string{"analyze_image", "compare_reference"} {
			if msg := scopeRefusalWithArgs(scope, tool, jsonv.NewObject("src", "/data/paprika.db")); msg == "" {
				t.Errorf("scope=%s tool=%s allowed local file path", scope, tool)
			} else if !strings.Contains(msg, "local files") {
				t.Errorf("scope=%s tool=%s unexpected refusal: %s", scope, tool, msg)
			}
			if msg := scopeRefusalWithArgs(scope, tool, jsonv.NewObject("src", "data:image/png;base64,iVBORw0KGgo=")); msg != "" {
				t.Errorf("scope=%s tool=%s refused data URI: %s", scope, tool, msg)
			}
			if msg := scopeRefusalWithArgs(scope, tool, jsonv.NewObject("nodeId", "n1")); msg != "" {
				t.Errorf("scope=%s tool=%s refused nodeId: %s", scope, tool, msg)
			}
		}
	}
	if msg := scopeRefusalWithArgs(ScopeEditor, "analyze_image", jsonv.NewObject("src", "/import/ref.png")); msg != "" {
		t.Errorf("editor should be allowed to pass local src: %s", msg)
	}
}
