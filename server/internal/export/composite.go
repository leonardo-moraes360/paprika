package export

import (
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/srwiley/oksvg"
	"github.com/srwiley/rasterx"
)

type svgNode struct {
	name     string
	attrs    []xml.Attr
	children []*svgNode
	text     string
}

func (n *svgNode) attr(name string) string {
	for _, a := range n.attrs {
		if a.Name.Local == name && (a.Name.Space == "" || a.Name.Space == "xmlns" || a.Name.Space == "http://www.w3.org/2000/svg") {
			return a.Value
		}
	}
	return ""
}

func parseSVGTree(s string) (*svgNode, error) {
	dec := xml.NewDecoder(strings.NewReader(s))
	dec.Strict = false
	var stack []*svgNode
	var root *svgNode
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			n := &svgNode{name: t.Name.Local}
			for _, a := range t.Attr {
				if a.Name.Space == "xmlns" || (a.Name.Space == "" && a.Name.Local == "xmlns") {
					continue
				}
				n.attrs = append(n.attrs, xml.Attr{Name: xml.Name{Local: localAttrName(a.Name)}, Value: a.Value})
			}
			if len(stack) > 0 {
				p := stack[len(stack)-1]
				p.children = append(p.children, n)
			} else {
				root = n
			}
			stack = append(stack, n)
		case xml.EndElement:
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
		case xml.CharData:
			if len(stack) > 0 {
				stack[len(stack)-1].text += string(t)
			}
		}
	}
	if root == nil {
		return nil, fmt.Errorf("empty SVG")
	}
	return root, nil
}

func localAttrName(n xml.Name) string {
	switch n.Space {
	case "", "http://www.w3.org/2000/svg":
		return n.Local
	case "http://www.w3.org/XML/1998/namespace":
		return "xml:" + n.Local
	case "http://www.w3.org/1999/xlink":
		return "xlink:" + n.Local
	}
	return n.Local
}

func (n *svgNode) write(b *strings.Builder, skip func(*svgNode) bool) {
	b.WriteByte('<')
	b.WriteString(n.name)
	for _, a := range n.attrs {
		b.WriteByte(' ')
		b.WriteString(a.Name.Local)
		b.WriteString(`="`)
		_ = xml.EscapeText(writerOf(b), []byte(a.Value))
		b.WriteByte('"')
	}
	if len(n.children) == 0 && strings.TrimSpace(n.text) == "" {
		b.WriteString("/>")
		return
	}
	b.WriteByte('>')
	if n.text != "" {
		_ = xml.EscapeText(writerOf(b), []byte(n.text))
	}
	for _, c := range n.children {
		if skip != nil && skip(c) {
			continue
		}
		c.write(b, skip)
	}
	b.WriteString("</")
	b.WriteString(n.name)
	b.WriteByte('>')
}

func (n *svgNode) writeScaled(b *strings.Builder, k float64, widthSet bool) {
	if t := n.attr("transform"); t != "" {
		k *= parseTransform(t).scale()
	}
	b.WriteByte('<')
	b.WriteString(n.name)
	for _, a := range n.attrs {
		v := a.Value
		switch a.Name.Local {
		case "stroke-width", "stroke-dashoffset":
			v = scaleNumbers(v, k)
		case "stroke-dasharray":
			if v != "none" {
				v = scaleNumbers(v, k)
			}
		}
		fmt.Fprintf(b, ` %s="`, a.Name.Local)
		_ = xml.EscapeText(writerOf(b), []byte(v))
		b.WriteByte('"')
	}
	if n.attr("stroke-width") != "" {
		widthSet = true
	} else if !widthSet && k != 1 && paintElements[n.name] {
		fmt.Fprintf(b, ` stroke-width="%s"`, strconv.FormatFloat(k, 'f', -1, 64))
	}
	if len(n.children) == 0 && strings.TrimSpace(n.text) == "" {
		b.WriteString("/>")
		return
	}
	b.WriteByte('>')
	if n.text != "" {
		_ = xml.EscapeText(writerOf(b), []byte(n.text))
	}
	for _, c := range n.children {
		if skipNonPaint(c) {
			continue
		}
		c.writeScaled(b, k, widthSet)
	}
	fmt.Fprintf(b, "</%s>", n.name)
}

func scaleNumbers(v string, k float64) string {
	return numberRe.ReplaceAllStringFunc(v, func(num string) string {
		f, err := strconv.ParseFloat(num, 64)
		if err != nil {
			return num
		}
		return strconv.FormatFloat(f*k, 'f', -1, 64)
	})
}

type builderWriter struct{ b *strings.Builder }

func (w builderWriter) Write(p []byte) (int, error) { return w.b.Write(p) }

func writerOf(b *strings.Builder) io.Writer { return builderWriter{b} }

type matrix [6]float64

var identity = matrix{1, 0, 0, 1, 0, 0}

func (m matrix) mul(o matrix) matrix {
	return matrix{
		m[0]*o[0] + m[2]*o[1],
		m[1]*o[0] + m[3]*o[1],
		m[0]*o[2] + m[2]*o[3],
		m[1]*o[2] + m[3]*o[3],
		m[0]*o[4] + m[2]*o[5] + m[4],
		m[1]*o[4] + m[3]*o[5] + m[5],
	}
}

func (m matrix) scale() float64 { return math.Sqrt(math.Abs(m[0]*m[3] - m[1]*m[2])) }

var transformFn = regexp.MustCompile(`(matrix|translate|scale|rotate)\s*\(([^)]*)\)`)
var numberRe = regexp.MustCompile(`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`)

func parseTransform(s string) matrix {
	m := identity
	for _, f := range transformFn.FindAllStringSubmatch(s, -1) {
		var v []float64
		for _, x := range numberRe.FindAllString(f[2], -1) {
			n, _ := strconv.ParseFloat(x, 64)
			v = append(v, n)
		}
		var t matrix
		switch f[1] {
		case "matrix":
			if len(v) < 6 {
				continue
			}
			t = matrix{v[0], v[1], v[2], v[3], v[4], v[5]}
		case "translate":
			if len(v) == 0 {
				continue
			}
			ty := 0.0
			if len(v) > 1 {
				ty = v[1]
			}
			t = matrix{1, 0, 0, 1, v[0], ty}
		case "scale":
			if len(v) == 0 {
				continue
			}
			sy := v[0]
			if len(v) > 1 {
				sy = v[1]
			}
			t = matrix{v[0], 0, 0, sy, 0, 0}
		case "rotate":
			if len(v) == 0 {
				continue
			}
			a := v[0] * math.Pi / 180
			c, s := math.Cos(a), math.Sin(a)
			t = matrix{c, s, -s, c, 0, 0}
			if len(v) >= 3 {
				t = matrix{1, 0, 0, 1, v[1], v[2]}.mul(t).mul(matrix{1, 0, 0, 1, -v[1], -v[2]})
			}
		}
		m = m.mul(t)
	}
	return m
}

func (m matrix) String() string {
	parts := make([]string, 6)
	for i, v := range m {
		parts[i] = strconv.FormatFloat(v, 'f', -1, 64)
	}
	return "matrix(" + strings.Join(parts, " ") + ")"
}

var paintElements = map[string]bool{"rect": true, "path": true, "ellipse": true, "circle": true, "line": true, "polyline": true, "polygon": true}

type compositor struct {
	w, h      int
	ids       map[string]*svgNode
	paintDefs string
}

func newCompositor(root *svgNode, w, h int) *compositor {
	c := &compositor{w: w, h: h, ids: map[string]*svgNode{}}
	var defs strings.Builder
	var walk func(n *svgNode)
	walk = func(n *svgNode) {
		if id := n.attr("id"); id != "" {
			c.ids[id] = n
			switch n.name {
			case "linearGradient", "radialGradient":
				n.write(&defs, nil)
			}
		}
		for _, ch := range n.children {
			walk(ch)
		}
	}
	walk(root)
	c.paintDefs = defs.String()
	return c
}

func (n *svgNode) effects() bool {
	if n.attr("clip-path") != "" || n.attr("filter") != "" {
		return true
	}
	if o := n.attr("opacity"); o != "" {
		if v, err := strconv.ParseFloat(o, 64); err == nil && v < 1 {
			return true
		}
	}
	return false
}

func (n *svgNode) treeHasEffects() bool {
	if n.effects() {
		return true
	}
	for _, c := range n.children {
		if c.treeHasEffects() {
			return true
		}
	}
	return false
}

func skipNonPaint(n *svgNode) bool {
	switch n.name {
	case "defs", "clipPath", "filter", "linearGradient", "radialGradient", "text", "title", "desc", "image", "mask", "pattern", "symbol":
		return true
	}
	return false
}

func (c *compositor) drawPlain(dst *image.RGBA, nodes []*svgNode, m matrix) {
	if len(nodes) == 0 {
		return
	}
	var b strings.Builder
	w, h := dst.Bounds().Dx(), dst.Bounds().Dy()
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d"><defs>%s</defs><g transform="%s">`, w, h, w, h, c.paintDefs, m)
	for _, n := range nodes {
		n.writeScaled(&b, m.scale(), false)
	}
	b.WriteString("</g></svg>")
	icon, err := oksvg.ReadIconStream(strings.NewReader(b.String()), oksvg.IgnoreErrorMode)
	if err != nil {
		return
	}
	icon.SetTarget(0, 0, float64(w), float64(h))
	scanner := rasterx.NewScannerGV(w, h, dst, dst.Bounds())
	icon.Draw(rasterx.NewDasher(w, h, scanner), 1)
}

func (c *compositor) renderChildren(dst *image.RGBA, children []*svgNode, m matrix) {
	var plain []*svgNode
	flush := func() {
		c.drawPlain(dst, plain, m)
		plain = nil
	}
	for _, ch := range children {
		if skipNonPaint(ch) {
			continue
		}
		if ch.name == "g" || ch.name == "svg" || paintElements[ch.name] {
			if !ch.treeHasEffects() {
				plain = append(plain, ch)
				continue
			}
			flush()
			c.render(dst, ch, m)
		}
	}
	flush()
}

func (c *compositor) render(dst *image.RGBA, n *svgNode, parent matrix) {
	m := parent
	if t := n.attr("transform"); t != "" {
		m = parent.mul(parseTransform(t))
	}
	if !n.effects() {
		if paintElements[n.name] {
			c.drawPlain(dst, []*svgNode{n}, parent)
			return
		}
		c.renderChildren(dst, n.children, m)
		return
	}
	f := c.ref(n.attr("filter"))
	pad := 0
	if f != nil {
		pad = filterPad(f, m.scale(), dst.Bounds())
	}
	shift := matrix{1, 0, 0, 1, float64(pad), float64(pad)}
	parent, m = shift.mul(parent), shift.mul(m)
	layer := image.NewRGBA(image.Rect(0, 0, dst.Bounds().Dx()+pad*2, dst.Bounds().Dy()+pad*2))
	if paintElements[n.name] {
		bare := &svgNode{name: n.name, children: n.children, text: n.text}
		for _, a := range n.attrs {
			switch a.Name.Local {
			case "filter", "clip-path", "opacity":
				continue
			}
			bare.attrs = append(bare.attrs, a)
		}
		c.drawPlain(layer, []*svgNode{bare}, parent)
	} else {
		c.renderChildren(layer, n.children, m)
	}
	if f != nil {
		layer = c.applyFilter(f, layer, m)
	}
	if cp := c.ref(n.attr("clip-path")); cp != nil {
		c.clip(layer, cp, m)
	}
	opacity := 1.0
	if o := n.attr("opacity"); o != "" {
		if v, err := strconv.ParseFloat(o, 64); err == nil {
			opacity = math.Max(0, math.Min(1, v))
		}
	}
	blendOver(dst, layer, pad, opacity)
}

var urlRef = regexp.MustCompile(`url\(\s*#([^)\s]+)\s*\)`)

func (c *compositor) ref(v string) *svgNode {
	if m := urlRef.FindStringSubmatch(v); m != nil {
		return c.ids[m[1]]
	}
	return nil
}

func (c *compositor) clip(layer *image.RGBA, cp *svgNode, m matrix) {
	mask := image.NewRGBA(layer.Bounds())
	var shapes []*svgNode
	for _, ch := range cp.children {
		if !paintElements[ch.name] {
			continue
		}
		white := &svgNode{name: ch.name}
		for _, a := range ch.attrs {
			switch a.Name.Local {
			case "fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "opacity", "filter", "clip-path":
				continue
			}
			white.attrs = append(white.attrs, a)
		}
		white.attrs = append(white.attrs, xml.Attr{Name: xml.Name{Local: "fill"}, Value: "#ffffff"})
		if cr := ch.attr("clip-rule"); cr != "" {
			white.attrs = append(white.attrs, xml.Attr{Name: xml.Name{Local: "fill-rule"}, Value: cr})
		}
		shapes = append(shapes, white)
	}
	cm := m
	if t := cp.attr("transform"); t != "" {
		cm = m.mul(parseTransform(t))
	}
	c.drawPlain(mask, shapes, cm)
	for i := 3; i < len(layer.Pix); i += 4 {
		a := uint32(mask.Pix[i])
		if a == 255 {
			continue
		}
		for k := i - 3; k <= i; k++ {
			layer.Pix[k] = uint8((uint32(layer.Pix[k])*a + 127) / 255)
		}
	}
}

func filterPad(f *svgNode, scale float64, b image.Rectangle) int {
	reach := 0.0
	for _, p := range f.children {
		for _, v := range floats(p.attr("stdDeviation")) {
			reach = math.Max(reach, v*3)
		}
		reach += math.Max(math.Abs(parseFloatAttr(p.attr("dx"))), math.Abs(parseFloatAttr(p.attr("dy"))))
	}
	return int(math.Ceil(math.Min(reach*scale, float64(max(b.Dx(), b.Dy())))))
}

func blendOver(dst, src *image.RGBA, pad int, opacity float64) {
	op := uint32(math.Round(opacity * 255))
	if op == 0 {
		return
	}
	w, h := dst.Bounds().Dx(), dst.Bounds().Dy()
	for y := range h {
		for x := range w {
			i := dst.PixOffset(x, y)
			j := src.PixOffset(x+pad, y+pad)
			sa := uint32(src.Pix[j+3]) * op / 255
			if sa == 0 {
				continue
			}
			inv := 255 - sa
			for k := range 3 {
				s := uint32(src.Pix[j+k]) * op / 255
				dst.Pix[i+k] = uint8(min(255, s+(uint32(dst.Pix[i+k])*inv+127)/255))
			}
			dst.Pix[i+3] = uint8(min(255, sa+(uint32(dst.Pix[i+3])*inv+127)/255))
		}
	}
}

func compositeSVG(dst *image.RGBA, svg string) error {
	root, err := parseSVGTree(svg)
	if err != nil {
		return fmt.Errorf("svg rasterize: %w", err)
	}
	b := dst.Bounds()
	w, h := b.Dx(), b.Dy()
	vb := numberRe.FindAllString(root.attr("viewBox"), -1)
	m := identity
	if len(vb) == 4 {
		x, _ := strconv.ParseFloat(vb[0], 64)
		y, _ := strconv.ParseFloat(vb[1], 64)
		vw, _ := strconv.ParseFloat(vb[2], 64)
		vh, _ := strconv.ParseFloat(vb[3], 64)
		if vw > 0 && vh > 0 {
			m = matrix{float64(w) / vw, 0, 0, float64(h) / vh, -x * float64(w) / vw, -y * float64(h) / vh}
		}
	}
	c := newCompositor(root, w, h)
	c.renderChildren(dst, root.children, m)
	return nil
}

func prepareSVGForLayers(s string) string {
	s = normalizeAlphaColors(s)
	s = flattenNestedSVG(s)
	s = strings.ReplaceAll(s, `fill="transparent"`, `fill="none"`)
	s = expandRoundedRects(s)
	return s
}
