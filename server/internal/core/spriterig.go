package core

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type WorldBone struct {
	ID       string
	Name     string
	ParentID any // string or nil
	X        float64
	Y        float64
	Rotation float64
	Length   float64
	TipX     float64
	TipY     float64
}

func (w WorldBone) ToObject() *jsonv.Object {
	return jsonv.NewObject(
		"id", w.ID,
		"name", w.Name,
		"parentId", w.ParentID,
		"x", w.X,
		"y", w.Y,
		"rotation", w.Rotation,
		"length", w.Length,
		"tipX", w.TipX,
		"tipY", w.TipY,
	)
}

type BoneDeltaTransform struct {
	RX, RY   float64
	PX, PY   float64
	DRot     float64
	Cos, Sin float64
	Identity bool
}

type GridBounds struct {
	MinX, MaxX, MinY, MaxY int
}

type BakeRigPostOutlineOption struct {
	Color        []byte
	Connectivity int // 4 (default) or 8
}

type BakeRigSmearOption struct {
	BoneID    string
	Color     []byte
	Thickness int   // 1..8 (default 1)
	Frames    []int // optional subset
}

type BakeRigOptions struct {
	Frames         []int // nil = all frames
	KeepRig        *bool // nil = !allFrames
	RotationFilter string
	CleanupOrphans bool
	PostOutline    *BakeRigPostOutlineOption
	Smear          []BakeRigSmearOption
}

type BakeRigPlan struct {
	Ops            []any
	BakedFrames    []int
	BakedLayers    []string
	RigCleared     bool
	OrphansRemoved int
	OutlineLayerID string
	SmearLayerID   string
}

func RigTrigDeg(deg float64) (float64, float64) {
	norm := math.Mod(math.Mod(deg, 360)+360, 360)
	switch norm {
	case 0:
		return 1, 0
	case 90:
		return 0, 1
	case 180:
		return -1, 0
	case 270:
		return 0, -1
	}
	rad := norm * math.Pi / 180
	c := jsonv.Round(math.Cos(rad)*1e9)/1e9 + 0
	s := jsonv.Round(math.Sin(rad)*1e9)/1e9 + 0
	return c, s
}

func RigWorldBones(rig *jsonv.Object, frame *int) []WorldBone {
	if rig == nil {
		return nil
	}
	bones := rig.Arr("bones")
	byID := make(map[string]*jsonv.Object, len(bones))
	for _, item := range bones {
		if b, ok := item.(*jsonv.Object); ok {
			byID[b.Str("id")] = b
		}
	}
	var framePose *jsonv.Object
	if frame != nil {
		if poses := rig.Obj("poses"); poses != nil {
			framePose = poses.Obj(strconv.Itoa(*frame))
		}
	}
	type solved struct{ x, y, rot float64 }
	resolved := make(map[string]solved, len(bones))
	visiting := make(map[string]bool, len(bones))

	var solve func(id string) solved
	solve = func(id string) solved {
		if hit, ok := resolved[id]; ok {
			return hit
		}
		b := byID[id]
		if b == nil || visiting[id] {
			return solved{}
		}
		visiting[id] = true
		lx, ly, lRot := b.Num("x"), b.Num("y"), b.Num("rotation")
		if framePose != nil {
			if p := framePose.Obj(id); p != nil {
				if p.Has("dx") {
					lx += p.Num("dx")
				}
				if p.Has("dy") {
					ly += p.Num("dy")
				}
				if p.Has("rotation") {
					lRot += p.Num("rotation")
				}
			}
		}
		var res solved
		pv, _ := b.Get("parentId")
		pid, hasParent := pv.(string)
		if !hasParent || pid == "" || byID[pid] == nil {
			res = solved{Round4(lx), Round4(ly), Round4(lRot)}
		} else {
			par := solve(pid)
			c, s := RigTrigDeg(par.rot)
			res = solved{
				Round4(par.x + float64(lx*c) - float64(ly*s)),
				Round4(par.y + float64(lx*s) + float64(ly*c)),
				Round4(par.rot + lRot),
			}
		}
		delete(visiting, id)
		resolved[id] = res
		return res
	}

	out := make([]WorldBone, 0, len(bones))
	for _, item := range bones {
		b, ok := item.(*jsonv.Object)
		if !ok {
			continue
		}
		id := b.Str("id")
		w := solve(id)
		length := b.Num("length")
		c, s := RigTrigDeg(w.rot)
		pv, _ := b.Get("parentId")
		var parentVal any
		if ps, ok := pv.(string); ok && ps != "" {
			parentVal = ps
		}
		out = append(out, WorldBone{
			ID:       id,
			Name:     b.Str("name"),
			ParentID: parentVal,
			X:        w.x,
			Y:        w.y,
			Rotation: w.rot,
			Length:   length,
			TipX:     Round4(w.x + float64(length*c)),
			TipY:     Round4(w.y + float64(length*s)),
		})
	}
	return out
}

func RigLayerTransforms(rig *jsonv.Object, frame int) map[string]BoneDeltaTransform {
	rest := RigWorldBones(rig, nil)
	posed := RigWorldBones(rig, &frame)
	out := make(map[string]BoneDeltaTransform, len(rest))
	for i := range rest {
		r, p := rest[i], posed[i]
		dRot := Round4(p.Rotation - r.Rotation)
		ident := dRot == 0 && p.X == r.X && p.Y == r.Y
		c, s := 1.0, 0.0
		if !ident {
			c, s = RigTrigDeg(dRot)
		}
		out[r.ID] = BoneDeltaTransform{
			RX: r.X, RY: r.Y,
			PX: p.X, PY: p.Y,
			DRot: dRot, Cos: c, Sin: s, Identity: ident,
		}
	}
	return out
}

func TransformedCelBounds(celX, celY, celW, celH int, t BoneDeltaTransform, gridW, gridH int) (GridBounds, bool) {
	corners := [4][2]float64{
		{float64(celX), float64(celY)},
		{float64(celX + celW), float64(celY)},
		{float64(celX), float64(celY + celH)},
		{float64(celX + celW), float64(celY + celH)},
	}
	minFx, maxFx := math.Inf(1), math.Inf(-1)
	minFy, maxFy := math.Inf(1), math.Inf(-1)
	for _, pt := range corners {
		ux := pt[0] - t.RX
		vy := pt[1] - t.RY
		fx := t.PX + float64(ux*t.Cos) - float64(vy*t.Sin)
		fy := t.PY + float64(ux*t.Sin) + float64(vy*t.Cos)
		if fx < minFx {
			minFx = fx
		}
		if fx > maxFx {
			maxFx = fx
		}
		if fy < minFy {
			minFy = fy
		}
		if fy > maxFy {
			maxFy = fy
		}
	}
	minX := max(0, int(math.Floor(minFx))-1)
	maxX := min(gridW-1, int(math.Ceil(maxFx))+1)
	minY := max(0, int(math.Floor(minFy))-1)
	maxY := min(gridH-1, int(math.Ceil(maxFy))+1)
	if minX > maxX || minY > maxY {
		return GridBounds{}, false
	}
	return GridBounds{minX, maxX, minY, maxY}, true
}

func InverseSampleCoords(x, y int, t BoneDeltaTransform) (int, int) {
	dx := float64(x) + 0.5 - t.PX
	dy := float64(y) + 0.5 - t.PY
	sx := int(math.Floor(t.RX + float64(dx*t.Cos) + float64(dy*t.Sin) + 1e-9))
	sy := int(math.Floor(t.RY - float64(dx*t.Sin) + float64(dy*t.Cos) + 1e-9))
	return sx, sy
}

func RotSpriteSampleReady(t BoneDeltaTransform) bool {
	norm := math.Mod(math.Mod(t.DRot, 90)+90, 90)
	return norm > 1e-9 && 90-norm > 1e-9
}

func Scale3xCel(sprite *Node, srcPx []byte, cw, ch, bpp int) []byte {
	uw, uh := cw*3, ch*3
	out := make([]byte, uw*uh*bpp)
	var transpIdx uint32
	if bpp == 1 {
		if tv, _ := sprite.Get("transparentIndex"); tv != nil {
			transpIdx = uint32(byte(tv.(float64)))
		}
	}

	keyAt := func(x, y int) uint32 {
		if x < 0 || y < 0 || x >= cw || y >= ch {
			if bpp == 1 {
				return transpIdx
			}
			return 0
		}
		o := (y*cw + x) * bpp
		if bpp == 1 {
			return uint32(srcPx[o])
		}
		a := srcPx[o+3]
		if a == 0 {
			return 0
		}
		return uint32(srcPx[o])<<24 | uint32(srcPx[o+1])<<16 | uint32(srcPx[o+2])<<8 | uint32(a)
	}

	writeKey := func(ox, oy int, k uint32) {
		o := (oy*uw + ox) * bpp
		if bpp == 1 {
			out[o] = byte(k)
		} else {
			out[o] = byte((k >> 24) & 255)
			out[o+1] = byte((k >> 16) & 255)
			out[o+2] = byte((k >> 8) & 255)
			out[o+3] = byte(k & 255)
		}
	}

	for y := range ch {
		oy := y * 3
		for x := range cw {
			ox := x * 3
			E := keyAt(x, y)
			B := keyAt(x, y-1)
			D := keyAt(x-1, y)
			F := keyAt(x+1, y)
			H := keyAt(x, y+1)
			if B != H && D != F {
				A := keyAt(x-1, y-1)
				C := keyAt(x+1, y-1)
				G := keyAt(x-1, y+1)
				I := keyAt(x+1, y+1)
				k0 := E
				if D == B {
					k0 = D
				}
				k1 := E
				if (D == B && E != C) || (B == F && E != A) {
					k1 = B
				}
				k2 := E
				if B == F {
					k2 = F
				}
				k3 := E
				if (D == B && E != G) || (D == H && E != A) {
					k3 = D
				}
				k5 := E
				if (B == F && E != I) || (H == F && E != C) {
					k5 = F
				}
				k6 := E
				if D == H {
					k6 = D
				}
				k7 := E
				if (D == H && E != I) || (H == F && E != G) {
					k7 = H
				}
				k8 := E
				if H == F {
					k8 = F
				}
				writeKey(ox, oy, k0)
				writeKey(ox+1, oy, k1)
				writeKey(ox+2, oy, k2)
				writeKey(ox, oy+1, k3)
				writeKey(ox+1, oy+1, E)
				writeKey(ox+2, oy+1, k5)
				writeKey(ox, oy+2, k6)
				writeKey(ox+1, oy+2, k7)
				writeKey(ox+2, oy+2, k8)
			} else {
				for dy := range 3 {
					for dx := range 3 {
						writeKey(ox+dx, oy+dy, E)
					}
				}
			}
		}
	}
	return out
}

func isOpaqueRaw(sprite *Node, px []byte, offset, bpp int) bool {
	if bpp == 1 {
		tv, _ := sprite.Get("transparentIndex")
		if f, ok := tv.(float64); ok {
			return int(px[offset]) != int(f)
		}
		return true
	}
	return px[offset+3] > 0
}

func trimRigBufferToCel(sprite *Node, buf []byte, originX, originY, bw, bh, bpp int) *jsonv.Object {
	tightMinX, tightMaxX := bw, -1
	tightMinY, tightMaxY := bh, -1
	for y := range bh {
		for x := range bw {
			if !isOpaqueRaw(sprite, buf, (y*bw+x)*bpp, bpp) {
				continue
			}
			if x < tightMinX {
				tightMinX = x
			}
			if x > tightMaxX {
				tightMaxX = x
			}
			if y < tightMinY {
				tightMinY = y
			}
			if y > tightMaxY {
				tightMaxY = y
			}
		}
	}
	if tightMaxX < tightMinX || tightMaxY < tightMinY {
		return nil
	}
	outW := tightMaxX - tightMinX + 1
	outH := tightMaxY - tightMinY + 1
	outPx := make([]byte, outW*outH*bpp)
	for ry := range outH {
		srcOff := ((tightMinY+ry)*bw + tightMinX) * bpp
		copy(outPx[ry*outW*bpp:(ry+1)*outW*bpp], buf[srcOff:srcOff+outW*bpp])
	}
	return jsonv.NewObject(
		"x", float64(originX+tightMinX),
		"y", float64(originY+tightMinY),
		"w", float64(outW),
		"h", float64(outH),
		"data", EncodeCel(outPx, bpp),
	)
}

func cleanupOrphanPixelsInPlace(sprite *Node, buf []byte, bw, bh, bpp int) int {
	opaqueCount := 0
	for i := range bw * bh {
		if isOpaqueRaw(sprite, buf, i*bpp, bpp) {
			opaqueCount++
		}
	}
	if opaqueCount < 2 {
		return 0
	}
	var fillByte byte
	if bpp == 1 {
		if tv, _ := sprite.Get("transparentIndex"); tv != nil {
			fillByte = byte(tv.(float64))
		}
	}
	var toClear []int
	for y := range bh {
		for x := range bw {
			idx := y*bw + x
			if !isOpaqueRaw(sprite, buf, idx*bpp, bpp) {
				continue
			}
			hasNeighbor := (x > 0 && isOpaqueRaw(sprite, buf, (idx-1)*bpp, bpp)) ||
				(x+1 < bw && isOpaqueRaw(sprite, buf, (idx+1)*bpp, bpp)) ||
				(y > 0 && isOpaqueRaw(sprite, buf, (idx-bw)*bpp, bpp)) ||
				(y+1 < bh && isOpaqueRaw(sprite, buf, (idx+bw)*bpp, bpp))
			if !hasNeighbor {
				toClear = append(toClear, idx)
			}
		}
	}
	for _, idx := range toClear {
		o := idx * bpp
		if bpp == 1 {
			buf[o] = fillByte
		} else {
			buf[o], buf[o+1], buf[o+2], buf[o+3] = 0, 0, 0, 0
		}
	}
	return len(toClear)
}

func TransformLayerCel(sprite *Node, cel *jsonv.Object, t BoneDeltaTransform) *jsonv.Object {
	out, _ := transformLayerCelEx(sprite, cel, t, "nearest", false)
	return out
}

func transformLayerCelEx(sprite *Node, cel *jsonv.Object, t BoneDeltaTransform, filter string, cleanupOrphans bool) (*jsonv.Object, int) {
	if cel == nil || !cel.Has("data") {
		return nil, 0
	}
	W, H := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	bpp := SpriteBytesPerPixel(sprite)
	srcPx, msg := DecodeCel(cel, bpp)
	if msg != "" {
		return nil, 0
	}
	cx0, cy0, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
	bounds, ok := TransformedCelBounds(cx0, cy0, cw, ch, t, W, H)
	if !ok {
		return nil, 0
	}
	bw := bounds.MaxX - bounds.MinX + 1
	bh := bounds.MaxY - bounds.MinY + 1
	tmp := make([]byte, bw*bh*bpp)
	if bpp == 1 {
		if tv, _ := sprite.Get("transparentIndex"); tv != nil {
			if fill := byte(tv.(float64)); fill != 0 {
				for i := range tmp {
					tmp[i] = fill
				}
			}
		}
	}
	if filter == "rotsprite" && RotSpriteSampleReady(t) {
		up := Scale3xCel(sprite, srcPx, cw, ch, bpp)
		uw, uh := cw*3, ch*3
		for y := bounds.MinY; y <= bounds.MaxY; y++ {
			dy := float64(y) + 0.5 - t.PY
			dySin := float64(dy * t.Sin)
			dyCos := float64(dy * t.Cos)
			for x := bounds.MinX; x <= bounds.MaxX; x++ {
				dx := float64(x) + 0.5 - t.PX
				fx := t.RX + float64(dx*t.Cos) + dySin
				fy := t.RY - float64(dx*t.Sin) + dyCos
				ux := int(math.Floor(float64((fx-float64(cx0))*3) + 1e-9))
				uy := int(math.Floor(float64((fy-float64(cy0))*3) + 1e-9))
				if ux < 0 || uy < 0 || ux >= uw || uy >= uh {
					continue
				}
				sp := (uy*uw + ux) * bpp
				if !isOpaqueRaw(sprite, up, sp, bpp) {
					continue
				}
				dp := ((y-bounds.MinY)*bw + (x - bounds.MinX)) * bpp
				copy(tmp[dp:dp+bpp], up[sp:sp+bpp])
			}
		}
	} else {
		for y := bounds.MinY; y <= bounds.MaxY; y++ {
			dy := float64(y) + 0.5 - t.PY
			dySin := float64(dy * t.Sin)
			dyCos := float64(dy * t.Cos)
			for x := bounds.MinX; x <= bounds.MaxX; x++ {
				dx := float64(x) + 0.5 - t.PX
				sx := int(math.Floor(t.RX + float64(dx*t.Cos) + dySin + 1e-9))
				sy := int(math.Floor(t.RY - float64(dx*t.Sin) + dyCos + 1e-9))
				if sx < cx0 || sy < cy0 || sx >= cx0+cw || sy >= cy0+ch {
					continue
				}
				sp := ((sy-cy0)*cw + (sx - cx0)) * bpp
				if !isOpaqueRaw(sprite, srcPx, sp, bpp) {
					continue
				}
				dp := ((y-bounds.MinY)*bw + (x - bounds.MinX)) * bpp
				copy(tmp[dp:dp+bpp], srcPx[sp:sp+bpp])
			}
		}
	}
	orphansRemoved := 0
	if cleanupOrphans {
		orphansRemoved = cleanupOrphanPixelsInPlace(sprite, tmp, bw, bh, bpp)
	}
	return trimRigBufferToCel(sprite, tmp, bounds.MinX, bounds.MinY, bw, bh, bpp), orphansRemoved
}

func uniqueSpriteLayerID(doc *Document, base string, used map[string]bool) string {
	if GetNode(doc, base) == nil && !used[base] {
		used[base] = true
		return base
	}
	for n := 2; ; n++ {
		cand := fmt.Sprintf("%s-%d", base, n)
		if GetNode(doc, cand) == nil && !used[cand] {
			used[cand] = true
			return cand
		}
	}
}

func stampSmearLine(buf []byte, w, h, bpp, x0, y0, x1, y1, thickness int, color []byte) {
	start := -((thickness - 1) / 2)
	put := func(cx, cy int) {
		for dy := range thickness {
			py := cy + start + dy
			if py < 0 || py >= h {
				continue
			}
			for dx := range thickness {
				px := cx + start + dx
				if px < 0 || px >= w {
					continue
				}
				o := (py*w + px) * bpp
				copy(buf[o:o+bpp], color[:bpp])
			}
		}
	}
	x, y := x0, y0
	dx := x1 - x0
	if dx < 0 {
		dx = -dx
	}
	dy := y1 - y0
	if dy > 0 {
		dy = -dy
	}
	sx := -1
	if x0 < x1 {
		sx = 1
	}
	sy := -1
	if y0 < y1 {
		sy = 1
	}
	err := dx + dy
	for {
		put(x, y)
		if x == x1 && y == y1 {
			break
		}
		e2 := 2 * err
		if e2 >= dy {
			err += dy
			x += sx
		}
		if e2 <= dx {
			err += dx
			y += sy
		}
	}
}

func BakeRigOps(doc *Document, spriteID string, opts BakeRigOptions) (*BakeRigPlan, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	rig := sprite.Obj("rig")
	if rig == nil {
		return nil, fmt.Errorf("sprite %q has no rig", spriteID)
	}
	nFrames := len(sprite.Arr("frames"))
	bpp := SpriteBytesPerPixel(sprite)
	var frames []int
	if opts.Frames != nil {
		if len(opts.Frames) == 0 {
			return nil, errors.New("frames cannot be empty")
		}
		seen := map[int]bool{}
		for _, f := range opts.Frames {
			if f < 0 || f >= nFrames {
				return nil, fmt.Errorf("frame %d does not exist; sprite %q has %d frame(s)", f, spriteID, nFrames)
			}
			if !seen[f] {
				seen[f] = true
				frames = append(frames, f)
			}
		}
		sort.Ints(frames)
	} else {
		frames = make([]int, nFrames)
		for i := range frames {
			frames[i] = i
		}
	}

	filter := opts.RotationFilter
	if filter == "" {
		filter = rig.Str("rotationFilter")
	}
	if filter == "" {
		filter = "nearest"
	}
	if filter != "nearest" && filter != "rotsprite" {
		return nil, fmt.Errorf("unknown rotationFilter %q", filter)
	}

	palLen := len(sprite.Arr("palette"))
	if opts.PostOutline != nil {
		if len(opts.PostOutline.Color) != bpp {
			return nil, fmt.Errorf("postOutline.color expects %d byte(s) for %s sprite", bpp, sprite.Str("colorMode"))
		}
		if bpp == 1 && int(opts.PostOutline.Color[0]) >= palLen {
			return nil, fmt.Errorf("postOutline palette index %d is out of range", opts.PostOutline.Color[0])
		}
		conn := opts.PostOutline.Connectivity
		if conn == 0 {
			conn = 4
		}
		if conn != 4 && conn != 8 {
			return nil, errors.New("postOutline.connectivity must be 4 or 8")
		}
	}

	boneSet := map[string]bool{}
	for _, raw := range rig.Arr("bones") {
		if bo, ok := raw.(*jsonv.Object); ok {
			boneSet[bo.Str("id")] = true
		}
	}
	for _, sm := range opts.Smear {
		if !boneSet[sm.BoneID] {
			return nil, fmt.Errorf("smear references unknown bone %q", sm.BoneID)
		}
		if len(sm.Color) != bpp {
			return nil, fmt.Errorf("smear.color expects %d byte(s) for %s sprite", bpp, sprite.Str("colorMode"))
		}
		if bpp == 1 && int(sm.Color[0]) >= palLen {
			return nil, fmt.Errorf("smear palette index %d is out of range", sm.Color[0])
		}
		th := sm.Thickness
		if th == 0 {
			th = 1
		}
		if th < 1 || th > 8 {
			return nil, errors.New("smear.thickness must be an integer from 1 to 8")
		}
		for _, f := range sm.Frames {
			if f < 0 || f >= nFrames {
				return nil, fmt.Errorf("smear frame %d does not exist; sprite %q has %d frame(s)", f, spriteID, nFrames)
			}
		}
	}

	allFrames := len(frames) == nFrames
	keepRig := !allFrames
	if opts.KeepRig != nil {
		keepRig = *opts.KeepRig
	}
	frameSet := map[int]bool{}
	frameTransforms := map[int]map[string]BoneDeltaTransform{}
	for _, f := range frames {
		frameSet[f] = true
		frameTransforms[f] = RigLayerTransforms(rig, f)
	}

	var ops []any
	bakedLayerSet := map[string]bool{}
	var bakedLayers []string
	addBakedLayer := func(lid string) {
		if !bakedLayerSet[lid] {
			bakedLayerSet[lid] = true
			bakedLayers = append(bakedLayers, lid)
		}
	}
	plannedByLayer := map[string]map[int]*jsonv.Object{}
	orphansRemoved := 0

	for _, lid := range sprite.Strings("children") {
		layer := GetNode(doc, lid)
		if layer == nil || layer.Str("type") != "sprite_layer" || !layer.Has("boneId") {
			continue
		}
		boneID := layer.Str("boneId")
		planned := map[int]*jsonv.Object{}
		plannedKeys := []int{}
		for _, f := range frames {
			t, ok := frameTransforms[f][boneID]
			if !ok || t.Identity {
				continue
			}
			cel := CelFor(layer, f)
			if cel == nil || !cel.Has("data") {
				continue
			}
			nextCel, rem := transformLayerCelEx(sprite, cel, t, filter, opts.CleanupOrphans)
			planned[f] = nextCel
			orphansRemoved += rem
			plannedKeys = append(plannedKeys, f)
		}
		plannedByLayer[lid] = planned
		cels := layer.Obj("cels")
		type preserveEntry struct {
			frame int
			cel   *jsonv.Object
		}
		var preserve []preserveEntry
		for _, k := range cels.Keys() {
			f, _ := strconv.Atoi(k)
			rawCel := cels.Obj(k)
			if rawCel == nil || !rawCel.Has("link") {
				continue
			}
			if _, isPlanned := planned[f]; isPlanned {
				continue
			}
			target := int(rawCel.Num("link"))
			if _, targetPlanned := planned[target]; !targetPlanned {
				continue
			}
			if src := cels.Obj(strconv.Itoa(target)); src != nil && src.Has("data") {
				preserve = append(preserve, preserveEntry{f, jsonv.NewObject("x", src.Num("x"), "y", src.Num("y"), "w", src.Num("w"), "h", src.Num("h"), "data", src.Str("data"))})
			}
		}
		sort.Slice(preserve, func(a, b int) bool { return preserve[a].frame < preserve[b].frame })

		var linkedPlanned, directPlanned []int
		sort.Ints(plannedKeys)
		for _, f := range plannedKeys {
			if raw := cels.Obj(strconv.Itoa(f)); raw != nil && raw.Has("link") {
				linkedPlanned = append(linkedPlanned, f)
			} else {
				directPlanned = append(directPlanned, f)
			}
		}

		emitPaint := func(frame int, next *jsonv.Object, unlink bool) {
			if next == nil {
				ops = append(ops, jsonv.NewObject("op", "paint", "id", lid, "frame", float64(frame), "cel", nil))
				return
			}
			op := jsonv.NewObject(
				"op", "paint",
				"id", lid,
				"frame", float64(frame),
				"cel", jsonv.NewObject("x", next.Num("x"), "y", next.Num("y"), "w", next.Num("w"), "h", next.Num("h")),
				"rect", next,
			)
			if unlink {
				op.Set("unlink", true)
			}
			ops = append(ops, op)
		}

		for _, p := range preserve {
			emitPaint(p.frame, p.cel, true)
		}
		for _, f := range linkedPlanned {
			emitPaint(f, planned[f], true)
			addBakedLayer(lid)
		}
		for _, f := range directPlanned {
			emitPaint(f, planned[f], false)
			addBakedLayer(lid)
		}
	}

	usedNewIDs := map[string]bool{}
	extraLayers := 0
	outlineLayerID := ""
	smearLayerID := ""
	W, H := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	var fillByte byte
	if bpp == 1 {
		if tv, _ := sprite.Get("transparentIndex"); tv != nil {
			fillByte = byte(tv.(float64))
		}
	}

	if opts.PostOutline != nil {
		conn := opts.PostOutline.Connectivity
		if conn == 0 {
			conn = 4
		}
		outlineCels := jsonv.NewObject()
		for _, f := range frames {
			mask := make([]byte, W*H)
			for _, lid := range sprite.Strings("children") {
				layer := GetNode(doc, lid)
				if layer == nil || layer.Str("type") != "sprite_layer" || !layer.Bool("visible") || layer.Bool("reference") {
					continue
				}
				var cel *jsonv.Object
				if pMap, ok := plannedByLayer[lid]; ok {
					if plannedCel, has := pMap[f]; has {
						cel = plannedCel
					} else {
						cel = CelFor(layer, f)
					}
				} else {
					cel = CelFor(layer, f)
				}
				if cel == nil || !cel.Has("data") {
					continue
				}
				px, msg := DecodeCel(cel, bpp)
				if msg != "" {
					continue
				}
				cx0, cy0, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
				for sy := range ch {
					gy := cy0 + sy
					if gy < 0 || gy >= H {
						continue
					}
					for sx := range cw {
						gx := cx0 + sx
						if gx < 0 || gx >= W {
							continue
						}
						if isOpaqueRaw(sprite, px, (sy*cw+sx)*bpp, bpp) {
							mask[gy*W+gx] = 1
						}
					}
				}
			}
			outBuf := make([]byte, W*H*bpp)
			if bpp == 1 && fillByte != 0 {
				for i := range outBuf {
					outBuf[i] = fillByte
				}
			}
			anyPx := false
			for y := range H {
				for x := range W {
					idx := y*W + x
					if mask[idx] != 0 {
						continue
					}
					touches := (x > 0 && mask[idx-1] != 0) ||
						(x+1 < W && mask[idx+1] != 0) ||
						(y > 0 && mask[idx-W] != 0) ||
						(y+1 < H && mask[idx+W] != 0)
					if !touches && conn == 8 {
						touches = (x > 0 && y > 0 && mask[idx-W-1] != 0) ||
							(x+1 < W && y > 0 && mask[idx-W+1] != 0) ||
							(x > 0 && y+1 < H && mask[idx+W-1] != 0) ||
							(x+1 < W && y+1 < H && mask[idx+W+1] != 0)
					}
					if !touches {
						continue
					}
					anyPx = true
					o := idx * bpp
					copy(outBuf[o:o+bpp], opts.PostOutline.Color[:bpp])
				}
			}
			if anyPx {
				if trimmed := trimRigBufferToCel(sprite, outBuf, 0, 0, W, H, bpp); trimmed != nil {
					outlineCels.Set(strconv.Itoa(f), trimmed)
				}
			}
		}
		if outlineCels.Len() > 0 {
			if len(sprite.Strings("children"))+extraLayers+1 > SpriteMaxLayers {
				return nil, fmt.Errorf("sprite %q cannot add Outline layer (limit is %d layers)", spriteID, SpriteMaxLayers)
			}
			outlineLayerID = uniqueSpriteLayerID(doc, spriteID+"-outline", usedNewIDs)
			extraLayers++
			ops = append(ops, jsonv.NewObject(
				"op", "create",
				"parentId", spriteID,
				"index", 0.0,
				"node", jsonv.NewObject(
					"type", "sprite_layer",
					"id", outlineLayerID,
					"name", "Outline",
					"cels", outlineCels,
				),
			))
		}
	}

	if len(opts.Smear) > 0 {
		worldCache := map[int]map[string]WorldBone{}
		worldOf := func(f int) map[string]WorldBone {
			if m, ok := worldCache[f]; ok {
				return m
			}
			ff := f
			list := RigWorldBones(rig, &ff)
			m := make(map[string]WorldBone, len(list))
			for _, wb := range list {
				m[wb.ID] = wb
			}
			worldCache[f] = m
			return m
		}
		smearBuffers := map[int][]byte{}
		bufFor := func(f int) []byte {
			if b, ok := smearBuffers[f]; ok {
				return b
			}
			b := make([]byte, W*H*bpp)
			if bpp == 1 && fillByte != 0 {
				for i := range b {
					b[i] = fillByte
				}
			}
			smearBuffers[f] = b
			return b
		}
		for _, sm := range opts.Smear {
			targetFrames := frames
			if len(sm.Frames) > 0 {
				seen := map[int]bool{}
				targetFrames = nil
				for _, f := range sm.Frames {
					if !seen[f] {
						seen[f] = true
						targetFrames = append(targetFrames, f)
					}
				}
				sort.Ints(targetFrames)
			}
			thickness := sm.Thickness
			if thickness == 0 {
				thickness = 1
			}
			for _, f := range targetFrames {
				if f <= 0 {
					continue
				}
				prev, okPrev := worldOf(f - 1)[sm.BoneID]
				cur, okCur := worldOf(f)[sm.BoneID]
				if !okPrev || !okCur {
					continue
				}
				x0 := int(math.Floor(prev.TipX + 0.5))
				y0 := int(math.Floor(prev.TipY + 0.5))
				x1 := int(math.Floor(cur.TipX + 0.5))
				y1 := int(math.Floor(cur.TipY + 0.5))
				if x0 == x1 && y0 == y1 {
					continue
				}
				buf := bufFor(f)
				da := shortestAngleDelta(prev.Rotation, cur.Rotation)
				if cur.Length > 0 && math.Abs(da) > 1 {
					steps := max(4, min(36, int(math.Ceil(math.Abs(da)/10))))
					lx, ly := x0, y0
					for s := 1; s <= steps; s++ {
						u := float64(s) / float64(steps)
						jx := prev.X + (cur.X-prev.X)*u
						jy := prev.Y + (cur.Y-prev.Y)*u
						cos, sin := RigTrigDeg(prev.Rotation + da*u)
						nx := int(math.Floor(jx + float64(cur.Length*cos) + 0.5))
						ny := int(math.Floor(jy + float64(cur.Length*sin) + 0.5))
						stampSmearLine(buf, W, H, bpp, lx, ly, nx, ny, thickness, sm.Color)
						lx, ly = nx, ny
					}
				} else {
					stampSmearLine(buf, W, H, bpp, x0, y0, x1, y1, thickness, sm.Color)
				}
			}
		}
		smearKeys := make([]int, 0, len(smearBuffers))
		for f := range smearBuffers {
			smearKeys = append(smearKeys, f)
		}
		sort.Ints(smearKeys)
		smearCels := jsonv.NewObject()
		for _, f := range smearKeys {
			if trimmed := trimRigBufferToCel(sprite, smearBuffers[f], 0, 0, W, H, bpp); trimmed != nil {
				smearCels.Set(strconv.Itoa(f), trimmed)
			}
		}
		if smearCels.Len() > 0 {
			if len(sprite.Strings("children"))+extraLayers+1 > SpriteMaxLayers {
				return nil, fmt.Errorf("sprite %q cannot add Smear layer (limit is %d layers)", spriteID, SpriteMaxLayers)
			}
			smearLayerID = uniqueSpriteLayerID(doc, spriteID+"-smear", usedNewIDs)
			ops = append(ops, jsonv.NewObject(
				"op", "create",
				"parentId", spriteID,
				"node", jsonv.NewObject(
					"type", "sprite_layer",
					"id", smearLayerID,
					"name", "Smear",
					"cels", smearCels,
				),
			))
		}
	}

	if !keepRig {
		for _, lid := range sprite.Strings("children") {
			if layer := GetNode(doc, lid); layer != nil && layer.Str("type") == "sprite_layer" && layer.Has("boneId") {
				ops = append(ops, jsonv.NewObject("op", "update", "id", lid, "props", jsonv.NewObject("boneId", nil)))
			}
		}
		ops = append(ops, jsonv.NewObject("op", "update", "id", spriteID, "props", jsonv.NewObject("rig", nil)))
	} else {
		nextPoses := jsonv.NewObject()
		changed := false
		if poses := rig.Obj("poses"); poses != nil {
			for _, k := range poses.Keys() {
				f, _ := strconv.Atoi(k)
				if frameSet[f] {
					changed = true
				} else {
					nextPoses.Set(k, jsonv.Clone(poses.Obj(k)))
				}
			}
		}
		if changed {
			nextRig := jsonv.NewObject("bones", jsonv.Clone(rig.Arr("bones")), "poses", nextPoses)
			if rf := rig.Str("rotationFilter"); rf != "" {
				nextRig.Set("rotationFilter", rf)
			}
			ops = append(ops, jsonv.NewObject("op", "update", "id", spriteID, "props", jsonv.NewObject("rig", nextRig)))
		}
	}
	if ops == nil {
		ops = []any{}
	}
	if bakedLayers == nil {
		bakedLayers = []string{}
	}
	return &BakeRigPlan{
		Ops:            ops,
		BakedFrames:    frames,
		BakedLayers:    bakedLayers,
		RigCleared:     !keepRig,
		OrphansRemoved: orphansRemoved,
		OutlineLayerID: outlineLayerID,
		SmearLayerID:   smearLayerID,
	}, nil
}
