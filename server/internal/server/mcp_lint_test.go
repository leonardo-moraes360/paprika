package server

import (
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestLintDesignPoints(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{
		obj("type", "frame", "id", "board", "name", "Board", "width", 1000.0, "height", 80.0, "fill", "#ffffff",
			"layout", obj("mode", "row", "gap", 16.0),
			"children", []any{
				obj("type", "rect", "id", "a", "name", "A", "width", 400.0, "height", 40.0, "fill", "#111111"),
				obj("type", "rect", "id", "b", "name", "B", "width", 400.0, "height", 40.0, "fill", "#111111"),
				obj("type", "rect", "id", "c", "name", "C", "width", 400.0, "height", 40.0, "fill", "#111111"),
			}),
		obj("type", "frame", "id", "box", "name", "Box", "x", 0.0, "y", 300.0, "fill", "#ffffff",
			"layout", obj("mode", "row", "gap", 8.0),
			"children", []any{
				obj("type", "rect", "width", 80.0, "height", 40.0, "fill", "#111111"),
				obj("type", "rect", "width", 80.0, "height", 40.0, "fill", "#111111"),
			}),
		obj("type", "frame", "id", "mock", "name", "Mock", "x", 0.0, "y", 500.0, "width", 200.0, "height", 80.0, "fill", "#ffffff", "scaledMock", true,
			"children", []any{obj("type", "text", "id", "cap", "text", "Cap", "fontSize", 9.0, "color", "#111111")}),
		obj("type", "frame", "id", "real", "name", "Real", "x", 0.0, "y", 700.0, "width", 200.0, "height", 80.0, "fill", "#ffffff",
			"children", []any{obj("type", "text", "id", "label", "text", "Label", "fontSize", 9.0, "color", "#111111")}),
		obj("type", "frame", "id", "glyph", "name", "Glyph", "x", 300.0, "y", 900.0, "width", 100.0, "height", 100.0, "fill", "#ffffff",
			"children", []any{
				obj("type", "path", "id", "lobe", "name", "Lobe", "x", 10.0, "y", 10.0, "width", 80.0, "height", 80.0, "d", "M0 0 L20 0 L20 20 Z", "fill", "#c43d27"),
				obj("type", "ellipse", "id", "seed", "name", "Seed", "x", 10.0, "y", 10.0, "width", 80.0, "height", 80.0, "fill", "#3d7a4a"),
				obj("type", "path", "id", "stem", "name", "Stem", "x", 10.0, "y", 10.0, "width", 80.0, "height", 80.0, "d", "M60 60 L80 60 L80 80 Z", "fill", "#1f5e33"),
			}),
		obj("type", "frame", "id", "icon", "name", "Icon", "x", 0.0, "y", 900.0, "width", 200.0, "height", 200.0, "fill", "#ffffff",
			"children", []any{
				obj("type", "ellipse", "id", "pod", "name", "Pod", "x", 0.0, "y", 0.0, "width", 40.0, "height", 40.0, "fill", "#c43d27"),
				obj("type", "rect", "id", "body", "name", "Body", "x", 10.0, "y", 10.0, "width", 40.0, "height", 40.0, "fill", "#1e2336"),
				obj("type", "ellipse", "id", "calyx", "name", "Calyx", "x", 90.0, "y", 0.0, "width", 20.0, "height", 20.0, "fill", "#3d7a4a"),
				obj("type", "rect", "id", "left", "name", "Left", "x", 0.0, "y", 100.0, "width", 20.0, "height", 20.0, "fill", "#111111"),
				obj("type", "rect", "id", "right", "name", "Right", "x", 22.0, "y", 100.0, "width", 20.0, "height", 20.0, "fill", "#111111"),
				obj("type", "rect", "id", "under", "name", "Under", "x", 0.0, "y", 160.0, "width", 10.0, "height", 10.0, "fill", "#cccccc"),
				obj("type", "rect", "id", "cover", "name", "Cover", "x", 0.0, "y", 160.0, "width", 30.0, "height", 30.0, "fill", "#111111"),
			}),
	}))
	if isErr {
		t.Fatal(out)
	}

	scoped, isErr := callText(t, m, "lint_design", obj("rootIds", []any{"board"}))
	if isErr || !strings.Contains(scoped, "layout-overflow") || strings.Contains(scoped, `"label"`) || strings.Contains(scoped, "hug-was-meant") {
		t.Fatalf("scoped: %s", scoped)
	}
	parsed, err := jsonv.Parse([]byte(scoped))
	if err != nil {
		t.Fatal(err)
	}
	groups := parsed.(*jsonv.Object).Arr("groups")
	if len(groups) == 0 || groups[0].(*jsonv.Object).Str("rule") == "" {
		t.Fatalf("groups: %s", scoped)
	}
	var saw bool
	for _, g := range groups {
		o := g.(*jsonv.Object)
		if o.Str("rule") == "layout-overflow" && o.Num("count") == 1 && o.Arr("nodeIds")[0] == "board" {
			saw = true
		}
	}
	if !saw {
		t.Fatalf("layout group: %s", scoped)
	}

	hug, isErr := callText(t, m, "lint_design", obj("rootIds", []any{"box"}, "minSeverity", "warning"))
	if isErr || !strings.Contains(hug, "hug-was-meant") || strings.Contains(hug, "layout-overflow") {
		t.Fatalf("hug: %s", hug)
	}
	quiet, isErr := callText(t, m, "lint_design", obj("rootIds", []any{"box"}, "minSeverity", "error"))
	if isErr || !strings.Contains(quiet, `"issues": []`) {
		t.Fatalf("minSeverity: %s", quiet)
	}
	mock, isErr := callText(t, m, "lint_design", obj("rootIds", []any{"mock", "real"}, "minFontSize", 10.0))
	if isErr || strings.Contains(mock, `"cap"`) || !strings.Contains(mock, `"label"`) {
		t.Fatalf("font: %s", mock)
	}
	icon, isErr := callText(t, m, "lint_design", obj("rootId", "icon"))
	if isErr || !strings.Contains(icon, "detached-sibling") || !strings.Contains(icon, "near-gap") || !strings.Contains(icon, "fully-hidden") {
		t.Fatalf("geometry: %s", icon)
	}
	if !strings.Contains(icon, "calyx") || !strings.Contains(icon, "under 4px") || !strings.Contains(icon, "Cover") {
		t.Fatalf("geometry text: %s", icon)
	}
	glyph, isErr := callText(t, m, "lint_design", obj("rootId", "glyph"))
	if isErr || strings.Contains(glyph, "fully-hidden") {
		t.Fatalf("stacked paths share a box but do not hide each other: %s", glyph)
	}
	missing, isErr := callText(t, m, "lint_design", obj("rootIds", []any{"nope"}))
	if !isErr || !strings.Contains(missing, `node "nope" does not exist`) {
		t.Fatalf("missing: %v %s", isErr, missing)
	}

	if _, isErr = callText(t, m, "set_tokens", obj("tokens", obj("ink", "#111111"))); isErr {
		t.Fatal("tokens")
	}
	if _, isErr = callText(t, m, "update_nodes", obj("updates", []any{
		obj("id", "left", "props", obj("lintIgnore", []any{"raw-color"})),
	})); isErr {
		t.Fatal("ignore")
	}
	ignored, _ := callText(t, m, "lint_design", obj("rootIds", []any{"icon"}))
	rawLeft := false
	again, _ := jsonv.Parse([]byte(ignored))
	for _, item := range again.(*jsonv.Object).Arr("issues") {
		o := item.(*jsonv.Object)
		if o.Str("rule") == "raw-color" && o.Str("nodeId") == "left" {
			rawLeft = true
		}
	}
	if rawLeft {
		t.Fatalf("lintIgnore: %s", ignored)
	}
}

func TestLintDesignContrastReportAndNonTextRule(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	if out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{
		obj("type", "frame", "id", "panel", "name", "Panel", "width", 300.0, "height", 200.0, "fill", "#ffffff",
			"children", []any{
				obj("type", "text", "id", "ok", "text", "Dark", "color", "#111111"),
				obj("type", "rect", "id", "faint", "name", "Faint", "x", 10.0, "y", 40.0, "width", 40.0, "height", 40.0, "stroke", obj("color", "#dddddd", "width", 1.0)),
				obj("type", "rect", "id", "solid", "name", "Solid", "x", 60.0, "y", 40.0, "width", 40.0, "height", 40.0, "stroke", obj("color", "#767676", "width", 1.0)),
				obj("type", "rect", "id", "filled", "name", "Filled", "x", 110.0, "y", 40.0, "width", 40.0, "height", 40.0, "fill", "#1e2336", "stroke", obj("color", "#eeeeee", "width", 1.0)),
				obj("type", "rect", "id", "deco", "name", "Deco", "x", 160.0, "y", 40.0, "width", 40.0, "height", 40.0, "stroke", obj("color", "#eeeeee", "width", 1.0), "lintIgnore", []any{"non-text-contrast"}),
			}),
	})); isErr {
		t.Fatal(out)
	}
	out, isErr := callText(t, m, "lint_design", obj("rootId", "panel", "report", "contrast"))
	if isErr {
		t.Fatal(out)
	}
	parsed, _ := jsonv.Parse([]byte(out))
	res := parsed.(*jsonv.Object)
	var flagged []string
	for _, it := range res.Arr("issues") {
		if i := it.(*jsonv.Object); i.Str("rule") == "non-text-contrast" {
			flagged = append(flagged, i.Str("nodeId"))
			if !strings.Contains(i.Str("message"), "against #ffffff") {
				t.Fatalf("message: %s", i.Str("message"))
			}
		}
	}
	if len(flagged) != 1 || flagged[0] != "faint" {
		t.Fatalf("non-text-contrast: %v", flagged)
	}
	pairs := map[string]*jsonv.Object{}
	for _, p := range res.Arr("contrast") {
		po := p.(*jsonv.Object)
		pairs[po.Str("nodeId")] = po
	}
	if len(pairs) != 3 || pairs["ok"].Str("kind") != "text" || !pairs["ok"].Bool("pass") || pairs["ok"].Num("min") != 4.5 {
		t.Fatalf("pairs: %s", out)
	}
	if f := pairs["faint"]; f.Bool("pass") || f.Str("foreground") != "#dddddd" || f.Num("ratio") != 1.35 || f.Num("min") != 3 {
		t.Fatalf("faint: %s", jsonv.Stringify(f, ""))
	}
	if !pairs["solid"].Bool("pass") || pairs["filled"] != nil || pairs["deco"] != nil {
		t.Fatalf("solid/filled/deco: %s", out)
	}
	plain, _ := callText(t, m, "lint_design", obj("rootId", "panel"))
	if strings.Contains(plain, `"contrast":[`) {
		t.Fatalf("contrast without report: %s", plain)
	}
	if skipped, _ := callText(t, m, "lint_design", obj("rootId", "panel", "report", "contrast", "ignoreRules", []any{"non-text-contrast"})); strings.Contains(skipped, `"kind":"non-text"`) {
		t.Fatalf("ignoreRules: %s", skipped)
	}
}

func TestLintDesignContrastSeesPaintedSiblingsBelow(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	if out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{
		obj("type", "frame", "id", "panel", "name", "Panel", "width", 300.0, "height", 200.0, "fill", "#ffffff",
			"children", []any{
				obj("type", "rect", "id", "chip", "name", "Chip", "x", 0.0, "y", 0.0, "width", 120.0, "height", 40.0, "fill", "#1e2336"),
				obj("type", "text", "id", "on", "text", "On chip", "x", 8.0, "y", 8.0, "color", "#ffffff"),
				obj("type", "text", "id", "off", "text", "Off", "x", 200.0, "y", 8.0, "color", "#ffffff"),
				obj("type", "rect", "id", "pill", "name", "Pill", "x", 0.0, "y", 100.0, "width", 120.0, "height", 40.0, "fill", "#1e2336"),
				obj("type", "rect", "id", "edge", "name", "Edge", "x", 10.0, "y", 105.0, "width", 30.0, "height", 30.0, "stroke", obj("color", "#ffffff", "width", 1.0)),
			}),
	})); isErr {
		t.Fatal(out)
	}
	out, _ := callText(t, m, "lint_design", obj("rootId", "panel", "report", "contrast"))
	parsed, _ := jsonv.Parse([]byte(out))
	res := parsed.(*jsonv.Object)
	var flagged []string
	for _, it := range res.Arr("issues") {
		if i := it.(*jsonv.Object); i.Str("rule") == "contrast" || i.Str("rule") == "non-text-contrast" {
			flagged = append(flagged, i.Str("rule")+":"+i.Str("nodeId"))
		}
	}
	if len(flagged) != 1 || flagged[0] != "contrast:off" {
		t.Fatalf("flagged: %v\n%s", flagged, out)
	}
	for _, p := range res.Arr("contrast") {
		po := p.(*jsonv.Object)
		if (po.Str("nodeId") == "on" || po.Str("nodeId") == "edge") && po.Str("background") != "#1e2336" {
			t.Fatalf("background of %s: %s", po.Str("nodeId"), po.Str("background"))
		}
	}
}
