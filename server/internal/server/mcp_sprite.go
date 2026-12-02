package server

import (
	"context"
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	z "github.com/leonardo-moraes360/paprika/server/internal/zod"
)

type toolHandler = func(ctx context.Context, args *jsonv.Object) (ToolResult, error)

type spriteToolKit struct {
	add         func(name string, schema *z.ObjectSchema, h toolHandler)
	docOf       func(a *jsonv.Object) (*core.Document, error)
	applyHere   func(a *jsonv.Object, ops []any, lbl string) (*core.ApplyResult, WorkspaceHead, error)
	stamp       func(out *jsonv.Object, head WorkspaceHead)
	placeSchema z.Schema
}

func spriteColorSchema() z.Schema {
	return z.Union(z.Int().Min(0).Max(core.SpriteMaxPalette-1), z.String().Min(1).Max(64))
}

func spriteArgLabel(a *jsonv.Object, def string) string {
	if a.Has("label") {
		return a.Str("label")
	}
	return def
}

func transparentHex(s string) bool {
	return len(s) == 9 && s[0] == '#' && strings.EqualFold(s[7:], "00")
}

func spritePaletteArg(a *jsonv.Object, indexed bool) ([]any, error) {
	var pal []any
	for _, v := range a.Arr("palette") {
		switch e := v.(type) {
		case string:
			pal = append(pal, jsonv.NewObject("color", e))
		case *jsonv.Object:
			pal = append(pal, jsonv.Clone(e))
		}
	}
	if indexed && (len(pal) == 0 || !transparentHex(pal[0].(*jsonv.Object).Str("color"))) {
		pal = append([]any{jsonv.NewObject("color", "#00000000", "name", "transparent")}, pal...)
	}
	if len(pal) > core.SpriteMaxPalette {
		return nil, fmt.Errorf("the palette has %d colors with the transparent entry at index 0; the cap is %d", len(pal), core.SpriteMaxPalette)
	}
	return pal, nil
}

func registerSpriteTools(k spriteToolKit) {
	k.add("create_sprite", z.Object(
		z.Field{Name: "name", Schema: z.Optional(z.String().Max(200))},
		z.Field{Name: "gridWidth", Schema: z.Int().Min(1).Max(core.SpriteMaxGrid)},
		z.Field{Name: "gridHeight", Schema: z.Int().Min(1).Max(core.SpriteMaxGrid)},
		z.Field{Name: "colorMode", Schema: z.Default(z.Enum("indexed", "rgba"), "indexed")},
		z.Field{Name: "palette", Schema: z.Optional(z.Array(z.Union(z.String().Min(1).Max(64), z.Object(
			z.Field{Name: "color", Schema: z.String().Min(1).Max(64)},
			z.Field{Name: "name", Schema: z.Optional(z.String().Max(100))},
		))).Max(core.SpriteMaxPalette))},
		z.Field{Name: "frames", Schema: z.Default(z.Int().Min(1).Max(core.SpriteMaxFrames), 1.0)},
		z.Field{Name: "duration", Schema: z.Default(z.Int().Min(1).Max(65_535), 100.0)},
		z.Field{Name: "layers", Schema: z.Optional(z.Array(z.String().Min(1).Max(100)).Min(1).Max(core.SpriteMaxLayers))},
		z.Field{Name: "tags", Schema: z.Optional(z.Array(z.Object(
			z.Field{Name: "name", Schema: z.String().Min(1).Max(100)},
			z.Field{Name: "from", Schema: z.Int().Min(0).Max(core.SpriteMaxFrames - 1)},
			z.Field{Name: "to", Schema: z.Int().Min(0).Max(core.SpriteMaxFrames - 1)},
			z.Field{Name: "direction", Schema: z.Optional(z.Enum("forward", "reverse", "pingpong", "pingpong_reverse"))},
		)).Max(256))},
		z.Field{Name: "pixelScale", Schema: z.Optional(z.Int().Min(1).Max(64))},
		z.Field{Name: "parentId", Schema: z.Optional(z.Nullable(z.String()))},
		z.Field{Name: "x", Schema: z.Optional(z.Number())},
		z.Field{Name: "y", Schema: z.Optional(z.Number())},
		z.Field{Name: "place", Schema: k.placeSchema},
		label(), batch(), workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		gw, gh := int(a.Num("gridWidth")), int(a.Num("gridHeight"))
		indexed := a.Str("colorMode") == "indexed"
		pal, err := spritePaletteArg(a, indexed)
		if err != nil {
			return nil, err
		}
		scale := int(a.Num("pixelScale"))
		if scale == 0 {
			scale = max(1, min(32, (128+max(gw, gh)-1)/max(gw, gh)))
		}
		frames := make([]any, int(a.Num("frames")))
		for i := range frames {
			frames[i] = jsonv.NewObject("duration", a.Num("duration"))
		}
		names := a.Strings("layers")
		if len(names) == 0 {
			names = []string{"Layer 1"}
		}
		layers := make([]any, len(names))
		for i, n := range names {
			layers[i] = jsonv.NewObject("type", "sprite_layer", "name", n)
		}
		name := a.Str("name")
		if name == "" {
			name = "Sprite"
		}
		node := jsonv.NewObject("type", "sprite", "name", name, "gridWidth", float64(gw), "gridHeight", float64(gh),
			"colorMode", a.Str("colorMode"), "palette", pal, "frames", frames,
			"width", float64(gw*scale), "height", float64(gh*scale), "children", layers)
		if a.Has("tags") {
			node.Set("tags", jsonv.Clone(a.Arr("tags")))
		}
		if !indexed {
			node.Set("transparentIndex", nil)
		}
		for _, key := range []string{"x", "y"} {
			if a.Has(key) {
				node.Set(key, a.Num(key))
			}
		}
		parent, _ := a.Get("parentId")
		here, err := k.docOf(a)
		if err != nil {
			return nil, err
		}
		op := jsonv.NewObject("op", "create", "parentId", parent, "node", node)
		if p, use := importPlace(here, a); use {
			op.Set("place", p)
		}
		res, head, err := k.applyHere(a, []any{op}, spriteArgLabel(a, "create sprite"))
		if err != nil {
			return nil, err
		}
		var spriteID string
		for _, id := range res.Created {
			if n := core.GetNode(head.Doc, id); n != nil && n.Str("type") == "sprite" {
				spriteID = id
				break
			}
		}
		sprite := core.GetNode(head.Doc, spriteID)
		palOut := make([]any, 0, len(pal))
		for i, e := range sprite.Arr("palette") {
			palOut = append(palOut, jsonv.NewObject("index", float64(i), "color", e.(*jsonv.Object).Str("color")))
		}
		out := jsonv.NewObject(
			"created", []any{}, "version", float64(head.Version),
			"spriteId", spriteID, "layerIds", jsonv.FromGo(sprite.Strings("children")),
			"gridWidth", float64(gw), "gridHeight", float64(gh), "pixelScale", float64(scale),
			"palette", palOut,
		)
		k.stamp(out, head)
		return resultWithRoots(out, head.Doc, []string{spriteID}), nil
	})

	k.add("paint_pixels", z.Object(
		z.Field{Name: "id", Schema: z.String().Min(1)},
		z.Field{Name: "frame", Schema: z.Default(z.Int().Min(0).Max(core.SpriteMaxFrames-1), 0.0)},
		z.Field{Name: "shapes", Schema: z.Optional(z.Array(z.Object(
			z.Field{Name: "type", Schema: z.Enum("line", "rect", "ellipse", "fill", "clear")},
			z.Field{Name: "x", Schema: z.Optional(z.Int().Min(-core.SpriteMaxGrid).Max(2 * core.SpriteMaxGrid))},
			z.Field{Name: "y", Schema: z.Optional(z.Int().Min(-core.SpriteMaxGrid).Max(2 * core.SpriteMaxGrid))},
			z.Field{Name: "x2", Schema: z.Optional(z.Int().Min(-core.SpriteMaxGrid).Max(2 * core.SpriteMaxGrid))},
			z.Field{Name: "y2", Schema: z.Optional(z.Int().Min(-core.SpriteMaxGrid).Max(2 * core.SpriteMaxGrid))},
			z.Field{Name: "w", Schema: z.Optional(z.Int().Min(1).Max(core.SpriteMaxGrid))},
			z.Field{Name: "h", Schema: z.Optional(z.Int().Min(1).Max(core.SpriteMaxGrid))},
			z.Field{Name: "color", Schema: z.Optional(spriteColorSchema())},
			z.Field{Name: "filled", Schema: z.Optional(z.Bool())},
		)).Max(1000))},
		z.Field{Name: "rows", Schema: z.Optional(z.Array(z.String().Max(core.SpriteMaxGrid)).Min(1).Max(core.SpriteMaxGrid))},
		z.Field{Name: "legend", Schema: z.Optional(z.Record(z.String().Min(1).Max(1), spriteColorSchema()))},
		z.Field{Name: "x", Schema: z.Default(z.Int().Min(0).Max(core.SpriteMaxGrid-1), 0.0)},
		z.Field{Name: "y", Schema: z.Default(z.Int().Min(0).Max(core.SpriteMaxGrid-1), 0.0)},
		z.Field{Name: "points", Schema: z.Optional(z.Array(z.Tuple(
			z.Int().Min(0).Max(core.SpriteMaxGrid-1), z.Int().Min(0).Max(core.SpriteMaxGrid-1), spriteColorSchema(),
		)).Max(65_536))},
		z.Field{Name: "unlink", Schema: z.Optional(z.Bool())},
		label(), batch(), workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		doc, err := k.docOf(a)
		if err != nil {
			return nil, err
		}
		t, err := resolveSpriteTarget(doc, a.Str("id"), int(a.Num("frame")))
		if err != nil {
			return nil, err
		}
		if !a.Has("shapes") && !a.Has("rows") && !a.Has("points") {
			return nil, fmt.Errorf("nothing to paint: pass rows (+ legend), points or shapes")
		}
		before, err := t.layerGrid()
		if err != nil {
			return nil, err
		}
		g := &pixelGrid{before.w, before.h, before.bpp, append([]byte(nil), before.px...)}
		color := func(v any, where string) ([]byte, error) {
			c, err := t.colorValue(doc, v)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", where, err)
			}
			return c, nil
		}
		for i, raw := range a.Arr("shapes") {
			s := raw.(*jsonv.Object)
			where := fmt.Sprintf("shapes[%d] (%s)", i, s.Str("type"))
			if s.Str("type") == "clear" {
				if t.transparent == nil {
					return nil, fmt.Errorf("%s: sprite %q has no transparent index", where, t.sprite.Str("id"))
				}
				x, y, w, h := 0, 0, g.w, g.h
				if s.Has("w") || s.Has("h") || s.Has("x") || s.Has("y") {
					x, y, w, h = int(s.Num("x")), int(s.Num("y")), int(s.Num("w")), int(s.Num("h"))
					if !s.Has("w") || !s.Has("h") {
						return nil, fmt.Errorf("%s: a clear with a region needs x, y, w and h", where)
					}
				}
				drawRect(g, x, y, w, h, true, t.transparent)
				continue
			}
			v, hasColor := s.Get("color")
			if !hasColor {
				return nil, fmt.Errorf("%s needs a color", where)
			}
			c, err := color(v, where)
			if err != nil {
				return nil, err
			}
			need := map[string][]string{"line": {"x", "y", "x2", "y2"}, "rect": {"x", "y", "w", "h"}, "ellipse": {"x", "y", "w", "h"}, "fill": {"x", "y"}}[s.Str("type")]
			for _, key := range need {
				if !s.Has(key) {
					return nil, fmt.Errorf("%s needs %s", where, strings.Join(need, ", "))
				}
			}
			x, y := int(s.Num("x")), int(s.Num("y"))
			switch s.Str("type") {
			case "line":
				drawLine(g, x, y, int(s.Num("x2")), int(s.Num("y2")), c)
			case "rect":
				drawRect(g, x, y, int(s.Num("w")), int(s.Num("h")), s.Bool("filled"), c)
			case "ellipse":
				drawEllipse(g, x, y, int(s.Num("w")), int(s.Num("h")), s.Bool("filled"), c)
			case "fill":
				floodFill(g, x, y, c)
			}
		}
		if a.Has("rows") {
			legend := a.Obj("legend")
			ox, oy := int(a.Num("x")), int(a.Num("y"))
			cache := map[rune][]byte{}
			for r, row := range a.Strings("rows") {
				col := 0
				for _, ch := range row {
					x, y := ox+col, oy+r
					col++
					if ch == ' ' {
						continue
					}
					if x >= g.w || y >= g.h {
						return nil, fmt.Errorf("rows[%d] column %d is outside the %d×%d grid (origin %d,%d)", r, col-1, g.w, g.h, ox, oy)
					}
					c, ok := cache[ch]
					if !ok {
						var v any
						if legend != nil {
							v, ok = legend.Get(string(ch))
						}
						if !ok {
							if ch != '.' {
								return nil, fmt.Errorf("rows[%d] column %d: symbol %q is not in the legend", r, col-1, string(ch))
							}
							v = "."
						}
						var err error
						if c, err = color(v, fmt.Sprintf("legend %q", string(ch))); err != nil {
							return nil, err
						}
						cache[ch] = c
					}
					g.set(x, y, c)
				}
			}
		}
		for i, raw := range a.Arr("points") {
			p := raw.([]any)
			x, y := int(p[0].(float64)), int(p[1].(float64))
			if x >= g.w || y >= g.h {
				return nil, fmt.Errorf("points[%d] (%d,%d) is outside the %d×%d grid", i, x, y, g.w, g.h)
			}
			c, err := color(p[2], fmt.Sprintf("points[%d]", i))
			if err != nil {
				return nil, err
			}
			g.set(x, y, c)
		}
		op, sum := paintOpFor(t, before, g, a.Bool("unlink"))
		if op == nil {
			out := jsonv.NewObject("layerId", t.layer.Str("id"), "frame", float64(t.frame), "changed", 0.0)
			return jsonv.NewObject("content", []any{jsonv.NewObject("type", "text", "text", "nothing changed: every pixel already had that value")}, "structuredContent", out), nil
		}
		_, head, err := k.applyHere(a, []any{op}, spriteArgLabel(a, "paint pixels"))
		if err != nil {
			return nil, err
		}
		out := jsonv.NewObject(
			"version", float64(head.Version),
			"layerId", t.layer.Str("id"), "spriteId", t.sprite.Str("id"), "frame", float64(t.frame),
			"changed", float64(sum.changed),
			"box", jsonv.NewObject("x", float64(sum.box[0]), "y", float64(sum.box[1]), "w", float64(sum.box[2]), "h", float64(sum.box[3])),
		)
		k.stamp(out, head)
		return jsonResult(out), nil
	})

	k.add("get_pixels", z.Object(
		z.Field{Name: "id", Schema: z.String().Min(1)},
		z.Field{Name: "frame", Schema: z.Default(z.Int().Min(0).Max(core.SpriteMaxFrames-1), 0.0)},
		z.Field{Name: "region", Schema: z.Optional(z.Object(
			z.Field{Name: "x", Schema: z.Int().Min(0).Max(core.SpriteMaxGrid - 1)},
			z.Field{Name: "y", Schema: z.Int().Min(0).Max(core.SpriteMaxGrid - 1)},
			z.Field{Name: "w", Schema: z.Int().Min(1).Max(core.SpriteMaxGrid)},
			z.Field{Name: "h", Schema: z.Int().Min(1).Max(core.SpriteMaxGrid)},
		))},
		z.Field{Name: "format", Schema: z.Default(z.Enum("rows", "png"), "rows")},
		z.Field{Name: "scale", Schema: z.Default(z.Int().Min(1).Max(32), 1.0)},
		workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		doc, err := k.docOf(a)
		if err != nil {
			return nil, err
		}
		frame := int(a.Num("frame"))
		t, err := resolveSpriteTarget(doc, a.Str("id"), frame)
		if err != nil {
			return nil, err
		}
		composite := core.GetNode(doc, a.Str("id")).Str("type") == "sprite"
		W, H := t.gridSize()
		x, y, w, h := 0, 0, W, H
		if r := a.Obj("region"); r != nil {
			x, y, w, h = int(r.Num("x")), int(r.Num("y")), int(r.Num("w")), int(r.Num("h"))
			if x+w > W || y+h > H {
				return nil, fmt.Errorf("region %d,%d %d×%d reaches past the %d×%d grid", x, y, w, h, W, H)
			}
		}
		var g *pixelGrid
		if composite {
			r, err := core.SpriteRaster(doc, t.sprite.Str("id"), float64(frame))
			if err != nil {
				return nil, err
			}
			g = &pixelGrid{r.Width, r.Height, 4, r.Data}
		} else if g, err = t.layerGrid(); err != nil {
			return nil, err
		}
		source := "layer " + t.layer.Str("id")
		if composite {
			source = "composite of " + t.sprite.Str("id")
		}
		sc := jsonv.NewObject("id", a.Str("id"), "frame", float64(frame), "x", float64(x), "y", float64(y), "w", float64(w), "h", float64(h))
		if a.Str("format") == "png" {
			rgba := layerRGBA(doc, t, g)
			s := int(a.Num("scale"))
			out := make([]byte, w*s*h*s*4)
			for yy := range h * s {
				for xx := range w * s {
					copy(out[(yy*w*s+xx)*4:], rgba[((y+yy/s)*g.w+x+xx/s)*4:((y+yy/s)*g.w+x+xx/s)*4+4])
				}
			}
			sc.Set("scale", float64(s))
			return jsonv.NewObject("content", []any{
				jsonv.NewObject("type", "image", "data", base64.StdEncoding.EncodeToString(core.EncodePNG(w*s, h*s, out)), "mimeType", "image/png"),
				jsonv.NewObject("type", "text", "text", fmt.Sprintf("%s, frame %d, region %d,%d %d×%d, scale %d", source, frame, x, y, w, h, s)),
			}, "structuredContent", sc), nil
		}
		if w > pixelRowsCap || h > pixelRowsCap {
			return nil, fmt.Errorf("rows cover up to %d×%d pixels; pass a region or format \"png\"", pixelRowsCap, pixelRowsCap)
		}
		var read pixelRead
		if !composite && t.bpp == 1 {
			read, err = readIndexedRows(t, doc, g, x, y, w, h)
		} else {
			read, err = readColorRows(g, x, y, w, h)
		}
		if err != nil {
			return nil, err
		}
		sc.Set("rows", jsonv.FromGo(read.rows))
		sc.Set("legend", read.legend)
		var b strings.Builder
		fmt.Fprintf(&b, "%s, frame %d, region %d,%d %d×%d\n", source, frame, x, y, w, h)
		b.WriteString(strings.Join(read.rows, "\n"))
		b.WriteString("\nlegend: ")
		parts := make([]string, 0, read.legend.Len())
		for _, key := range read.legend.Keys() {
			v, _ := read.legend.Get(key)
			switch e := v.(type) {
			case *jsonv.Object:
				parts = append(parts, fmt.Sprintf("%s=%s (%s)", key, jsonv.FormatNumber(e.Num("index")), e.Str("color")))
			default:
				parts = append(parts, fmt.Sprintf("%s=%v", key, e))
			}
		}
		b.WriteString(strings.Join(parts, ", "))
		return jsonv.NewObject("content", []any{jsonv.NewObject("type", "text", "text", b.String())}, "structuredContent", sc), nil
	})
}

func layerRGBA(doc *core.Document, t spriteTarget, g *pixelGrid) []byte {
	if g.bpp == 4 {
		return g.px
	}
	pal := core.PaletteRGBA(doc, t.sprite)
	out := make([]byte, g.w*g.h*4)
	for i, v := range g.px {
		if t.transparent != nil && v == t.transparent[0] || int(v) >= len(pal) || pal[v] == nil {
			continue
		}
		for k := range 4 {
			out[i*4+k] = byte(pal[v][k])
		}
	}
	return out
}
