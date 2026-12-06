package core

import (
	"fmt"
	"math"
	"sort"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type SpriteReframeFill struct {
	Kind    string // "transparent" | "edge-extend" | "color"
	Value   []byte
	LayerID string
}

type ReframeSpriteOptions struct {
	Scale      *float64
	Square     *bool
	GridWidth  *int
	GridHeight *int
	Anchor     string
	Fill       *SpriteReframeFill
	AllowCrop  bool
}

type ReframeSpritePlan struct {
	Ops              []any
	OldWidth         int
	OldHeight        int
	NewWidth         int
	NewHeight        int
	OffsetX          int
	OffsetY          int
	ShiftedLayers    []string
	ShiftedRootBones []string
	CroppedPixels    int
}

func isValidReframeAnchor(anchor string) bool {
	switch anchor {
	case "center", "top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right":
		return true
	}
	return false
}

func floorDiv2(n int) int {
	return n >> 1
}

func resolveReframeAnchorOffsets(oldW, oldH, newW, newH int, anchor string) (int, int) {
	dx := newW - oldW
	dy := newH - oldH
	var offsetX int
	switch anchor {
	case "left", "top-left", "bottom-left":
		offsetX = 0
	case "right", "top-right", "bottom-right":
		offsetX = dx
	default:
		offsetX = floorDiv2(dx)
	}
	var offsetY int
	switch anchor {
	case "top", "top-left", "top-right":
		offsetY = 0
	case "bottom", "bottom-left", "bottom-right":
		offsetY = dy
	default:
		offsetY = floorDiv2(dy)
	}
	return offsetX, offsetY
}

func spriteTransparentByte(sprite *Node) (byte, bool) {
	if v, ok := sprite.Get("transparentIndex"); ok && v != nil {
		if n, ok := v.(float64); ok {
			return byte(n), true
		}
	}
	return 0, false
}

func isOpaqueRawReframe(sprite *Node, px []byte, offset, bpp int) bool {
	if bpp == 1 {
		ti, has := spriteTransparentByte(sprite)
		if !has {
			return true
		}
		return px[offset] != ti
	}
	return px[offset+3] > 0
}

func trimReframeGrid(sprite *Node, buf []byte, w, h, bpp int) *jsonv.Object {
	minX, maxX := w, -1
	minY, maxY := h, -1
	for y := range h {
		for x := range w {
			o := (y*w + x) * bpp
			if !isOpaqueRawReframe(sprite, buf, o, bpp) {
				continue
			}
			if x < minX {
				minX = x
			}
			if x > maxX {
				maxX = x
			}
			if y < minY {
				minY = y
			}
			if y > maxY {
				maxY = y
			}
		}
	}
	if maxX < minX || maxY < minY {
		return nil
	}
	outW := maxX - minX + 1
	outH := maxY - minY + 1
	outPx := make([]byte, outW*outH*bpp)
	for ry := range outH {
		srcOff := ((minY+ry)*w + minX) * bpp
		copy(outPx[ry*outW*bpp:(ry+1)*outW*bpp], buf[srcOff:srcOff+outW*bpp])
	}
	return jsonv.NewObject(
		"x", float64(minX),
		"y", float64(minY),
		"w", float64(outW),
		"h", float64(outH),
		"data", EncodeCel(outPx, bpp),
	)
}

func makeReframeFullGrid(sprite *Node, cel *jsonv.Object, oldW, oldH, newW, newH, offsetX, offsetY, bpp int, fill SpriteReframeFill) (*jsonv.Object, error) {
	dst := make([]byte, newW*newH*bpp)
	ti, _ := spriteTransparentByte(sprite)
	if bpp == 1 && ti != 0 {
		for i := range dst {
			dst[i] = ti
		}
	}
	var oldGrid []byte
	if cel != nil && cel.Has("data") && cel.Has("x") && cel.Has("y") && cel.Has("w") && cel.Has("h") {
		cx, cy, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
		srcPx, msg := DecodeCel(cel, bpp)
		if msg != "" {
			return nil, fmt.Errorf("%s", msg)
		}
		if fill.Kind == "edge-extend" {
			oldGrid = make([]byte, oldW*oldH*bpp)
			if bpp == 1 && ti != 0 {
				for i := range oldGrid {
					oldGrid[i] = ti
				}
			}
			for sy := range ch {
				oy := cy + sy
				if oy < 0 || oy >= oldH {
					continue
				}
				for sx := range cw {
					ox := cx + sx
					if ox < 0 || ox >= oldW {
						continue
					}
					sp := (sy*cw + sx) * bpp
					op := (oy*oldW + ox) * bpp
					copy(oldGrid[op:op+bpp], srcPx[sp:sp+bpp])
				}
			}
		}
		for sy := range ch {
			ny := cy + sy + offsetY
			if ny < 0 || ny >= newH {
				continue
			}
			for sx := range cw {
				nx := cx + sx + offsetX
				if nx < 0 || nx >= newW {
					continue
				}
				sp := (sy*cw + sx) * bpp
				dp := (ny*newW + nx) * bpp
				copy(dst[dp:dp+bpp], srcPx[sp:sp+bpp])
			}
		}
	}

	switch fill.Kind {
	case "color":
		for y := range newH {
			inOldY := y >= offsetY && y < offsetY+oldH
			for x := range newW {
				if inOldY && x >= offsetX && x < offsetX+oldW {
					continue
				}
				dp := (y*newW + x) * bpp
				copy(dst[dp:dp+bpp], fill.Value[:bpp])
			}
		}
	case "edge-extend":
		if oldGrid != nil {
			for y := range newH {
				inOldY := y >= offsetY && y < offsetY+oldH
				cy := min(oldH-1, max(0, y-offsetY))
				for x := range newW {
					if inOldY && x >= offsetX && x < offsetX+oldW {
						continue
					}
					cx := min(oldW-1, max(0, x-offsetX))
					op := (cy*oldW + cx) * bpp
					dp := (y*newW + x) * bpp
					copy(dst[dp:dp+bpp], oldGrid[op:op+bpp])
				}
			}
		}
	}

	return trimReframeGrid(sprite, dst, newW, newH, bpp), nil
}

func ReframeSpriteOps(doc *Document, spriteID string, opts ReframeSpriteOptions) (*ReframeSpritePlan, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	oldW, oldH := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	hasScale := opts.Scale != nil
	hasExplicit := opts.GridWidth != nil || opts.GridHeight != nil
	if hasScale && hasExplicit {
		return nil, fmt.Errorf("pass scale or gridWidth/gridHeight, not both")
	}
	if !hasScale && !hasExplicit {
		return nil, fmt.Errorf("pass scale or gridWidth/gridHeight")
	}

	var newW, newH int
	if hasScale {
		sc := *opts.Scale
		if math.IsNaN(sc) || math.IsInf(sc, 0) || sc < 1 || sc > 3 {
			return nil, fmt.Errorf("scale must be a number from 1 to 3")
		}
		sq := true
		if opts.Square != nil {
			sq = *opts.Square
		}
		if sq {
			side := min(SpriteMaxGrid, max(1, int(math.Floor(float64(max(oldW, oldH))*sc+0.5))))
			newW, newH = side, side
		} else {
			newW = min(SpriteMaxGrid, max(1, int(math.Floor(float64(oldW)*sc+0.5))))
			newH = min(SpriteMaxGrid, max(1, int(math.Floor(float64(oldH)*sc+0.5))))
		}
	} else {
		newW, newH = oldW, oldH
		if opts.GridWidth != nil {
			newW = *opts.GridWidth
		}
		if opts.GridHeight != nil {
			newH = *opts.GridHeight
		}
		if newW < 1 || newW > SpriteMaxGrid {
			return nil, fmt.Errorf("gridWidth must be an integer from 1 to %d", SpriteMaxGrid)
		}
		if newH < 1 || newH > SpriteMaxGrid {
			return nil, fmt.Errorf("gridHeight must be an integer from 1 to %d", SpriteMaxGrid)
		}
	}

	anchor := opts.Anchor
	if anchor == "" {
		anchor = "center"
	}
	if !isValidReframeAnchor(anchor) {
		return nil, fmt.Errorf("unknown anchor %q", anchor)
	}

	fill := SpriteReframeFill{Kind: "transparent"}
	if opts.Fill != nil && opts.Fill.Kind != "" {
		fill = *opts.Fill
	}
	bpp := SpriteBytesPerPixel(sprite)
	if fill.Kind == "color" {
		if len(fill.Value) != bpp {
			return nil, fmt.Errorf("fill color expects %d byte(s) for %s sprite", bpp, sprite.Str("colorMode"))
		}
		palLen := len(sprite.Arr("palette"))
		if bpp == 1 && int(fill.Value[0]) >= palLen {
			return nil, fmt.Errorf("fill palette index %d is out of range (palette has %d entries)", fill.Value[0], palLen)
		}
	}

	offsetX, offsetY := resolveReframeAnchorOffsets(oldW, oldH, newW, newH, anchor)
	if newW == oldW && newH == oldH && offsetX == 0 && offsetY == 0 {
		return &ReframeSpritePlan{
			Ops:              []any{},
			OldWidth:         oldW,
			OldHeight:        oldH,
			NewWidth:         newW,
			NewHeight:        newH,
			OffsetX:          0,
			OffsetY:          0,
			ShiftedLayers:    []string{},
			ShiftedRootBones: []string{},
			CroppedPixels:    0,
		}, nil
	}

	var layers []*Node
	for _, lid := range sprite.Strings("children") {
		if l := GetNode(doc, lid); l != nil && l.Str("type") == "sprite_layer" {
			layers = append(layers, l)
		}
	}

	fillLayerID := ""
	if fill.Kind != "transparent" {
		if fill.LayerID != "" {
			found := false
			for _, l := range layers {
				if l.Str("id") == fill.LayerID {
					found = true
					break
				}
			}
			if !found {
				return nil, fmt.Errorf("fillLayerId %q is not a layer of sprite %q", fill.LayerID, spriteID)
			}
			fillLayerID = fill.LayerID
		} else {
			for _, l := range layers {
				if !l.Bool("reference") {
					fillLayerID = l.Str("id")
					break
				}
			}
			if fillLayerID == "" && len(layers) > 0 {
				fillLayerID = layers[0].Str("id")
			}
			if fillLayerID == "" {
				return nil, fmt.Errorf("sprite %q has no layers to apply fill %q", spriteID, fill.Kind)
			}
		}
	}

	canCrop := offsetX < 0 || offsetY < 0 || oldW+offsetX > newW || oldH+offsetY > newH
	croppedPixels := 0
	occMinX, occMaxX := oldW, -1
	occMinY, occMaxY := oldH, -1
	if canCrop {
		for _, l := range layers {
			cels := l.Obj("cels")
			if cels == nil {
				continue
			}
			for _, k := range cels.Keys() {
				cel := cels.Obj(k)
				if cel == nil || cel.Has("link") || !cel.Has("data") {
					continue
				}
				cx, cy, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
				px, msg := DecodeCel(cel, bpp)
				if msg != "" {
					return nil, fmt.Errorf("%s", msg)
				}
				for sy := range ch {
					oy := cy + sy
					ny := oy + offsetY
					for sx := range cw {
						o := (sy*cw + sx) * bpp
						if !isOpaqueRawReframe(sprite, px, o, bpp) {
							continue
						}
						ox := cx + sx
						nx := ox + offsetX
						if ox < occMinX {
							occMinX = ox
						}
						if ox > occMaxX {
							occMaxX = ox
						}
						if oy < occMinY {
							occMinY = oy
						}
						if oy > occMaxY {
							occMaxY = oy
						}
						if nx < 0 || ny < 0 || nx >= newW || ny >= newH {
							croppedPixels++
						}
					}
				}
			}
		}
		if croppedPixels > 0 && !opts.AllowCrop {
			return nil, fmt.Errorf(
				"reframe to %d×%d (anchor %q, offset %d,%d) would crop %d opaque pixel(s) (occupied bounds x:%d..%d, y:%d..%d); pass allowCrop: true to crop",
				newW, newH, anchor, offsetX, offsetY, croppedPixels, occMinX, occMaxX, occMinY, occMaxY,
			)
		}
	}

	ops := []any{}
	shiftedLayers := []string{}

	spriteProps := jsonv.NewObject("gridWidth", float64(newW), "gridHeight", float64(newH))
	if wv, ok := sprite.Get("width"); ok {
		if wn, ok := wv.(float64); ok {
			scaleX := wn / float64(oldW)
			spriteProps.Set("width", Round4(float64(newW)*scaleX))
			spriteProps.Set("x", Round4(sprite.Num("x")-float64(offsetX)*scaleX))
		}
	}
	if hv, ok := sprite.Get("height"); ok {
		if hn, ok := hv.(float64); ok {
			scaleY := hn / float64(oldH)
			spriteProps.Set("height", Round4(float64(newH)*scaleY))
			spriteProps.Set("y", Round4(sprite.Num("y")-float64(offsetY)*scaleY))
		}
	}

	shiftedRootBones := []string{}
	if rig := sprite.Obj("rig"); rig != nil && len(rig.Arr("bones")) > 0 && (offsetX != 0 || offsetY != 0) {
		rawBones := rig.Arr("bones")
		nextBones := make([]any, len(rawBones))
		for i, raw := range rawBones {
			b := raw.(*jsonv.Object)
			pv, _ := b.Get("parentId")
			if pv == nil {
				nb := b.Spread()
				nb.Set("x", Round4(b.Num("x")+float64(offsetX)))
				nb.Set("y", Round4(b.Num("y")+float64(offsetY)))
				nextBones[i] = nb
				shiftedRootBones = append(shiftedRootBones, b.Str("id"))
			} else {
				nextBones[i] = jsonv.Clone(b)
			}
		}
		if len(shiftedRootBones) > 0 {
			nextRig := jsonv.NewObject("bones", nextBones, "poses", jsonv.Clone(rig.Obj("poses")))
			if rf := rig.Str("rotationFilter"); rf != "" {
				nextRig.Set("rotationFilter", rf)
			}
			spriteProps.Set("rig", nextRig)
		}
	}
	ops = append(ops, jsonv.NewObject("op", "update", "id", spriteID, "props", spriteProps))

	hasBorderToFill := fill.Kind != "transparent" && (offsetX > 0 || offsetY > 0 || offsetX+oldW < newW || offsetY+oldH < newH)
	nFrames := len(sprite.Arr("frames"))

	for _, layer := range layers {
		lid := layer.Str("id")
		isFillTarget := hasBorderToFill && lid == fillLayerID
		cels := layer.Obj("cels")
		var keys []int
		if cels != nil {
			for _, k := range cels.Keys() {
				if n, err := strconv.Atoi(k); err == nil {
					keys = append(keys, n)
				}
			}
			sort.Ints(keys)
		}
		if len(keys) == 0 && !(isFillTarget && fill.Kind == "color") {
			continue
		}

		nextMap := map[int]*jsonv.Object{}
		droppedDirect := map[int]bool{}
		changed := false

		for _, k := range keys {
			cel := cels.Obj(strconv.Itoa(k))
			if cel == nil || cel.Has("link") || !cel.Has("data") {
				continue
			}
			cx, cy, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
			fitsCleanly := cx+offsetX >= 0 && cy+offsetY >= 0 && cx+cw+offsetX <= newW && cy+ch+offsetY <= newH
			if fitsCleanly && !isFillTarget {
				nextMap[k] = jsonv.NewObject(
					"x", float64(cx+offsetX),
					"y", float64(cy+offsetY),
					"w", float64(cw),
					"h", float64(ch),
					"data", cel.Str("data"),
				)
				if offsetX != 0 || offsetY != 0 {
					changed = true
				}
			} else {
				useFill := SpriteReframeFill{Kind: "transparent"}
				if isFillTarget {
					useFill = fill
				}
				rebuilt, err := makeReframeFullGrid(sprite, cel, oldW, oldH, newW, newH, offsetX, offsetY, bpp, useFill)
				if err != nil {
					return nil, err
				}
				if rebuilt == nil {
					droppedDirect[k] = true
				} else {
					nextMap[k] = rebuilt
				}
				changed = true
			}
		}

		for _, k := range keys {
			cel := cels.Obj(strconv.Itoa(k))
			if cel == nil || !cel.Has("link") {
				continue
			}
			link := int(cel.Num("link"))
			if droppedDirect[link] || nextMap[link] == nil {
				changed = true
				continue
			}
			nextMap[k] = jsonv.NewObject("link", float64(link))
		}

		if isFillTarget && fill.Kind == "color" {
			emptyFillFrame := -1
			for f := range nFrames {
				if nextMap[f] != nil {
					continue
				}
				if emptyFillFrame < 0 {
					rebuilt, err := makeReframeFullGrid(sprite, nil, oldW, oldH, newW, newH, offsetX, offsetY, bpp, fill)
					if err != nil {
						return nil, err
					}
					if rebuilt != nil {
						nextMap[f] = rebuilt
						emptyFillFrame = f
						changed = true
					}
				} else {
					nextMap[f] = jsonv.NewObject("link", float64(emptyFillFrame))
					changed = true
				}
			}
		}

		if changed {
			sortedOutKeys := make([]int, 0, len(nextMap))
			for k := range nextMap {
				sortedOutKeys = append(sortedOutKeys, k)
			}
			sort.Ints(sortedOutKeys)
			nextCels := jsonv.NewObject()
			for _, k := range sortedOutKeys {
				nextCels.Set(strconv.Itoa(k), nextMap[k])
			}
			shiftedLayers = append(shiftedLayers, lid)
			ops = append(ops, jsonv.NewObject("op", "update", "id", lid, "props", jsonv.NewObject("cels", nextCels)))
		}
	}

	return &ReframeSpritePlan{
		Ops:              ops,
		OldWidth:         oldW,
		OldHeight:        oldH,
		NewWidth:         newW,
		NewHeight:        newH,
		OffsetX:          offsetX,
		OffsetY:          offsetY,
		ShiftedLayers:    shiftedLayers,
		ShiftedRootBones: shiftedRootBones,
		CroppedPixels:    croppedPixels,
	}, nil
}
