package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/contract"
)

func TestEveryToolParamHasDescription(t *testing.T) {
	var c struct {
		Tools []struct {
			Name        string `json:"name"`
			Description string `json:"description"`
			InputSchema struct {
				Properties map[string]struct {
					Description string `json:"description"`
				} `json:"properties"`
			} `json:"inputSchema"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(contract.MCP, &c); err != nil {
		t.Fatal(err)
	}
	if len(c.Tools) == 0 {
		t.Fatal("contract has no tools")
	}
	for _, tool := range c.Tools {
		if strings.TrimSpace(tool.Description) == "" {
			t.Errorf("%s: missing description", tool.Name)
		}
		for name, p := range tool.InputSchema.Properties {
			if strings.TrimSpace(p.Description) == "" {
				t.Errorf("%s.%s: missing description", tool.Name, name)
			}
		}
	}
}
