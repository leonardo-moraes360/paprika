package server

import (
	"encoding/json"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/contract"
)

type contractAnnotations struct {
	ReadOnlyHint    *bool `json:"readOnlyHint"`
	DestructiveHint *bool `json:"destructiveHint"`
	IdempotentHint  *bool `json:"idempotentHint"`
}

func TestEveryToolCarriesAnnotations(t *testing.T) {
	var c struct {
		Tools []struct {
			Name        string               `json:"name"`
			Annotations *contractAnnotations `json:"annotations"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(contract.MCP, &c); err != nil {
		t.Fatal(err)
	}
	if len(c.Tools) == 0 {
		t.Fatal("contract has no tools")
	}
	for _, tool := range c.Tools {
		a := tool.Annotations
		if a == nil || a.ReadOnlyHint == nil {
			t.Errorf("%s: missing annotations.readOnlyHint", tool.Name)
			continue
		}
		if *a.ReadOnlyHint {
			if a.DestructiveHint != nil || a.IdempotentHint != nil {
				t.Errorf("%s: a read-only tool carries destructiveHint or idempotentHint", tool.Name)
			}
			continue
		}
		if a.DestructiveHint == nil || a.IdempotentHint == nil {
			t.Errorf("%s: a writing tool must set destructiveHint and idempotentHint", tool.Name)
		}
	}
}

func TestAnnotationsOfKnownTools(t *testing.T) {
	var c struct {
		Tools []struct {
			Name        string              `json:"name"`
			Annotations contractAnnotations `json:"annotations"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(contract.MCP, &c); err != nil {
		t.Fatal(err)
	}
	byName := map[string]contractAnnotations{}
	for _, tool := range c.Tools {
		byName[tool.Name] = tool.Annotations
	}
	cases := []struct {
		name                              string
		readOnly, destructive, idempotent bool
	}{
		{"get_nodes", true, false, false},
		{"analyze_image", true, false, false},
		{"create_nodes", false, false, false},
		{"import_document", false, false, false},
		{"update_nodes", false, true, false},
		{"delete_nodes", false, true, true},
		{"delete_workspace", false, true, true},
		{"set_tokens", false, true, true},
		{"undo", false, true, false},
		{"open_workspace", false, false, true},
	}
	for _, tc := range cases {
		a, ok := byName[tc.name]
		if !ok {
			t.Fatalf("%s not in the contract", tc.name)
		}
		if *a.ReadOnlyHint != tc.readOnly {
			t.Errorf("%s: readOnlyHint = %v, want %v", tc.name, *a.ReadOnlyHint, tc.readOnly)
		}
		if tc.readOnly {
			continue
		}
		if *a.DestructiveHint != tc.destructive || *a.IdempotentHint != tc.idempotent {
			t.Errorf("%s: destructive %v idempotent %v, want %v %v", tc.name, *a.DestructiveHint, *a.IdempotentHint, tc.destructive, tc.idempotent)
		}
	}
}
