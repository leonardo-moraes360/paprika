package core

import (
	"encoding/binary"
	"fmt"
	"math"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const b64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

var b64Index = func() map[byte]int {
	m := map[byte]int{}
	for i := range len(b64Alphabet) {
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
		for k := range 4 {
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
	for k := range bpp {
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
			for range count {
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
	for range 1000 {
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
		var boneIDs map[string]bool
		if rig := sprite.Obj("rig"); rig != nil {
			boneIDs = map[string]bool{}
			for _, item := range rig.Arr("bones") {
				if b, ok := item.(*jsonv.Object); ok {
					boneIDs[b.Str("id")] = true
				}
			}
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
			if layer.Has("boneId") {
				bid := layer.Str("boneId")
				if !boneIDs[bid] {
					return fmt.Sprintf("sprite layer %q references unknown bone %q", lid, bid)
				}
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
	var transforms map[string]BoneDeltaTransform
	useRotSprite := false
	if rig := sprite.Obj("rig"); rig != nil && len(rig.Arr("bones")) > 0 {
		transforms = RigLayerTransforms(rig, int(frame))
		useRotSprite = rig.Str("rotationFilter") == "rotsprite"
	}
	var src [4]int
	blendAt := func(x, y int, px []byte, p, op int) {
		if bpp == 1 {
			v := int(px[p])
			if v == transparent || v >= len(palette) || palette[v] == nil {
				return
			}
			copy(src[:], palette[v])
		} else {
			src = [4]int{int(px[p]), int(px[p+1]), int(px[p+2]), int(px[p+3])}
		}
		a := div255(src[3] * op)
		if a == 0 {
			return
		}
		d := (y*W + x) * 4
		t := div255(int(out[d+3]) * (255 - a))
		oa := a + t
		for k := range 3 {
			out[d+k] = byte((src[k]*a + int(out[d+k])*t + oa>>1) / oa)
		}
		out[d+3] = byte(oa)
	}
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
		if transforms != nil && layer.Has("boneId") {
			if tr, ok := transforms[layer.Str("boneId")]; ok && !tr.Identity {
				bounds, visible := TransformedCelBounds(cx0, cy0, cw, ch, tr, W, H)
				if !visible {
					continue
				}
				if useRotSprite && RotSpriteSampleReady(tr) {
					up := Scale3xCel(sprite, px, cw, ch, bpp)
					uw, uh := cw*3, ch*3
					for y := bounds.MinY; y <= bounds.MaxY; y++ {
						dy := float64(y) + 0.5 - tr.PY
						dySin := float64(dy * tr.Sin)
						dyCos := float64(dy * tr.Cos)
						for x := bounds.MinX; x <= bounds.MaxX; x++ {
							dx := float64(x) + 0.5 - tr.PX
							fx := tr.RX + float64(dx*tr.Cos) + dySin
							fy := tr.RY - float64(dx*tr.Sin) + dyCos
							ux := int(math.Floor(float64((fx-float64(cx0))*3) + 1e-9))
							uy := int(math.Floor(float64((fy-float64(cy0))*3) + 1e-9))
							if ux < 0 || uy < 0 || ux >= uw || uy >= uh {
								continue
							}
							blendAt(x, y, up, (uy*uw+ux)*bpp, op)
						}
					}
					continue
				}
				for y := bounds.MinY; y <= bounds.MaxY; y++ {
					dy := float64(y) + 0.5 - tr.PY
					dySin := float64(dy * tr.Sin)
					dyCos := float64(dy * tr.Cos)
					for x := bounds.MinX; x <= bounds.MaxX; x++ {
						dx := float64(x) + 0.5 - tr.PX
						sx := int(math.Floor(tr.RX + float64(dx*tr.Cos) + dySin + 1e-9))
						sy := int(math.Floor(tr.RY - float64(dx*tr.Sin) + dyCos + 1e-9))
						if sx < cx0 || sy < cy0 || sx >= cx0+cw || sy >= cy0+ch {
							continue
						}
						blendAt(x, y, px, ((sy-cy0)*cw+(sx-cx0))*bpp, op)
					}
				}
				continue
			}
		}
		for cy := range ch {
			y := cy0 + cy
			if y >= H {
				break
			}
			for cx := range cw {
				x := cx0 + cx
				if x >= W {
					break
				}
				blendAt(x, y, px, (cy*cw+cx)*bpp, op)
			}
		}
	}
	return &SpriteRasterResult{Width: W, Height: H, Data: out}, nil
}

var crcTable = func() [256]uint32 {
	var t [256]uint32
	for n := range 256 {
		c := uint32(n)
		for range 8 {
			if c&1 != 0 {
				c = 0xedb88320 ^ c>>1
			} else {
				c >>= 1
			}
		}
		t[n] = c
	}
	return t
}()

func crc32Of(b []byte) uint32 {
	c := uint32(0xffffffff)
	for _, v := range b {
		c = crcTable[byte(c)^v] ^ c>>8
	}
	return c ^ 0xffffffff
}

func EncodePNG(width, height int, rgba []byte) []byte {
	row := width*4 + 1
	raw := row * height
	blocks := max(1, (raw+65534)/65535)
	out := make([]byte, 0, 8+25+12+2+raw+blocks*5+4+12)
	out = append(out, 137, 80, 78, 71, 13, 10, 26, 10)
	chunk := func(typ string, data []byte) {
		out = binary.BigEndian.AppendUint32(out, uint32(len(data)))
		start := len(out)
		out = append(out, typ...)
		out = append(out, data...)
		out = binary.BigEndian.AppendUint32(out, crc32Of(out[start:]))
	}
	ihdr := binary.BigEndian.AppendUint32(nil, uint32(width))
	ihdr = binary.BigEndian.AppendUint32(ihdr, uint32(height))
	chunk("IHDR", append(ihdr, 8, 6, 0, 0, 0))
	z := make([]byte, 0, 2+raw+blocks*5+4)
	z = append(z, 0x78, 0x01)
	a, b := uint32(1), uint32(0)
	left, i := raw, 0
	for range blocks {
		n := min(65535, left)
		left -= n
		final := byte(0)
		if left == 0 {
			final = 1
		}
		z = append(z, final, byte(n), byte(n>>8), byte(n^0xffff), byte((n^0xffff)>>8))
		for range n {
			x := i % row
			v := byte(0)
			if x != 0 {
				v = rgba[(i/row)*width*4+x-1]
			}
			z = append(z, v)
			a = (a + uint32(v)) % 65521
			b = (b + a) % 65521
			i++
		}
	}
	z = binary.BigEndian.AppendUint32(z, b<<16|a)
	chunk("IDAT", z)
	chunk("IEND", nil)
	return out
}

func SpritePNG(doc *Document, spriteID string, frame float64) ([]byte, error) {
	r, err := SpriteRaster(doc, spriteID, frame)
	if err != nil {
		return nil, err
	}
	return EncodePNG(r.Width, r.Height, r.Data), nil
}

func SpriteDataURL(doc *Document, spriteID string, frame float64) string {
	png, err := SpritePNG(doc, spriteID, frame)
	if err != nil {
		return ""
	}
	return "data:image/png;base64," + Base64Encode(png)
}

func SpriteFrameDoc(doc *Document, frame int) *Document {
	if frame <= 0 {
		return doc
	}
	var nodes *jsonv.Object
	src := Nodes(doc)
	for _, id := range src.Keys() {
		n := src.Obj(id)
		if n == nil || n.Str("type") != "sprite" {
			continue
		}
		f := min(frame, len(n.Arr("frames"))-1)
		if f <= 0 {
			continue
		}
		if nodes == nil {
			nodes = src.Spread()
		}
		if rig := n.Obj("rig"); rig != nil {
			poses := jsonv.NewObject()
			if oldPoses := rig.Obj("poses"); oldPoses != nil {
				if p := oldPoses.Obj(strconv.Itoa(f)); p != nil {
					poses.Set("0", p)
				}
			}
			nr := rig.Spread()
			nr.Set("poses", poses)
			ns := n.Spread()
			ns.Set("rig", nr)
			nodes.Set(id, ns)
		}
		for _, lid := range n.Strings("children") {
			layer := src.Obj(lid)
			if layer == nil || layer.Str("type") != "sprite_layer" {
				continue
			}
			cels := jsonv.NewObject()
			if cel := CelFor(layer, f); cel != nil {
				cels.Set("0", cel)
			}
			l := layer.Spread()
			l.Set("cels", cels)
			nodes.Set(lid, l)
		}
	}
	if nodes == nil {
		return doc
	}
	out := doc.Spread()
	out.Set("nodes", nodes)
	return out
}
