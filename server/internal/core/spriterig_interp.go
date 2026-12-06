package core

import (
	"fmt"
	"maps"
	"math"
	"sort"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type InterpolateRigOptions struct {
	Keyframes    *jsonv.Object // optional frame -> boneId -> { dx?, dy?, rotation? }
	Tag          string
	From         *int
	To           *int
	Easing       string
	Loop         bool
	LockBones    []string
	LinkCelsFrom *int
}

type InterpolateRigPlan struct {
	Ops                []any
	KeyframeIndices    []int
	InterpolatedFrames []int
	TouchedFrames      []int
	LinkedCels         int
}

func isValidRigEasing(easing string) bool {
	switch easing {
	case "linear", "ease-in", "ease-out", "ease-in-out", "overshoot":
		return true
	}
	return false
}

func evalRigEasing(easing string, t float64) float64 {
	switch easing {
	case "ease-in":
		return t * t
	case "ease-out":
		u := 1 - t
		return 1 - u*u
	case "ease-in-out":
		if t < 0.5 {
			return 2 * t * t
		}
		v := -2*t + 2
		return 1 - (v*v)/2
	case "overshoot":
		const c1 = 1.70158
		const c3 = c1 + 1
		u := t - 1
		return 1 + c3*u*u*u + c1*u*u
	default:
		return t
	}
}

func shortestAngleDelta(a, b float64) float64 {
	diff := math.Mod(b-a, 360)
	d := math.Mod(diff+540, 360) - 180
	if d == -180 && b > a {
		d = 180
	}
	return d
}

type rigBonePoseVals struct {
	dx  float64
	dy  float64
	rot float64
}

func cleanBonePoseObj(dx, dy, rot float64) *jsonv.Object {
	rdx := Round4(dx)
	rdy := Round4(dy)
	rrot := Round4(rot)
	o := jsonv.NewObject()
	if rdx != 0 {
		o.Set("dx", rdx)
	}
	if rdy != 0 {
		o.Set("dy", rdy)
	}
	if rrot != 0 {
		o.Set("rotation", rrot)
	}
	if o.Len() == 0 {
		return nil
	}
	return o
}

func parseFramePoseVals(pose *jsonv.Object) map[string]rigBonePoseVals {
	out := map[string]rigBonePoseVals{}
	if pose == nil {
		return out
	}
	for _, bid := range pose.Keys() {
		bo := pose.Obj(bid)
		if bo == nil {
			continue
		}
		v := rigBonePoseVals{
			dx:  Round4(bo.Num("dx")),
			dy:  Round4(bo.Num("dy")),
			rot: Round4(bo.Num("rotation")),
		}
		if v.dx != 0 || v.dy != 0 || v.rot != 0 {
			out[bid] = v
		}
	}
	return out
}

func clonePoseMap(src map[string]rigBonePoseVals) map[string]rigBonePoseVals {
	out := make(map[string]rigBonePoseVals, len(src))
	maps.Copy(out, src)
	return out
}

type rigBoneRef struct {
	id       string
	parentID string
	hasPar   bool
}

func topoBoneOrder(rawBones []any) []rigBoneRef {
	byID := make(map[string]rigBoneRef, len(rawBones))
	list := make([]rigBoneRef, 0, len(rawBones))
	for _, raw := range rawBones {
		bo := raw.(*jsonv.Object)
		pv, _ := bo.Get("parentId")
		ref := rigBoneRef{id: bo.Str("id")}
		if ps, ok := pv.(string); ok {
			ref.parentID = ps
			ref.hasPar = true
		}
		byID[ref.id] = ref
		list = append(list, ref)
	}
	visited := map[string]bool{}
	out := make([]rigBoneRef, 0, len(list))
	var visit func(b rigBoneRef)
	visit = func(b rigBoneRef) {
		if visited[b.id] {
			return
		}
		if b.hasPar {
			if par, ok := byID[b.parentID]; ok {
				visit(par)
			}
		}
		visited[b.id] = true
		out = append(out, b)
	}
	for _, b := range list {
		visit(b)
	}
	return out
}

func isDigits(s string) bool {
	if s == "" {
		return false
	}
	for i := range len(s) {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

func validateBonePoseObj(frame int, bid string, bo *jsonv.Object) error {
	if bo.Has("dx") {
		v := bo.Num("dx")
		if math.IsNaN(v) || math.IsInf(v, 0) || v < -10_000 || v > 10_000 {
			return fmt.Errorf("frame %d bone %q dx must be between -10000 and 10000", frame, bid)
		}
	}
	if bo.Has("dy") {
		v := bo.Num("dy")
		if math.IsNaN(v) || math.IsInf(v, 0) || v < -10_000 || v > 10_000 {
			return fmt.Errorf("frame %d bone %q dy must be between -10000 and 10000", frame, bid)
		}
	}
	if bo.Has("rotation") {
		v := bo.Num("rotation")
		if math.IsNaN(v) || math.IsInf(v, 0) || v < -3600 || v > 3600 {
			return fmt.Errorf("frame %d bone %q rotation must be between -3600 and 3600", frame, bid)
		}
	}
	return nil
}

func InterpolateRigOps(doc *Document, spriteID string, opts InterpolateRigOptions) (*InterpolateRigPlan, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	rig := sprite.Obj("rig")
	if rig == nil || len(rig.Arr("bones")) == 0 {
		return nil, fmt.Errorf("sprite %q has no rig", spriteID)
	}

	nFrames := len(sprite.Arr("frames"))
	if opts.Tag != "" && (opts.From != nil || opts.To != nil) {
		return nil, fmt.Errorf("pass tag or from/to, not both")
	}
	startFrame, endFrame := 0, nFrames-1
	if opts.Tag != "" {
		found, err := findSpriteTag(sprite, opts.Tag)
		if err != nil {
			return nil, err
		}
		startFrame = found.From
		endFrame = min(found.To, nFrames-1)
	} else {
		if opts.From != nil {
			startFrame = *opts.From
		}
		if opts.To != nil {
			endFrame = *opts.To
		}
	}
	if startFrame < 0 || startFrame >= nFrames {
		return nil, fmt.Errorf("from frame %d does not exist; sprite %q has %d frame(s)", startFrame, spriteID, nFrames)
	}
	if endFrame < startFrame || endFrame >= nFrames {
		return nil, fmt.Errorf("to frame %d must be an integer from %d to %d", endFrame, startFrame, nFrames-1)
	}

	easing := opts.Easing
	if easing == "" {
		easing = "linear"
	}
	if !isValidRigEasing(easing) {
		return nil, fmt.Errorf("unknown easing %q", easing)
	}

	rawBones := rig.Arr("bones")
	boneOrder := topoBoneOrder(rawBones)
	boneSet := make(map[string]bool, len(boneOrder))
	for _, b := range boneOrder {
		boneSet[b.id] = true
	}

	lockSet := map[string]bool{}
	for _, bid := range opts.LockBones {
		if !boneSet[bid] {
			return nil, fmt.Errorf("lockBones references unknown bone %q", bid)
		}
		lockSet[bid] = true
	}

	if opts.LinkCelsFrom != nil {
		if *opts.LinkCelsFrom < 0 || *opts.LinkCelsFrom >= nFrames {
			return nil, fmt.Errorf("linkCelsFrom frame %d does not exist; sprite %q has %d frame(s)", *opts.LinkCelsFrom, spriteID, nFrames)
		}
	}

	kfMap := map[int]map[string]rigBonePoseVals{}
	if opts.Keyframes != nil {
		for _, k := range opts.Keyframes.Keys() {
			f, err := strconv.Atoi(k)
			if !isDigits(k) || err != nil || f < startFrame || f > endFrame {
				return nil, fmt.Errorf("keyframe %s is outside range %d..%d", k, startFrame, endFrame)
			}
			rawPose := opts.Keyframes.Obj(k)
			if rawPose != nil {
				for _, bid := range rawPose.Keys() {
					if !boneSet[bid] {
						return nil, fmt.Errorf("frame %d references unknown bone %q", f, bid)
					}
					if bo := rawPose.Obj(bid); bo != nil {
						if err := validateBonePoseObj(f, bid, bo); err != nil {
							return nil, err
						}
					}
				}
			}
			kfMap[f] = parseFramePoseVals(rawPose)
		}
	} else if curPoses := rig.Obj("poses"); curPoses != nil {
		for _, k := range curPoses.Keys() {
			f, err := strconv.Atoi(k)
			if err != nil || f < startFrame || f > endFrame {
				continue
			}
			rawPose := curPoses.Obj(k)
			if rawPose == nil || rawPose.Len() == 0 {
				continue
			}
			kfMap[f] = parseFramePoseVals(rawPose)
		}
		if len(kfMap) == 1 {
			if _, hasStart := kfMap[startFrame]; !hasStart {
				kfMap[startFrame] = map[string]rigBonePoseVals{}
			}
		}
	}

	keyframeIndices := make([]int, 0, len(kfMap))
	for f := range kfMap {
		keyframeIndices = append(keyframeIndices, f)
	}
	sort.Ints(keyframeIndices)
	if len(keyframeIndices) < 2 {
		return nil, fmt.Errorf("interpolate_rig needs at least 2 keyframes in range %d..%d (found %d)", startFrame, endFrame, len(keyframeIndices))
	}

	generated := make(map[int]map[string]rigBonePoseVals, len(keyframeIndices))
	interpolatedFrames := []int{}
	for _, kf := range keyframeIndices {
		generated[kf] = clonePoseMap(kfMap[kf])
	}

	fillSegment := func(fA, fB, steps int, wrap bool) {
		poseA := kfMap[fA]
		poseB := kfMap[fB]
		span := endFrame - startFrame + 1
		for s := 1; s < steps; s++ {
			targetFrame := fA + s
			if wrap {
				targetFrame = startFrame + ((fA - startFrame + s) % span)
			}
			t := float64(s) / float64(steps)
			e := evalRigEasing(easing, t)
			framePose := map[string]rigBonePoseVals{}
			for _, b := range boneOrder {
				a, hasA := poseA[b.id]
				bp, hasB := poseB[b.id]
				if !hasA && !hasB {
					continue
				}
				dx := Round4(a.dx + (bp.dx-a.dx)*e)
				dy := Round4(a.dy + (bp.dy-a.dy)*e)
				rot := Round4(a.rot + shortestAngleDelta(a.rot, bp.rot)*e)
				if dx != 0 || dy != 0 || rot != 0 {
					framePose[b.id] = rigBonePoseVals{dx: dx, dy: dy, rot: rot}
				}
			}
			generated[targetFrame] = framePose
			interpolatedFrames = append(interpolatedFrames, targetFrame)
		}
	}

	for i := 0; i < len(keyframeIndices)-1; i++ {
		fA, fB := keyframeIndices[i], keyframeIndices[i+1]
		fillSegment(fA, fB, fB-fA, false)
	}
	if opts.Loop {
		firstKf := keyframeIndices[0]
		lastKf := keyframeIndices[len(keyframeIndices)-1]
		span := endFrame - startFrame + 1
		wrapSteps := firstKf + span - lastKf
		if wrapSteps > 1 {
			fillSegment(lastKf, firstKf, wrapSteps, true)
		}
	}

	sort.Ints(interpolatedFrames)
	touchedFrames := make([]int, 0, len(generated))
	for f := range generated {
		touchedFrames = append(touchedFrames, f)
	}
	sort.Ints(touchedFrames)

	if len(lockSet) > 0 {
		for _, f := range touchedFrames {
			pose := generated[f]
			worldDeltaRot := make(map[string]float64, len(boneOrder))
			for _, b := range boneOrder {
				parentDelta := 0.0
				if b.hasPar {
					parentDelta = worldDeltaRot[b.parentID]
				}
				cur := pose[b.id]
				if lockSet[b.id] {
					localRot := Round4(cur.rot - parentDelta)
					if cur.dx != 0 || cur.dy != 0 || localRot != 0 {
						pose[b.id] = rigBonePoseVals{dx: cur.dx, dy: cur.dy, rot: localRot}
					} else {
						delete(pose, b.id)
					}
					worldDeltaRot[b.id] = Round4(parentDelta + localRot)
				} else {
					worldDeltaRot[b.id] = Round4(parentDelta + cur.rot)
				}
			}
		}
	}

	mergedFrames := map[int]*jsonv.Object{}
	if curPoses := rig.Obj("poses"); curPoses != nil {
		for _, k := range curPoses.Keys() {
			f, err := strconv.Atoi(k)
			if err != nil {
				continue
			}
			if _, replaced := generated[f]; replaced {
				continue
			}
			if po := curPoses.Obj(k); po != nil && po.Len() > 0 {
				mergedFrames[f] = jsonv.Clone(po).(*jsonv.Object)
			}
		}
	}
	for _, f := range touchedFrames {
		p := generated[f]
		if len(p) == 0 {
			continue
		}
		frameObj := jsonv.NewObject()
		for _, raw := range rawBones {
			bid := raw.(*jsonv.Object).Str("id")
			if vals, ok := p[bid]; ok {
				if bo := cleanBonePoseObj(vals.dx, vals.dy, vals.rot); bo != nil {
					frameObj.Set(bid, bo)
				}
			}
		}
		if frameObj.Len() > 0 {
			mergedFrames[f] = frameObj
		}
	}

	allFrameKeys := make([]int, 0, len(mergedFrames))
	for f := range mergedFrames {
		allFrameKeys = append(allFrameKeys, f)
	}
	sort.Ints(allFrameKeys)
	nextPoses := jsonv.NewObject()
	for _, f := range allFrameKeys {
		nextPoses.Set(strconv.Itoa(f), mergedFrames[f])
	}

	nextRig := jsonv.NewObject("bones", jsonv.Clone(rawBones), "poses", nextPoses)
	if rf := rig.Str("rotationFilter"); rf != "" {
		nextRig.Set("rotationFilter", rf)
	}
	ops := []any{
		jsonv.NewObject("op", "update", "id", spriteID, "props", jsonv.NewObject(
			"rig", nextRig,
		)),
	}

	linkedCels := 0
	if opts.LinkCelsFrom != nil {
		srcFrame := *opts.LinkCelsFrom
		srcKey := strconv.Itoa(srcFrame)
		for _, lid := range sprite.Strings("children") {
			layer := GetNode(doc, lid)
			if layer == nil || layer.Str("type") != "sprite_layer" || !layer.Has("boneId") {
				continue
			}
			cels := layer.Obj("cels")
			srcCel := cels.Obj(srcKey)
			if srcCel == nil {
				continue
			}
			linkTarget := srcFrame
			if srcCel.Has("link") {
				linkTarget = int(srcCel.Num("link"))
			}
			for _, f := range touchedFrames {
				if f == srcFrame || cels.Obj(strconv.Itoa(f)) != nil {
					continue
				}
				ops = append(ops, jsonv.NewObject("op", "paint", "id", lid, "frame", float64(f), "cel", jsonv.NewObject("link", float64(linkTarget))))
				linkedCels++
			}
		}
	}

	return &InterpolateRigPlan{
		Ops:                ops,
		KeyframeIndices:    keyframeIndices,
		InterpolatedFrames: interpolatedFrames,
		TouchedFrames:      touchedFrames,
		LinkedCels:         linkedCels,
	}, nil
}
