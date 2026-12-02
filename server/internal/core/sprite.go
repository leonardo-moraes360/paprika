package core

import (
	"fmt"
	"math"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const b64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

var b64Index = func() map[byte]int {
	m := map[byte]int{}
	for i := 0; i < len(b64Alphabet); i++ {
		m[b64Alphabet[i]] = i
	}
	return m
}()

func Base64Encode(b []byte) string {
	out := make([]byte, 0, (len(b)+2)/3*4)
	for i := 0; i < len(b); i += 3 {
		a := int(b[i])
		x, y := 0, 0
		if i+1 < len(b) {
			x = int(b[i+1])
		}
		if i+2 < len(b) {
			y = int(b[i+2])
		}
		out = append(out, b64Alphabet[a>>2], b64Alphabet[(a&3)<<4|x>>4])
		if i+1 < len(b) {
			out = append(out, b64Alphabet[(x&15)<<2|y>>6])
		} else {
			out = append(out, '=')
		}
		if i+2 < len(b) {
			out = append(out, b64Alphabet[y&63])
		} else {
			out = append(out, '=')
		}
	}
	return string(out)
}

func Base64Decode(s string) ([]byte, bool) {
	if len(s)%4 != 0 {
		return nil, false
	}
	pad := 0
	if len(s) >= 2 && s[len(s)-2:] == "==" {
		pad = 2
	} else if len(s) >= 1 && s[len(s)-1] == '=' {
		pad = 1
	}
	out := make([]byte, len(s)/4*3-pad)
	o := 0
	for i := 0; i < len(s); i += 4 {
		var v [4]int
		for k := 0; k < 4; k++ {
			ch := s[i+k]
			if ch == '=' && i+4 == len(s) && k >= 4-pad {
				continue
			}
			n, ok := b64Index[ch]
			if !ok {
				return nil, false
			}
			v[k] = n
		}
		n := v[0]<<18 | v[1]<<12 | v[2]<<6 | v[3]
		for _, b := range []byte{byte(n >> 16), byte(n >> 8), byte(n)} {
			if o < len(out) {
				out[o] = b
				o++
			}
		}
	}
	return out, true
}

func SpriteBytesPerPixel(sprite *Node) int {
	if sprite.Str("colorMode") == "rgba" {
		return 4
	}
	return 1
}

func samePixel(px []byte, a, b, bpp int) bool {
	for k := 0; k < bpp; k++ {
		if px[a*bpp+k] != px[b*bpp+k] {
			return false
		}
	}
	return true
}

func RLEEncode(px []byte, bpp int) []byte {
	n := len(px) / bpp
	out := []byte{}
	for i := 0; i < n; {
		run := 1
		for i+run < n && run < 129 && samePixel(px, i, i+run, bpp) {
			run++
		}
		if run >= 2 {
			out = append(out, byte(run+126))
			out = append(out, px[i*bpp:i*bpp+bpp]...)
			i += run
			continue
		}
		start := i
		for i < n && i-start < 128 {
			if i+1 < n && samePixel(px, i, i+1, bpp) {
				break
			}
			i++
		}
		out = append(out, byte(i-start-1))
		out = append(out, px[start*bpp:i*bpp]...)
	}
	return out
}

func RLEDecode(data []byte, bpp, pixels int) ([]byte, string) {
	out := make([]byte, pixels*bpp)
	o, i := 0, 0
	for i < len(data) {
		h := int(data[i])
		i++
		literal := h < 128
		count := h - 126
		need := bpp
		if literal {
			count = h + 1
			need = count * bpp
		}
		if i+need > len(data) {
			return nil, "data ends inside a run"
		}
		if o+count*bpp > len(out) {
			return nil, fmt.Sprintf("data holds more than %d pixels", pixels)
		}
		if literal {
			copy(out[o:], data[i:i+need])
			o += need
		} else {
			for c := 0; c < count; c++ {
				copy(out[o:], data[i:i+bpp])
				o += bpp
			}
		}
		i += need
	}
	if o != len(out) {
		return nil, fmt.Sprintf("data holds %d pixels; it needs %d", o/bpp, pixels)
	}
	return out, ""
}

func EncodeCel(px []byte, bpp int) string { return Base64Encode(RLEEncode(px, bpp)) }

func DecodeCel(cel *jsonv.Object, bpp int) ([]byte, string) {
	if !cel.Has("data") || !cel.Has("w") || !cel.Has("h") {
		return nil, "the cel has no pixels"
	}
	raw, ok := Base64Decode(cel.Str("data"))
	if !ok {
		return nil, "data is not base64"
	}
	return RLEDecode(raw, bpp, int(cel.Num("w"))*int(cel.Num("h")))
}

func celLabel(layer *Node, key string) string {
	return fmt.Sprintf("cel %s of %q", key, layer.Str("id"))
}

func layerShapeError(sprite, layer *Node) string {
	frames := len(sprite.Arr("frames"))
	cels := layer.Obj("cels")
	size := 0
	for _, key := range cels.Keys() {
		cel := cels.Obj(key)
		if k, _ := strconv.Atoi(key); k >= frames {
			return fmt.Sprintf("%s is past the last frame (the sprite has %d frame(s))", celLabel(layer, key), frames)
		}
		if cel.Has("link") {
			target := cels.Obj(jsonv.FormatNumber(cel.Num("link")))
			if target == nil || target.Has("link") {
				return fmt.Sprintf("%s links to frame %s, which has no pixels in this layer", celLabel(layer, key), jsonv.FormatNumber(cel.Num("link")))
			}
			continue
		}
		size += jsonv.Len16(cel.Str("data"))
		if cel.Num("x")+cel.Num("w") > 1024 || cel.Num("y")+cel.Num("h") > 1024 {
			return celLabel(layer, key) + " reaches past 1024 pixels"
		}
	}
	if size > SpriteMaxLayerData {
		return fmt.Sprintf("sprite layer %q holds %d characters of cel data; the cap is %d", layer.Str("id"), size, SpriteMaxLayerData)
	}
	return ""
}

func layerPixelError(sprite, layer *Node) string {
	bpp := SpriteBytesPerPixel(sprite)
	cels := layer.Obj("cels")
	for _, key := range cels.Keys() {
		cel := cels.Obj(key)
		if cel.Has("link") {
			continue
		}
		if _, msg := DecodeCel(cel, bpp); msg != "" {
			return celLabel(layer, key) + ": " + msg
		}
	}
	return ""
}

func isComponentHost(n *Node) bool {
	return n.Str("type") == "frame" && (n.Bool("component") || n.Has("instanceOf"))
}

func componentHost(doc *Document, n *Node) string {
	id, _ := n.Get("parentId")
	for depth := 0; depth < 1000; depth++ {
		pid, ok := id.(string)
		if !ok || pid == "" {
			return ""
		}
		p := GetNode(doc, pid)
		if p == nil {
			return ""
		}
		if isComponentHost(p) {
			return pid
		}
		id, _ = p.Get("parentId")
	}
	return ""
}

func spritesUnder(doc *Document, id string, out *[]string, seen map[string]bool) {
	n := GetNode(doc, id)
	if n == nil {
		return
	}
	if n.Str("type") == "sprite" {
		if !seen[id] {
			seen[id] = true
			*out = append(*out, id)
		}
		return
	}
	if IsContainer(n.Str("type")) {
		for _, c := range n.Strings("children") {
			spritesUnder(doc, c, out, seen)
		}
	}
}

func SpriteError(doc *Document, touched []string) string {
	var sprites []string
	seen := map[string]bool{}
	layers := map[string]bool{}
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			sprites = append(sprites, id)
		}
	}
	for _, id := range touched {
		n := GetNode(doc, id)
		if n == nil {
			continue
		}
		switch n.Str("type") {
		case "frame":
			if isComponentHost(n) {
				spritesUnder(doc, id, &sprites, seen)
			}
		case "sprite":
			add(id)
		case "sprite_layer":
			layers[id] = true
			if pid, ok := n.Get("parentId"); ok {
				if s, ok := pid.(string); ok {
					add(s)
				}
			}
		}
	}
	for _, id := range sprites {
		sprite := GetNode(doc, id)
		if sprite == nil || sprite.Str("type") != "sprite" {
			continue
		}
		kids := sprite.Strings("children")
		if len(kids) > SpriteMaxLayers {
			return fmt.Sprintf("sprite %q has %d layers; the limit is %d", id, len(kids), SpriteMaxLayers)
		}
		if host := componentHost(doc, sprite); host != "" {
			return fmt.Sprintf("sprite %q cannot be inside a component or an instance yet (%q)", id, host)
		}
		for _, lid := range kids {
			layer := GetNode(doc, lid)
			if layer == nil || layer.Str("type") != "sprite_layer" {
				typ := "nothing"
				if layer != nil {
					typ = layer.Str("type")
				}
				return fmt.Sprintf("sprite %q only takes sprite_layer children (got %s %q)", id, typ, lid)
			}
			if msg := layerShapeError(sprite, layer); msg != "" {
				return msg
			}
			if layers[lid] {
				if msg := layerPixelError(sprite, layer); msg != "" {
					return msg
				}
			}
		}
	}
	return ""
}

func SpriteHasPixels(doc *Document, sprite *Node) bool {
	for _, id := range sprite.Strings("children") {
		if l := GetNode(doc, id); l != nil && l.Str("type") == "sprite_layer" && l.Obj("cels").Len() > 0 {
			return true
		}
	}
	return false
}

func spriteByte(v float64) int {
	return int(math.Min(255, math.Max(0, jsonv.Round(v))))
}

func PaletteRGBA(doc *Document, sprite *Node) [][]int {
	mode := ModeOf(doc, sprite)
	pal := sprite.Arr("palette")
	out := make([][]int, len(pal))
	for i, item := range pal {
		e, _ := item.(*jsonv.Object)
		if e == nil {
			continue
		}
		var value any = e.Str("color")
		if s := e.Str("color"); len(s) > 0 && s[0] == '$' {
			value = ResolveValue(doc, s, mode)
		}
		str, ok := value.(string)
		if !ok {
			continue
		}
		if c, ok := ParseColor(str); ok {
			out[i] = []int{spriteByte(c.R), spriteByte(c.G), spriteByte(c.B), spriteByte(c.A * 255)}
		}
	}
	return out
}

func div255(x int) int { return (x + 127) / 255 }

type SpriteRasterResult struct {
	Width, Height int
	Data          []byte
}

func CelFor(layer *Node, frame int) *jsonv.Object {
	cels := layer.Obj("cels")
	cel := cels.Obj(strconv.Itoa(frame))
	if cel != nil && cel.Has("link") {
		return cels.Obj(jsonv.FormatNumber(cel.Num("link")))
	}
	return cel
}

func SpriteRaster(doc *Document, spriteID string, frame float64) (*SpriteRasterResult, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	frames := len(sprite.Arr("frames"))
	if frame != math.Trunc(frame) || frame < 0 || int(frame) >= frames {
		return nil, fmt.Errorf("frame %s does not exist; sprite %q has %d frame(s)", jsonv.FormatNumber(frame), spriteID, frames)
	}
	W, H := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	out := make([]byte, W*H*4)
	bpp := SpriteBytesPerPixel(sprite)
	var palette [][]int
	if bpp == 1 {
		palette = PaletteRGBA(doc, sprite)
	}
	tv, _ := sprite.Get("transparentIndex")
	transparent := -1
	if f, ok := tv.(float64); ok {
		transparent = int(f)
	}
	var src [4]int
	for _, lid := range sprite.Strings("children") {
		layer := GetNode(doc, lid)
		if layer == nil || layer.Str("type") != "sprite_layer" || !layer.Bool("visible") || layer.Bool("reference") {
			continue
		}
		cel := CelFor(layer, int(frame))
		if cel == nil || !cel.Has("data") {
			continue
		}
		px, msg := DecodeCel(cel, bpp)
		if msg != "" {
			continue
		}
		op := spriteByte(layer.Num("opacity") * 255)
		cx0, cy0, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
		for cy := 0; cy < ch; cy++ {
			y := cy0 + cy
			if y >= H {
				break
			}
			for cx := 0; cx < cw; cx++ {
				x := cx0 + cx
				if x >= W {
					break
				}
				p := (cy*cw + cx) * bpp
				if bpp == 1 {
					v := int(px[p])
					if v == transparent || v >= len(palette) || palette[v] == nil {
						continue
					}
					copy(src[:], palette[v])
				} else {
					src = [4]int{int(px[p]), int(px[p+1]), int(px[p+2]), int(px[p+3])}
				}
				a := div255(src[3] * op)
				if a == 0 {
					continue
				}
				d := (y*W + x) * 4
				t := div255(int(out[d+3]) * (255 - a))
				oa := a + t
				for k := 0; k < 3; k++ {
					out[d+k] = byte((src[k]*a + int(out[d+k])*t + oa>>1) / oa)
				}
				out[d+3] = byte(oa)
			}
		}
	}
	return &SpriteRasterResult{Width: W, Height: H, Data: out}, nil
}
