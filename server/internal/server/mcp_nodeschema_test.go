package server

import (
	"encoding/json"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/contract"
)

func TestNodeSchemaListsLayoutChildFields(t *testing.T) {
	var c struct {
		Tools []struct {
			Name        string `json:"name"`
			InputSchema struct {
				Definitions map[string]struct {
					Properties map[string]json.RawMessage `json:"properties"`
				} `json:"definitions"`
			} `json:"inputSchema"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(contract.MCP, &c); err != nil {
		t.Fatal(err)
	}
	checked := 0
	for _, tool := range c.Tools {
		node, ok := tool.InputSchema.Definitions["__schema0"]
		if !ok {
			continue
		}
		checked++
		for _, field := range []string{"layoutPositioning", "layoutGrow", "constraints"} {
			if _, ok := node.Properties[field]; !ok {
				t.Errorf("%s: node schema does not list %s", tool.Name, field)
			}
		}
	}
	for _, want := range []string{"create_nodes", "apply_ops"} {
		found := false
		for _, tool := range c.Tools {
			if tool.Name == want {
				_, found = tool.InputSchema.Definitions["__schema0"]
			}
		}
		if !found {
			t.Errorf("%s: no node schema in the contract", want)
		}
	}
	if checked == 0 {
		t.Fatal("no tool has a node schema")
	}
}
