package server

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestParseNodeLink(t *testing.T) {
	cases := []struct {
		in   string
		ok   bool
		want NodeLink
	}{
		{"http://localhost:4777/w/ws1?page=p1&node=a,b,a", true, NodeLink{WorkspaceID: "ws1", Page: "p1", Nodes: []string{"a", "b"}}},
		{"https://host/w/my%20ws", true, NodeLink{WorkspaceID: "my ws"}},
		{"  https://host/w/ws1?node=%20x%20  ", true, NodeLink{WorkspaceID: "ws1", Nodes: []string{"x"}}},
		{"ftp://host/w/ws1", false, NodeLink{}},
		{"https://host/x/ws1", false, NodeLink{}},
		{"https://host/w/ws1/extra", false, NodeLink{}},
		{"node-id", false, NodeLink{}},
		{"https://host/w/%zz", false, NodeLink{}},
	}
	for _, c := range cases {
		got, ok := ParseNodeLink(c.in)
		if ok != c.ok || got.WorkspaceID != c.want.WorkspaceID || got.Page != c.want.Page || !slices.Equal(got.Nodes, c.want.Nodes) {
			t.Errorf("%q: got %+v %v, want %+v %v", c.in, got, ok, c.want, c.ok)
		}
	}
	many := "https://h/w/ws?node=" + strings.Repeat("n,", 10)
	for i := range 100 {
		many += "id" + strings.Repeat("x", i) + ","
	}
	if l, _ := ParseNodeLink(many); len(l.Nodes) != maxLinkNodes {
		t.Errorf("node cap: %d", len(l.Nodes))
	}
}

func TestLinksInText(t *testing.T) {
	got := LinksInText("Veja (https://h/w/ws?node=a). E http://h/w/ws?page=p, e https://h/w/ws?node=a.")
	want := []string{"https://h/w/ws?node=a", "http://h/w/ws?page=p"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q", got)
	}
}

func TestMCPAcceptsNodeLinks(t *testing.T) {
	s, _ := openTemp(t)
	other, err := s.CreateWorkspaceWithPage("Outro", "Tela", "user")
	if err != nil {
		t.Fatal(err)
	}
	m := NewMCP(s, "agent:a", nil)
	ctx := context.Background()
	pageID := ""
	for id, n := range nodeTypes(t, s, other.ID) {
		if n == "page" {
			pageID = id
		}
	}
	if pageID == "" {
		t.Fatal("no page in the new workspace")
	}
	structuredOf(t, m.CallTool(ctx, "create_nodes", jsonv.NewObject("workspaceId", other.ID, "parentId", pageID, "nodes", []any{
		jsonv.NewObject("type", "frame", "id", "card", "name", "Card", "x", 0.0, "y", 0.0, "width", 200.0, "height", 120.0),
		jsonv.NewObject("type", "rect", "id", "dot", "name", "Dot", "x", 300.0, "y", 0.0, "width", 10.0, "height", 10.0),
	}, "place", "none"), true))
	link := "http://localhost:4777/w/" + other.ID + "?page=" + pageID + "&node=card,dot"

	nodes := structuredOf(t, m.CallTool(ctx, "get_nodes", jsonv.NewObject("ids", []any{link}), true)).Arr("nodes")
	if len(nodes) != 2 || nodes[0].(*jsonv.Object).Str("id") != "card" || nodes[1].(*jsonv.Object).Str("id") != "dot" {
		t.Fatalf("get_nodes by link: %s", jsonv.Stringify(nodes, ""))
	}
	mixed := structuredOf(t, m.CallTool(ctx, "get_nodes", jsonv.NewObject("ids", []any{"card", "http://h/w/" + other.ID + "?node=card"}), true)).Arr("nodes")
	if len(mixed) != 1 {
		t.Fatalf("dedupe: %d", len(mixed))
	}
	boxes := structuredOf(t, m.CallTool(ctx, "get_bounds", jsonv.NewObject("rootId", "http://h/w/"+other.ID+"?node=card"), true)).Obj("boxes")
	if !boxes.Has("card") || boxes.Has("dot") {
		t.Fatalf("get_bounds rootId by link: %s", jsonv.Stringify(boxes, ""))
	}
	pageOnly := structuredOf(t, m.CallTool(ctx, "get_nodes", jsonv.NewObject("ids", []any{"http://h/w/" + other.ID + "?page=" + pageID}), true)).Arr("nodes")
	if len(pageOnly) != 1 || pageOnly[0].(*jsonv.Object).Str("type") != "page" {
		t.Fatalf("page link: %s", jsonv.Stringify(pageOnly, ""))
	}

	for _, c := range []struct {
		args *jsonv.Object
		tool string
		want string
	}{
		{jsonv.NewObject("ids", []any{link}, "workspaceId", "elsewhere"), "get_nodes", "but workspaceId is elsewhere"},
		{jsonv.NewObject("ids", []any{link, "http://h/w/zzz?node=a"}), "get_nodes", "different workspaces"},
		{jsonv.NewObject("ids", []any{"http://h/w/" + other.ID}), "get_nodes", "names no page or node"},
		{jsonv.NewObject("rootId", link), "get_bounds", "names 2 nodes"},
		{jsonv.NewObject("pageId", "http://h/w/"+other.ID+"?node=card"), "list_pins", "has no page"},
	} {
		if txt, isErr := callText(t, m, c.tool, c.args); !isErr || !strings.Contains(txt, c.want) {
			t.Errorf("%s %s: %v %s", c.tool, jsonv.Stringify(c.args, ""), isErr, txt)
		}
	}

	pin, err := s.CreatePin("", NewPin{Region: PinRegion{Width: 10, Height: 10}, Text: "Use o estilo de " + link + ", e não de http://h/w/" + other.ID + "?node=ghost. Nem de https://h/w/nope?node=x"}, "user")
	if err != nil {
		t.Fatal(err)
	}
	list := structuredOf(t, m.CallTool(ctx, "list_pins", jsonv.NewObject(), true)).Arr("pins")
	if len(list) != 1 {
		t.Fatalf("pins: %d", len(list))
	}
	links := list[0].(*jsonv.Object).Arr("links")
	if len(links) != 3 {
		t.Fatalf("links: %s", jsonv.Stringify(links, ""))
	}
	first := links[0].(*jsonv.Object)
	got := first.Arr("nodes")
	if first.Str("href") != link || first.Str("workspaceId") != other.ID || first.Str("pageId") != pageID || first.Str("pageName") != "Tela" || len(got) != 2 ||
		got[0].(*jsonv.Object).Str("name") != "Card" || got[1].(*jsonv.Object).Str("type") != "rect" || first.Has("missing") {
		t.Fatalf("first link: %s", jsonv.Stringify(first, ""))
	}
	ghost := links[1].(*jsonv.Object)
	if len(ghost.Arr("nodes")) != 0 || !slices.Equal(ghost.Strings("missing"), []string{"ghost"}) {
		t.Fatalf("ghost link: %s", jsonv.Stringify(ghost, ""))
	}
	if links[2].(*jsonv.Object).Str("error") != "workspace does not exist" {
		t.Fatalf("unknown workspace link: %s", jsonv.Stringify(links[2], ""))
	}
	claimed := structuredOf(t, m.CallTool(ctx, "claim_pin", jsonv.NewObject("id", pin.ID), true)).Obj("pin")
	if len(claimed.Arr("links")) != 3 {
		t.Fatalf("claim_pin links: %s", jsonv.Stringify(claimed, ""))
	}
}

func nodeTypes(t *testing.T, s *Store, id string) map[string]string {
	t.Helper()
	head, err := s.ReadWorkspace(id)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	nodes := core.Nodes(head.Doc)
	for _, k := range nodes.Keys() {
		out[k] = nodes.Obj(k).Str("type")
	}
	return out
}
