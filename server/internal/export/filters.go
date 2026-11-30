package export

import (
	"image"
	"math"
	"strconv"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

type fbuf struct {
	w, h int
	pix  []float32
}

func newFbuf(w, h int) *fbuf { return &fbuf{w: w, h: h, pix: make([]float32, w*h*4)} }

func fbufFrom(img *image.RGBA) *fbuf {
	b := img.Bounds()
	f := newFbuf(b.Dx(), b.Dy())
	for i, v := range img.Pix {
		f.pix[i] = float32(v) / 255
	}
	return f
}

func (f *fbuf) toRGBA() *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, f.w, f.h))
	for i := 0; i < len(f.pix); i += 4 {
		a := clamp01(f.pix[i+3])
		for k := range 3 {
			img.Pix[i+k] = uint8(math.Round(float64(min(clamp01(f.pix[i+k]), a)) * 255))
		}
		img.Pix[i+3] = uint8(math.Round(float64(a) * 255))
	}
	return img
}

func clamp01(v float32) float32 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func (f *fbuf) clone() *fbuf {
	c := newFbuf(f.w, f.h)
	copy(c.pix, f.pix)
	return c
}

func (f *fbuf) alphaOnly() *fbuf {
	c := newFbuf(f.w, f.h)
	for i := 3; i < len(f.pix); i += 4 {
		c.pix[i] = f.pix[i]
	}
	return c
}

func (f *fbuf) blur(sx, sy float64) *fbuf {
	out := f.clone()
	if sx > 0 {
		for _, r := range boxRadii(sx) {
			boxBlurH(out, r)
		}
	}
	if sy > 0 {
		for _, r := range boxRadii(sy) {
			boxBlurV(out, r)
		}
	}
	return out
}

func boxRadii(sigma float64) [3]int {
	d := int(math.Floor(sigma*3*math.Sqrt(2*math.Pi)/4 + 0.5))
	r := max(0, (d-1)/2)
	if d%2 == 0 {
		return [3]int{max(0, d/2-1), d / 2, d / 2}
	}
	return [3]int{r, r, r}
}

func boxBlurH(f *fbuf, r int) {
	if r <= 0 {
		return
	}
	row := make([]float32, f.w*4)
	n := float32(2*r + 1)
	for y := 0; y < f.h; y++ {
		base := y * f.w * 4
		copy(row, f.pix[base:base+f.w*4])
		for k := range 4 {
			var sum float32
			for x := -r; x <= r; x++ {
				if x >= 0 && x < f.w {
					sum += row[x*4+k]
				}
			}
			for x := 0; x < f.w; x++ {
				f.pix[base+x*4+k] = sum / n
				if out := x - r; out >= 0 {
					sum -= row[out*4+k]
				}
				if in := x + r + 1; in < f.w {
					sum += row[in*4+k]
				}
			}
		}
	}
}

func boxBlurV(f *fbuf, r int) {
	if r <= 0 {
		return
	}
	col := make([]float32, f.h*4)
	n := float32(2*r + 1)
	for x := 0; x < f.w; x++ {
		for y := 0; y < f.h; y++ {
			copy(col[y*4:y*4+4], f.pix[(y*f.w+x)*4:(y*f.w+x)*4+4])
		}
		for k := range 4 {
			var sum float32
			for y := -r; y <= r; y++ {
				if y >= 0 && y < f.h {
					sum += col[y*4+k]
				}
			}
			for y := 0; y < f.h; y++ {
				f.pix[(y*f.w+x)*4+k] = sum / n
				if out := y - r; out >= 0 {
					sum -= col[out*4+k]
				}
				if in := y + r + 1; in < f.h {
					sum += col[in*4+k]
				}
			}
		}
	}
}

func (f *fbuf) offset(dx, dy int) *fbuf {
	out := newFbuf(f.w, f.h)
	for y := 0; y < f.h; y++ {
		sy := y - dy
		if sy < 0 || sy >= f.h {
			continue
		}
		for x := 0; x < f.w; x++ {
			sx := x - dx
			if sx < 0 || sx >= f.w {
				continue
			}
			copy(out.pix[(y*f.w+x)*4:(y*f.w+x)*4+4], f.pix[(sy*f.w+sx)*4:(sy*f.w+sx)*4+4])
		}
	}
	return out
}

func (f *fbuf) morph(r int, dilate bool) *fbuf {
	if r <= 0 {
		return f.clone()
	}
	pick := func(a, b float32) float32 {
		if dilate == (b > a) {
			return b
		}
		return a
	}
	tmp := newFbuf(f.w, f.h)
	for y := 0; y < f.h; y++ {
		for x := 0; x < f.w; x++ {
			for k := range 4 {
				v := f.pix[(y*f.w+x)*4+k]
				for d := -r; d <= r; d++ {
					xx := x + d
					var s float32
					if xx >= 0 && xx < f.w {
						s = f.pix[(y*f.w+xx)*4+k]
					}
					v = pick(v, s)
				}
				tmp.pix[(y*f.w+x)*4+k] = v
			}
		}
	}
	out := newFbuf(f.w, f.h)
	for y := 0; y < f.h; y++ {
		for x := 0; x < f.w; x++ {
			for k := range 4 {
				v := tmp.pix[(y*f.w+x)*4+k]
				for d := -r; d <= r; d++ {
					yy := y + d
					var s float32
					if yy >= 0 && yy < f.h {
						s = tmp.pix[(yy*f.w+x)*4+k]
					}
					v = pick(v, s)
				}
				out.pix[(y*f.w+x)*4+k] = v
			}
		}
	}
	return out
}

func flood(w, h int, c core.RGBA, opacity float64) *fbuf {
	out := newFbuf(w, h)
	a := float32(c.A * opacity)
	r, g, b := float32(c.R/255)*a, float32(c.G/255)*a, float32(c.B/255)*a
	for i := 0; i < len(out.pix); i += 4 {
		out.pix[i], out.pix[i+1], out.pix[i+2], out.pix[i+3] = r, g, b, a
	}
	return out
}

func composite(a, b *fbuf, op string) *fbuf {
	out := newFbuf(a.w, a.h)
	for i := 0; i < len(a.pix); i += 4 {
		aa, ba := a.pix[i+3], b.pix[i+3]
		var fa, fb float32
		switch op {
		case "in":
			fa, fb = ba, 0
		case "out":
			fa, fb = 1-ba, 0
		case "atop":
			fa, fb = ba, 1-aa
		case "xor":
			fa, fb = 1-ba, 1-aa
		default:
			fa, fb = 1, 1-aa
		}
		for k := range 4 {
			out.pix[i+k] = a.pix[i+k]*fa + b.pix[i+k]*fb
		}
	}
	return out
}

func merge(layers []*fbuf, w, h int) *fbuf {
	out := newFbuf(w, h)
	for _, l := range layers {
		out = composite(l, out, "over")
	}
	return out
}

func (f *fbuf) colorMatrix(m [20]float64) *fbuf {
	out := newFbuf(f.w, f.h)
	for i := 0; i < len(f.pix); i += 4 {
		a := float64(f.pix[i+3])
		var r, g, b float64
		if a > 0 {
			r, g, b = float64(f.pix[i])/a, float64(f.pix[i+1])/a, float64(f.pix[i+2])/a
		}
		nr := m[0]*r + m[1]*g + m[2]*b + m[3]*a + m[4]
		ng := m[5]*r + m[6]*g + m[7]*b + m[8]*a + m[9]
		nb := m[10]*r + m[11]*g + m[12]*b + m[13]*a + m[14]
		na := clamp01(float32(m[15]*r + m[16]*g + m[17]*b + m[18]*a + m[19]))
		out.pix[i] = clamp01(float32(nr)) * na
		out.pix[i+1] = clamp01(float32(ng)) * na
		out.pix[i+2] = clamp01(float32(nb)) * na
		out.pix[i+3] = na
	}
	return out
}

func saturateMatrix(s float64) [20]float64 {
	return [20]float64{
		0.213 + 0.787*s, 0.715 - 0.715*s, 0.072 - 0.072*s, 0, 0,
		0.213 - 0.213*s, 0.715 + 0.285*s, 0.072 - 0.072*s, 0, 0,
		0.213 - 0.213*s, 0.715 - 0.715*s, 0.072 + 0.928*s, 0, 0,
		0, 0, 0, 1, 0,
	}
}

func hueRotateMatrix(deg float64) [20]float64 {
	a := deg * math.Pi / 180
	c, s := math.Cos(a), math.Sin(a)
	return [20]float64{
		0.213 + c*0.787 - s*0.213, 0.715 - c*0.715 - s*0.715, 0.072 - c*0.072 + s*0.928, 0, 0,
		0.213 - c*0.213 + s*0.143, 0.715 + c*0.285 + s*0.140, 0.072 - c*0.072 - s*0.283, 0, 0,
		0.213 - c*0.213 - s*0.787, 0.715 - c*0.715 + s*0.715, 0.072 + c*0.928 + s*0.072, 0, 0,
		0, 0, 0, 1, 0,
	}
}

type transferFn struct {
	kind             string
	slope, intercept float64
	table            []float64
	amplitude, expo  float64
	offset           float64
}

func (t transferFn) apply(v float64) float64 {
	switch t.kind {
	case "linear":
		return t.slope*v + t.intercept
	case "table":
		n := len(t.table)
		if n == 0 {
			return v
		}
		if n == 1 {
			return t.table[0]
		}
		k := int(math.Min(float64(n-2), math.Floor(v*float64(n-1))))
		return t.table[k] + (v*float64(n-1)-float64(k))*(t.table[k+1]-t.table[k])
	case "discrete":
		n := len(t.table)
		if n == 0 {
			return v
		}
		return t.table[int(math.Min(float64(n-1), math.Floor(v*float64(n))))]
	case "gamma":
		return t.amplitude*math.Pow(v, t.expo) + t.offset
	}
	return v
}

func (f *fbuf) transfer(fns [4]transferFn) *fbuf {
	out := newFbuf(f.w, f.h)
	for i := 0; i < len(f.pix); i += 4 {
		a := float64(f.pix[i+3])
		c := [4]float64{}
		if a > 0 {
			c[0], c[1], c[2] = float64(f.pix[i])/a, float64(f.pix[i+1])/a, float64(f.pix[i+2])/a
		}
		c[3] = a
		for k := range 4 {
			c[k] = math.Max(0, math.Min(1, fns[k].apply(c[k])))
		}
		na := float32(c[3])
		out.pix[i], out.pix[i+1], out.pix[i+2], out.pix[i+3] = float32(c[0])*na, float32(c[1])*na, float32(c[2])*na, na
	}
	return out
}

func floats(s string) []float64 {
	var out []float64
	for _, x := range numberRe.FindAllString(s, -1) {
		v, _ := strconv.ParseFloat(x, 64)
		out = append(out, v)
	}
	return out
}

func attrFloat(n *svgNode, name string, def float64) float64 {
	if v := n.attr(name); v != "" {
		if f, err := strconv.ParseFloat(strings.TrimSpace(v), 64); err == nil {
			return f
		}
	}
	return def
}

func floodOf(n *svgNode, colorAttr, opacityAttr string) (core.RGBA, float64) {
	c, ok := core.ParseColor(strings.TrimSpace(n.attr(colorAttr)))
	if !ok {
		c = core.RGBA{A: 1}
	}
	return c, attrFloat(n, opacityAttr, 1)
}

func (c *compositor) applyFilter(filter *svgNode, layer *image.RGBA, m matrix) *image.RGBA {
	s := m.scale()
	src := fbufFrom(layer)
	results := map[string]*fbuf{}
	last := src
	input := func(name string) *fbuf {
		switch name {
		case "", "SourceGraphic":
			if name == "" {
				return last
			}
			return src
		case "SourceAlpha":
			return src.alphaOnly()
		}
		if r, ok := results[name]; ok {
			return r
		}
		return last
	}
	px := func(v float64) float64 { return v * s }
	for _, p := range filter.children {
		var out *fbuf
		in := input(p.attr("in"))
		switch p.name {
		case "feGaussianBlur":
			sd := floats(p.attr("stdDeviation"))
			sx, sy := 0.0, 0.0
			if len(sd) > 0 {
				sx, sy = sd[0], sd[0]
			}
			if len(sd) > 1 {
				sy = sd[1]
			}
			out = in.blur(px(sx), px(sy))
		case "feOffset":
			out = in.offset(int(math.Round(px(attrFloat(p, "dx", 0)))), int(math.Round(px(attrFloat(p, "dy", 0)))))
		case "feFlood":
			col, op := floodOf(p, "flood-color", "flood-opacity")
			out = flood(src.w, src.h, col, op)
		case "feDropShadow":
			sd := attrFloat(p, "stdDeviation", 2)
			col, op := floodOf(p, "flood-color", "flood-opacity")
			shadow := in.alphaOnly().blur(px(sd), px(sd)).offset(int(math.Round(px(attrFloat(p, "dx", 2)))), int(math.Round(px(attrFloat(p, "dy", 2)))))
			shadow = composite(flood(src.w, src.h, col, op), shadow, "in")
			out = composite(in, shadow, "over")
		case "feComposite":
			out = composite(in, input(p.attr("in2")), p.attr("operator"))
		case "feMerge":
			var layers []*fbuf
			for _, mn := range p.children {
				if mn.name == "feMergeNode" {
					layers = append(layers, input(mn.attr("in")))
				}
			}
			out = merge(layers, src.w, src.h)
		case "feMorphology":
			r := floats(p.attr("radius"))
			rad := 0.0
			if len(r) > 0 {
				rad = r[0]
			}
			out = in.morph(int(math.Round(px(rad))), p.attr("operator") == "dilate")
		case "feColorMatrix":
			vals := floats(p.attr("values"))
			switch p.attr("type") {
			case "saturate":
				v := 1.0
				if len(vals) > 0 {
					v = vals[0]
				}
				out = in.colorMatrix(saturateMatrix(v))
			case "hueRotate":
				v := 0.0
				if len(vals) > 0 {
					v = vals[0]
				}
				out = in.colorMatrix(hueRotateMatrix(v))
			case "luminanceToAlpha":
				out = in.colorMatrix([20]float64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2125, 0.7154, 0.0721, 0, 0})
			default:
				if len(vals) == 20 {
					var mm [20]float64
					copy(mm[:], vals)
					out = in.colorMatrix(mm)
				} else {
					out = in
				}
			}
		case "feComponentTransfer":
			fns := [4]transferFn{}
			for _, fn := range p.children {
				k := map[string]int{"feFuncR": 0, "feFuncG": 1, "feFuncB": 2, "feFuncA": 3}
				idx, ok := k[fn.name]
				if !ok {
					continue
				}
				fns[idx] = transferFn{
					kind:      fn.attr("type"),
					slope:     attrFloat(fn, "slope", 1),
					intercept: attrFloat(fn, "intercept", 0),
					table:     floats(fn.attr("tableValues")),
					amplitude: attrFloat(fn, "amplitude", 1),
					expo:      attrFloat(fn, "exponent", 1),
					offset:    attrFloat(fn, "offset", 0),
				}
			}
			out = in.transfer(fns)
		default:
			continue
		}
		last = out
		if r := p.attr("result"); r != "" {
			results[r] = out
		}
	}
	return last.toRGBA()
}
