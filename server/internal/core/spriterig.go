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

type BakeRigOptions struct {
	Frames  []int // nil = all frames
	KeepRig *bool // nil = !allFrames
}

type BakeRigPlan struct {
	Ops         []any
	BakedFrames []int
	BakedLayers []string
	RigCleared  bool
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

func TransformLayerCel(sprite *Node, cel *jsonv.Object, t BoneDeltaTransform) *jsonv.Object {
	if cel == nil || !cel.Has("data") {
		return nil
	}
	W, H := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	bpp := SpriteBytesPerPixel(sprite)
	srcPx, msg := DecodeCel(cel, bpp)
	if msg != "" {
		return nil
	}
	cx0, cy0, cw, ch := int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))
	bounds, ok := TransformedCelBounds(cx0, cy0, cw, ch, t, W, H)
	if !ok {
		return nil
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
	tightMinX, tightMaxX := bw, -1
	tightMinY, tightMaxY := bh, -1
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
			lx, ly := x-bounds.MinX, y-bounds.MinY
			dp := (ly*bw + lx) * bpp
			copy(tmp[dp:dp+bpp], srcPx[sp:sp+bpp])
			if lx < tightMinX {
				tightMinX = lx
			}
			if lx > tightMaxX {
				tightMaxX = lx
			}
			if ly < tightMinY {
				tightMinY = ly
			}
			if ly > tightMaxY {
				tightMaxY = ly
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
		copy(outPx[ry*outW*bpp:(ry+1)*outW*bpp], tmp[srcOff:srcOff+outW*bpp])
	}
	return jsonv.NewObject(
		"x", float64(bounds.MinX+tightMinX),
		"y", float64(bounds.MinY+tightMinY),
		"w", float64(outW),
		"h", float64(outH),
		"data", EncodeCel(outPx, bpp),
	)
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
			planned[f] = TransformLayerCel(sprite, cel, t)
			plannedKeys = append(plannedKeys, f)
		}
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
			ops = append(ops, jsonv.NewObject("op", "update", "id", spriteID, "props", jsonv.NewObject("rig", jsonv.NewObject("bones", jsonv.Clone(rig.Arr("bones")), "poses", nextPoses))))
		}
	}
	if ops == nil {
		ops = []any{}
	}
	if bakedLayers == nil {
		bakedLayers = []string{}
	}
	return &BakeRigPlan{
		Ops:         ops,
		BakedFrames: frames,
		BakedLayers: bakedLayers,
		RigCleared:  !keepRig,
	}, nil
}
