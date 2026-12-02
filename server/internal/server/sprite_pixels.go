package server

import (
	"fmt"
	"slices"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const (
	legendAlphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
	pixelRowsCap   = 128
)

type pixelGrid struct {
	w, h, bpp int
	px        []byte
}

func (g *pixelGrid) at(x, y int) []byte {
	o := (y*g.w + x) * g.bpp
	return g.px[o : o+g.bpp]
}

func (g *pixelGrid) set(x, y int, v []byte) {
	if x < 0 || y < 0 || x >= g.w || y >= g.h {
		return
	}
	copy(g.px[(y*g.w+x)*g.bpp:], v)
}

type spriteTarget struct {
	sprite, layer *core.Node
	frame         int
	bpp           int
	transparent   []byte
}

func resolveSpriteTarget(doc *core.Document, id string, frame int) (spriteTarget, error) {
	n := core.GetNode(doc, id)
	if n == nil {
		return spriteTarget{}, fmt.Errorf("node %q not found", id)
	}
	t := spriteTarget{frame: frame}
	switch n.Str("type") {
	case "sprite_layer":
		t.layer = n
		pid, _ := n.Get("parentId")
		s, _ := pid.(string)
		t.sprite = core.GetNode(doc, s)
	case "sprite":
		t.sprite = n
		kids := n.Strings("children")
		if len(kids) == 0 {
			return spriteTarget{}, fmt.Errorf("sprite %q has no layers", id)
		}
		t.layer = core.GetNode(doc, kids[len(kids)-1])
	default:
		return spriteTarget{}, fmt.Errorf("%q is a %s; pass a sprite or a sprite_layer id", id, n.Str("type"))
	}
	if t.sprite == nil || t.layer == nil {
		return spriteTarget{}, fmt.Errorf("%q is not inside a sprite", id)
	}
	if frames := len(t.sprite.Arr("frames")); frame >= frames {
		return spriteTarget{}, fmt.Errorf("frame %d does not exist; sprite %q has %d frame(s)", frame, t.sprite.Str("id"), frames)
	}
	t.bpp = core.SpriteBytesPerPixel(t.sprite)
	if t.bpp == 4 {
		t.transparent = []byte{0, 0, 0, 0}
	} else if v, ok := t.sprite.Get("transparentIndex"); ok && v != nil {
		t.transparent = []byte{byte(v.(float64))}
	}
	return t, nil
}

func (t spriteTarget) gridSize() (int, int) {
	return int(t.sprite.Num("gridWidth")), int(t.sprite.Num("gridHeight"))
}

func (t spriteTarget) layerGrid() (*pixelGrid, error) {
	W, H := t.gridSize()
	g := &pixelGrid{W, H, t.bpp, make([]byte, W*H*t.bpp)}
	fill := t.transparent
	if fill == nil {
		fill = make([]byte, t.bpp)
	}
	for i := range W * H {
		copy(g.px[i*t.bpp:], fill)
	}
	cel := core.CelFor(t.layer, t.frame)
	if cel == nil || !cel.Has("data") {
		return g, nil
	}
	px, msg := core.DecodeCel(cel, t.bpp)
	if msg != "" {
		return nil, fmt.Errorf("cel %d of %q: %s", t.frame, t.layer.Str("id"), msg)
	}
	cx, cy, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
	for y := range ch {
		for x := range cw {
			if cx+x < W && cy+y < H {
				g.set(cx+x, cy+y, px[(y*cw+x)*t.bpp:(y*cw+x+1)*t.bpp])
			}
		}
	}
	return g, nil
}

func hexColor(c []int) string {
	if c[3] == 255 {
		return fmt.Sprintf("#%02x%02x%02x", c[0], c[1], c[2])
	}
	return fmt.Sprintf("#%02x%02x%02x%02x", c[0], c[1], c[2], c[3])
}

func (t spriteTarget) colorValue(doc *core.Document, v any) ([]byte, error) {
	switch c := v.(type) {
	case float64:
		if t.bpp == 4 {
			return nil, fmt.Errorf("sprite %q is rgba: use a color like \"#ff0000\", not a palette index", t.sprite.Str("id"))
		}
		if int(c) >= len(t.sprite.Arr("palette")) {
			return nil, fmt.Errorf("palette index %d does not exist; the palette has %d color(s)", int(c), len(t.sprite.Arr("palette")))
		}
		return []byte{byte(c)}, nil
	case string:
		if c == "." || c == "transparent" {
			if t.transparent == nil {
				return nil, fmt.Errorf("sprite %q has no transparent index (transparentIndex is null)", t.sprite.Str("id"))
			}
			return t.transparent, nil
		}
		if t.bpp == 1 {
			for i, e := range t.sprite.Arr("palette") {
				if o, ok := e.(*jsonv.Object); ok && strings.EqualFold(o.Str("color"), c) {
					return []byte{byte(i)}, nil
				}
			}
			parsed, ok := core.ParseColor(c)
			if ok {
				want := []int{rgbaByte(parsed.R), rgbaByte(parsed.G), rgbaByte(parsed.B), rgbaByte(parsed.A * 255)}
				for i, p := range core.PaletteRGBA(doc, t.sprite) {
					if p != nil && slices.Equal(p, want) {
						return []byte{byte(i)}, nil
					}
				}
			}
			return nil, fmt.Errorf("color %q is not in the palette of %q (%s); add it with set_palette or use an index", c, t.sprite.Str("id"), paletteSummary(doc, t.sprite))
		}
		parsed, ok := core.ParseColor(c)
		if !ok {
			return nil, fmt.Errorf("%q is not a color: use \"#rrggbb\" or \"#rrggbbaa\"", c)
		}
		return []byte{byte(rgbaByte(parsed.R)), byte(rgbaByte(parsed.G)), byte(rgbaByte(parsed.B)), byte(rgbaByte(parsed.A * 255))}, nil
	}
	return nil, fmt.Errorf("a color is a palette index or a \"#rrggbb\" string")
}

func rgbaByte(v float64) int {
	return int(min(255, max(0, jsonv.Round(v))))
}

func paletteSummary(doc *core.Document, sprite *core.Node) string {
	pal := sprite.Arr("palette")
	rgba := core.PaletteRGBA(doc, sprite)
	parts := make([]string, 0, len(pal))
	for i, e := range pal {
		o, _ := e.(*jsonv.Object)
		if o == nil {
			continue
		}
		s := fmt.Sprintf("%d=%s", i, o.Str("color"))
		if strings.HasPrefix(o.Str("color"), "$") && rgba[i] != nil {
			s += "→" + hexColor(rgba[i])
		}
		parts = append(parts, s)
		if len(parts) == 24 && len(pal) > 24 {
			parts = append(parts, fmt.Sprintf("… %d more", len(pal)-24))
			break
		}
	}
	return "palette: " + strings.Join(parts, ", ")
}

func drawLine(g *pixelGrid, x0, y0, x1, y1 int, v []byte) {
	dx, dy := iabs(x1-x0), -iabs(y1-y0)
	sx, sy := sign(x1-x0), sign(y1-y0)
	e := dx + dy
	for {
		g.set(x0, y0, v)
		if x0 == x1 && y0 == y1 {
			return
		}
		e2 := 2 * e
		if e2 >= dy {
			e += dy
			x0 += sx
		}
		if e2 <= dx {
			e += dx
			y0 += sy
		}
	}
}

func drawRect(g *pixelGrid, x, y, w, h int, fill bool, v []byte) {
	for yy := y; yy < y+h; yy++ {
		for xx := x; xx < x+w; xx++ {
			if fill || yy == y || yy == y+h-1 || xx == x || xx == x+w-1 {
				g.set(xx, yy, v)
			}
		}
	}
}

func drawEllipse(g *pixelGrid, x, y, w, h int, fill bool, v []byte) {
	inside := func(px, py int) bool {
		cx, cy := float64(x)+float64(w)/2, float64(y)+float64(h)/2
		dx := (float64(px) + 0.5 - cx) / (float64(w) / 2)
		dy := (float64(py) + 0.5 - cy) / (float64(h) / 2)
		return dx*dx+dy*dy <= 1
	}
	for py := y; py < y+h; py++ {
		for px := x; px < x+w; px++ {
			if !inside(px, py) {
				continue
			}
			if fill || !inside(px-1, py) || !inside(px+1, py) || !inside(px, py-1) || !inside(px, py+1) {
				g.set(px, py, v)
			}
		}
	}
}

func floodFill(g *pixelGrid, x, y int, v []byte) {
	if x < 0 || y < 0 || x >= g.w || y >= g.h {
		return
	}
	target := slices.Clone(g.at(x, y))
	if slices.Equal(target, v) {
		return
	}
	stack := [][2]int{{x, y}}
	for len(stack) > 0 {
		p := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if p[0] < 0 || p[1] < 0 || p[0] >= g.w || p[1] >= g.h || !slices.Equal(g.at(p[0], p[1]), target) {
			continue
		}
		g.set(p[0], p[1], v)
		stack = append(stack, [2]int{p[0] + 1, p[1]}, [2]int{p[0] - 1, p[1]}, [2]int{p[0], p[1] + 1}, [2]int{p[0], p[1] - 1})
	}
}

func iabs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func sign(v int) int {
	switch {
	case v > 0:
		return 1
	case v < 0:
		return -1
	}
	return 0
}

type paintSummary struct {
	changed int
	box     [4]int
}

func paintOpFor(t spriteTarget, before, after *pixelGrid, unlink bool) (*jsonv.Object, paintSummary) {
	x0, y0, x1, y1 := after.w, after.h, -1, -1
	n := 0
	for y := range after.h {
		for x := range after.w {
			if !slices.Equal(before.at(x, y), after.at(x, y)) {
				n++
				x0, y0, x1, y1 = min(x0, x), min(y0, y), max(x1, x), max(y1, y)
			}
		}
	}
	if n == 0 {
		return nil, paintSummary{}
	}
	w, h := x1-x0+1, y1-y0+1
	px := make([]byte, 0, w*h*t.bpp)
	for y := y0; y <= y1; y++ {
		px = append(px, after.px[(y*after.w+x0)*t.bpp:(y*after.w+x1+1)*t.bpp]...)
	}
	op := jsonv.NewObject("op", "paint", "id", t.layer.Str("id"), "frame", float64(t.frame),
		"rect", jsonv.NewObject("x", float64(x0), "y", float64(y0), "w", float64(w), "h", float64(h), "data", core.EncodeCel(px, t.bpp)))
	if unlink {
		op.Set("unlink", true)
	}
	return op, paintSummary{n, [4]int{x0, y0, w, h}}
}

type pixelRead struct {
	rows   []string
	legend *jsonv.Object
}

func gridRows(g *pixelGrid, x, y, w, h int, symbol func([]byte) (string, error)) ([]string, error) {
	rows := make([]string, h)
	var b strings.Builder
	for yy := range h {
		b.Reset()
		for xx := range w {
			s, err := symbol(g.at(x+xx, y+yy))
			if err != nil {
				return nil, err
			}
			b.WriteString(s)
		}
		rows[yy] = b.String()
	}
	return rows, nil
}

func readIndexedRows(t spriteTarget, doc *core.Document, g *pixelGrid, x, y, w, h int) (pixelRead, error) {
	legend := jsonv.NewObject()
	pal := t.sprite.Arr("palette")
	used := map[byte]bool{}
	rows, err := gridRows(g, x, y, w, h, func(v []byte) (string, error) {
		if t.transparent != nil && v[0] == t.transparent[0] {
			return ".", nil
		}
		if int(v[0]) >= len(legendAlphabet) {
			return "", fmt.Errorf("palette index %d has no row symbol (rows cover indexes 0–61); read it as png", v[0])
		}
		used[v[0]] = true
		return string(legendAlphabet[v[0]]), nil
	})
	if err != nil {
		return pixelRead{}, err
	}
	if t.transparent != nil {
		legend.Set(".", "transparent")
	}
	for i := range min(len(pal), len(legendAlphabet)) {
		if !used[byte(i)] {
			continue
		}
		o, _ := pal[i].(*jsonv.Object)
		color := ""
		if o != nil {
			color = o.Str("color")
		}
		legend.Set(string(legendAlphabet[i]), jsonv.NewObject("index", float64(i), "color", color))
	}
	return pixelRead{rows, legend}, nil
}

func readColorRows(g *pixelGrid, x, y, w, h int) (pixelRead, error) {
	legend := jsonv.NewObject()
	symbols := map[string]string{}
	rows, err := gridRows(g, x, y, w, h, func(v []byte) (string, error) {
		if v[3] == 0 {
			if !legend.Has(".") {
				legend.Set(".", "transparent")
			}
			return ".", nil
		}
		hex := hexColor([]int{int(v[0]), int(v[1]), int(v[2]), int(v[3])})
		if s, ok := symbols[hex]; ok {
			return s, nil
		}
		if len(symbols) == len(legendAlphabet) {
			return "", fmt.Errorf("the region has more than %d colors; read it as png or a smaller region", len(legendAlphabet))
		}
		s := string(legendAlphabet[len(symbols)])
		symbols[hex] = s
		legend.Set(s, hex)
		return s, nil
	})
	return pixelRead{rows, legend}, err
}
