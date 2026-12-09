package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

// moveFixture: page "Guia" with the components btn (uses icon) and a note; page "Ícones" with icon; page "App" with an
// instance of btn that overrides its label.
func moveFixture(t *testing.T, m *MCP) {
	t.Helper()
	structured(t, m, "set_tokens", obj("tokens", obj("accent", "#e5484d", "other", "#00ff00"), "type", "color"))
	structured(t, m, "create_page", obj("id", "guia", "name", "Guia"))
	structured(t, m, "create_page", obj("id", "icones", "name", "Ícones"))
	structured(t, m, "create_page", obj("id", "app", "name", "App"))
	structured(t, m, "create_nodes", obj("parentId", "icones", "nodes", []any{
		obj("type", "frame", "id", "icon", "name", "Icon", "width", 16.0, "height", 16.0, "component", true),
	}))
	structured(t, m, "create_nodes", obj("parentId", "guia", "nodes", []any{
		obj("type", "text", "id", "nota", "text", "Botões da marca", "x", 0.0, "y", -40.0),
		obj("type", "frame", "id", "btn", "name", "Botão", "x", 10.0, "y", 20.0, "width", 120.0, "height", 40.0, "fill", "$accent", "component", true,
			"children", []any{obj("type", "text", "id", "lbl", "text", "OK")}),
	}))
	structured(t, m, "create_instance", obj("componentId", "icon", "parentId", "btn", "id", "btnIcon"))
	structured(t, m, "create_instance", obj("componentId", "btn", "parentId", "app", "id", "pagar", "x", 0.0, "y", 0.0, "overrides", obj("lbl", obj("text", "Pagar"))))
}

func TestMoveToNewLibrary(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	moveFixture(t, m)
	ws := s.DocID()
	out := structured(t, m, "create_library", obj("name", "Marca", "fromWorkspace", ws, "pages", []any{"guia"}))
	lib := out.Obj("library").Str("id")
	mv := out.Obj("move")
	if mv == nil || mv.Num("version") != 1 || out.Str("pageId") != "guia" {
		t.Fatalf("move should publish v1 and return the page: %s", jsonv.Stringify(out, ""))
	}
	if got := strings.Join(mv.Strings("components"), ","); got != "btn,icon" {
		t.Fatalf("btn and the icon it uses move: %s", got)
	}
	if got := strings.Join(mv.Strings("retargeted"), ","); got != "pagar" {
		t.Fatalf("the instance on App is retargeted: %s", got)
	}

	libHead, err := s.ReadWorkspace(lib)
	if err != nil {
		t.Fatal(err)
	}
	ld := libHead.Doc
	if p := core.GetNode(ld, "guia"); p == nil || p.Str("type") != "page" || p.Str("name") != "Guia" {
		t.Fatal("the page keeps its id and name in the library")
	}
	if core.GetNode(ld, "nota") == nil || !core.GetNode(ld, "btn").Bool("component") {
		t.Fatal("the whole page comes, components keep their ids")
	}
	if icon := core.GetNode(ld, "icon"); icon == nil || pageOf(ld, "icon") == "guia" {
		t.Fatal("a component used from another page lands on a Components page of the library")
	}
	if !core.Tokens(ld).Has("accent") || core.Tokens(ld).Has("other") {
		t.Fatal("only the tokens the components use go to the library")
	}

	d := s.Doc()
	btn := core.GetNode(d, "btn")
	if btn == nil || btn.Str("instanceOf") != libCopyID(lib, "btn") || btn.Bool("component") || pageOf(d, "btn") != "guia" {
		t.Fatalf("the original becomes an instance of the linked copy with the same id: %s", jsonv.Stringify(btn, ""))
	}
	if btn.Num("x") != 10 || btn.Num("y") != 20 {
		t.Fatal("the instance stays where the component was")
	}
	if core.GetNode(d, "icon").Str("instanceOf") != libCopyID(lib, "icon") {
		t.Fatal("the icon on its own page becomes an instance too")
	}
	pagar := core.GetNode(d, "pagar")
	if pagar.Str("instanceOf") != libCopyID(lib, "btn") {
		t.Fatal("instances keep their id and point to the copy")
	}
	key := libCopyID(lib, "lbl")
	if pagar.Obj("overrides").Obj(key).Str("text") != "Pagar" {
		t.Fatalf("override paths follow the copy: %s", jsonv.Stringify(pagar.Obj("overrides"), ""))
	}
	if core.GetNode(d, core.CopyID("pagar", key)).Str("text") != "Pagar" {
		t.Fatal("the instance still shows its override")
	}
	if core.GetNode(d, "nota") == nil {
		t.Fatal("the rest of the page stays in the workspace")
	}
	if core.TokenMeta(d).Obj("accent").Obj("library").Str("libraryId") != lib {
		t.Fatal("the moved tokens now come from the library")
	}
	libs := structured(t, m, "list_libraries", obj()).Arr("libraries")
	if l := libs[0].(*jsonv.Object); l.Str("id") != lib || !l.Bool("loaded") || l.Num("loadedVersion") != 1 {
		t.Fatalf("the workspace loads the new library: %s", jsonv.Stringify(libs, ""))
	}
	if txt, isErr := callText(t, m, "update_nodes", obj("updates", []any{obj("id", libCopyID(lib, "btn"), "props", obj("fill", "#000000"))})); !isErr || !strings.Contains(txt, "read-only copy") {
		t.Fatal("the moved component is read-only in the workspace")
	}

	structured(t, m, "undo", obj())
	back := s.Doc()
	if n := core.GetNode(back, "btn"); n == nil || !n.Bool("component") || core.GetNode(back, "pagar").Str("instanceOf") != "btn" {
		t.Fatal("one undo brings the components back in the workspace")
	}
}

func TestMoveToNewLibraryRefusals(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	moveFixture(t, m)
	ws := s.DocID()
	before := len(structured(t, m, "list_libraries", obj("includeArchived", true)).Arr("libraries"))
	for _, c := range []struct {
		args *jsonv.Object
		want string
	}{
		{obj("name", "X", "fromWorkspace", ws, "pages", []any{"app"}), "no component to share"},
		{obj("name", "X", "fromWorkspace", ws, "pages", []any{"pagar"}), "is not a page"},
		{obj("name", "X", "fromWorkspace", ws), "needs both fromWorkspace and pages"},
		{obj("name", "X", "fromWorkspace", "nope", "pages", []any{"guia"}), "does not exist"},
	} {
		txt, isErr := callText(t, m, "create_library", c.args)
		if !isErr || !strings.Contains(txt, c.want) {
			t.Fatalf("%s: want %q, got %v %q", jsonv.Stringify(c.args, ""), c.want, isErr, txt)
		}
	}
	if after := len(structured(t, m, "list_libraries", obj("includeArchived", true)).Arr("libraries")); after != before {
		t.Fatal("a refused move leaves no library behind")
	}
	out := structured(t, m, "create_library", obj("name", "Por link", "pages", []any{"http://127.0.0.1:4777/w/" + ws + "?page=guia"}))
	if out.Obj("move").Str("workspaceId") != ws {
		t.Fatal("a page link names the workspace")
	}
	lib := out.Obj("library").Str("id")
	if txt, isErr := callText(t, m, "create_library", obj("name", "Y", "fromWorkspace", lib, "pages", []any{"guia"})); !isErr || !strings.Contains(txt, "not from a library") {
		t.Fatalf("a library is not a source: %q", txt)
	}
}

func TestMoveToNewLibraryHTTP(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	moveFixture(t, m)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	ws := s.DocID()
	if status, body, _ := httpDo(t, srv, "POST", "/api/libraries", map[string]string{"Content-Type": "application/json"}, `{"name":"X","fromWorkspace":"`+ws+`","pages":["app"]}`); status != 422 {
		t.Fatalf("a page without components: %d %s", status, body)
	}
	if status, body, _ := httpDo(t, srv, "POST", "/api/libraries", map[string]string{"Content-Type": "application/json"}, `{"name":"X","fromWorkspace":"nope","pages":["guia"]}`); status != 404 {
		t.Fatalf("unknown workspace: %d %s", status, body)
	}
	status, body, _ := httpDo(t, srv, "POST", "/api/libraries", map[string]string{"Content-Type": "application/json"}, `{"name":"Marca","fromWorkspace":"`+ws+`","pages":["guia"]}`)
	for _, want := range []string{`"version":1`, `"components":["btn","icon"]`, `"retargeted":["pagar"]`} {
		if status != 201 || !strings.Contains(body, want) {
			t.Fatalf("move over HTTP should hold %s: %d %s", want, status, body)
		}
	}
}

// TestMoveToNewLibraryGroupsAndSlotContent: a component holding a group, and a component whose nested instance fills a slot
// with a piece kept outside every component (on the moved page and on a page that stays), as the brand guide does.
func TestMoveToNewLibraryGroupsAndSlotContent(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	structured(t, m, "create_page", obj("id", "guia", "name", "Guia"))
	structured(t, m, "create_page", obj("id", "pecas", "name", "Peças"))
	structured(t, m, "create_page", obj("id", "app", "name", "App"))
	structured(t, m, "apply_ops", obj("ops", []any{
		obj("op", "create", "parentId", "guia", "node", obj("type", "frame", "id", "btnIcone", "name", "Botão de ícone", "width", 32.0, "height", 32.0, "component", true,
			"children", []any{obj("type", "frame", "id", "slotIcone", "name", "Ícone", "slot", "icone", "width", 18.0, "height", 18.0)})),
		obj("op", "create", "parentId", "guia", "node", obj("type", "frame", "id", "sheet", "name", "Peças da página", "x", 0.0, "y", 400.0, "width", 200.0, "height", 40.0,
			"children", []any{obj("type", "ellipse", "id", "ponto", "name", "Peça · ponto", "width", 8.0, "height", 8.0, "fill", "#3FA75B")})),
		obj("op", "create", "parentId", "pecas", "node", obj("type", "rect", "id", "quadrado", "name", "Peça · quadrado", "width", 10.0, "height", 10.0, "fill", "#EE4A35")),
		obj("op", "create", "parentId", "guia", "node", obj("type", "frame", "id", "card", "name", "Card", "x", 100.0, "width", 200.0, "height", 120.0, "component", true,
			"children", []any{obj("type", "group", "id", "simbolo", "name", "Símbolo", "children", []any{
				obj("type", "rect", "id", "s1", "width", 10.0, "height", 10.0, "fill", "#FFC233"),
				obj("type", "rect", "id", "s2", "x", 20.0, "width", 10.0, "height", 10.0, "fill", "#FFC233"),
			})})),
	}))
	structured(t, m, "create_instance", obj("componentId", "btnIcone", "parentId", "card", "id", "cardBtn", "slots", obj("icone", []any{"ponto"})))
	structured(t, m, "create_instance", obj("componentId", "btnIcone", "parentId", "card", "id", "cardBtn2", "slots", obj("icone", []any{"quadrado"})))
	structured(t, m, "create_instance", obj("componentId", "card", "parentId", "app", "id", "tela", "x", 0.0, "y", 0.0))
	ws := s.DocID()

	out := structured(t, m, "create_library", obj("name", "Marca", "fromWorkspace", ws, "pages", []any{"guia"}))
	lib := out.Obj("library").Str("id")
	libHead, err := s.ReadWorkspace(lib)
	if err != nil {
		t.Fatal(err)
	}
	ld := libHead.Doc
	if g := core.GetNode(ld, "simbolo"); g == nil || g.Str("type") != "group" || len(g.Strings("children")) != 2 {
		t.Fatal("a group in the moved page reaches the library")
	}
	if core.GetNode(ld, "ponto") == nil || pageOf(ld, "ponto") != "guia" {
		t.Fatal("slot content on the moved page stays on it")
	}
	if core.GetNode(ld, "quadrado") == nil || pageOf(ld, "quadrado") == "guia" {
		t.Fatal("slot content from a page that stays lands on the library's Components page")
	}

	d := s.Doc()
	sys := systemPage(d)
	for _, piece := range []string{"ponto", "quadrado"} {
		cp := core.GetNode(d, libCopyID(lib, piece))
		if cp == nil || !underNode(d, cp.Str("id"), sys.Str("id")) {
			t.Fatalf("the slot content %s comes along as a read-only copy on the Libraries page", piece)
		}
		if isLinkedCopy(cp) {
			t.Fatalf("slot content is no component: %s has no libraryRef", piece)
		}
	}
	if got := core.GetNode(d, libCopyID(lib, "cardBtn")).Obj("slots").Strings("icone"); len(got) != 1 || got[0] != libCopyID(lib, "ponto") {
		t.Fatalf("the copy's slot points to the copied piece: %v", got)
	}
	if core.GetNode(d, "tela").Str("instanceOf") != libCopyID(lib, "card") {
		t.Fatal("the instance on App points to the linked copy")
	}
	sawPonto := false
	for _, id := range subtree(d, "tela") {
		if n := core.GetNode(d, id); n.Str("type") == "ellipse" && n.Str("fill") == "#3FA75B" {
			sawPonto = true
		}
	}
	if !sawPonto {
		t.Fatal("the instance still shows the slot content")
	}

	structured(t, m, "delete_nodes", obj("ids", []any{"guia", "pecas"}))
	if core.GetNode(s.Doc(), "tela") == nil || core.GetNode(s.Doc(), libCopyID(lib, "ponto")) == nil {
		t.Fatal("the dedicated pages can go: instances live on the copies")
	}

	other := structured(t, m, "create_workspace", obj("name", "Outro", "page", true)).Obj("workspace").Str("id")
	structured(t, m, "create_instance", obj("workspaceId", other, "libraryId", lib, "componentId", "card", "id", "usa"))
	od, err := s.ReadWorkspace(other)
	if err != nil {
		t.Fatal(err)
	}
	if core.GetNode(od.Doc, libCopyID(lib, "quadrado")) == nil {
		t.Fatal("loading the library elsewhere brings the slot content too")
	}
}
