package core

import (
	"bytes"
	"fmt"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const (
	SpriteOnionMaxSteps           = 8
	SpriteOnionDefaultBefore      = 1
	SpriteOnionDefaultAfter       = 1
	SpriteOnionDefaultOpacity     = 0.35
	SpriteOnionDefaultBeforeColor = "#e11d48"
	SpriteOnionDefaultAfterColor  = "#2563eb"
	SpriteAuditMaxSingleColors    = 16
)

type SpriteTagInfo struct {
	Name      string
	From      int
	To        int
	Direction string
	Repeat    *int
}

type SpritePlaySequenceResult struct {
	Frames          []int
	TotalDurationMs int
	FPS             float64
	Loop            bool
	Repeat          *int
	Tag             *SpriteTagInfo
}

type SpriteOnionOptions struct {
	Before         *int
	After          *int
	Opacity        *float64
	Tint           *bool
	BeforeColor    string
	AfterColor     string
	Loop           bool
	Tag            string
	IncludeCurrent *bool
}

type SpriteAuditOptions struct {
	Tag       string
	PlayOrder *bool
}

type SpriteStaticTransition struct {
	Step      int
	FromFrame int
	ToFrame   int
}

type SpriteClippedEdgeEntry struct {
	Frame int
	Edges []string
}

type SpritePivotDrift struct {
	BaseYMin           *int
	BaseYMax           *int
	BaseYRange         int
	MaxCenterStep      float64
	MaxCenterStepIndex *int
}

type SpriteAreaStability struct {
	EmptyFrames []int
	MinArea     int
	MaxArea     int
	AreaRatio   float64
	MinHeight   int
	MaxHeight   int
	HeightRatio float64
}

type SpritePaletteFlicker struct {
	OscillatingPixels     int
	SingleFrameColorCount int
	SingleFrameColors     []string
}

type SpriteLoopSeam struct {
	FromFrame     int
	ToFrame       int
	ChangedPixels int
	ChangedRatio  float64
	BaseYDelta    int
	CenterDelta   float64
}

type SpriteAnimationAudit struct {
	Frames            []int
	StaticTransitions []SpriteStaticTransition
	ClippedEdges      []SpriteClippedEdgeEntry
	PivotDrift        SpritePivotDrift
	AreaStability     SpriteAreaStability
	PaletteFlicker    SpritePaletteFlicker
	LoopSeam          *SpriteLoopSeam
}

func SpritePlayOrder(frames []int, direction string) []int {
	n := len(frames)
	rev := make([]int, n)
	for i := range frames {
		rev[i] = frames[n-1-i]
	}
	switch direction {
	case "reverse":
		return rev
	case "pingpong":
		if n < 3 {
			return append([]int{}, frames...)
		}
		return append(append([]int{}, frames...), rev[1:n-1]...)
	case "pingpong_reverse":
		if n < 3 {
			return rev
		}
		return append(append([]int{}, rev...), frames[1:n-1]...)
	}
	return append([]int{}, frames...)
}

func findSpriteTag(sprite *Node, tagName string) (*SpriteTagInfo, error) {
	tags := sprite.Arr("tags")
	names := make([]string, 0, len(tags))
	for _, raw := range tags {
		t, ok := raw.(*jsonv.Object)
		if !ok {
			continue
		}
		name := t.Str("name")
		names = append(names, name)
		if name != tagName {
			continue
		}
		dir := t.Str("direction")
		if dir == "" {
			dir = "forward"
		}
		info := &SpriteTagInfo{
			Name:      name,
			From:      int(t.Num("from")),
			To:        int(t.Num("to")),
			Direction: dir,
		}
		if t.Has("repeat") {
			r := int(t.Num("repeat"))
			info.Repeat = &r
		}
		return info, nil
	}
	return nil, fmt.Errorf("sprite %q has no tag %q (tags: %s)", sprite.Str("id"), tagName, strings.Join(names, ", "))
}

func SpritePlaySequence(doc *Document, spriteID, tag string) (*SpritePlaySequenceResult, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	rawFrames := sprite.Arr("frames")
	count := len(rawFrames)
	var found *SpriteTagInfo
	var base []int
	if tag != "" {
		t, err := findSpriteTag(sprite, tag)
		if err != nil {
			return nil, err
		}
		found = t
		base = make([]int, 0, t.To-t.From+1)
		for i := t.From; i <= t.To && i < count; i++ {
			base = append(base, i)
		}
	} else {
		base = make([]int, count)
		for i := range count {
			base[i] = i
		}
	}
	dir := "forward"
	if found != nil {
		dir = found.Direction
	}
	order := SpritePlayOrder(base, dir)
	total := 0
	for _, f := range order {
		d := 100
		if f >= 0 && f < len(rawFrames) {
			if fo, ok := rawFrames[f].(*jsonv.Object); ok && fo.Has("duration") {
				d = int(fo.Num("duration"))
			}
		}
		total += d
	}
	fps := 0.0
	if total > 0 {
		fps = Round4(float64(len(order)*1000) / float64(total))
	}
	var repeat *int
	if found != nil && found.Repeat != nil {
		r := *found.Repeat
		repeat = &r
	}
	loop := repeat == nil || *repeat != 1
	return &SpritePlaySequenceResult{
		Frames:          order,
		TotalDurationMs: total,
		FPS:             fps,
		Loop:            loop,
		Repeat:          repeat,
		Tag:             found,
	}, nil
}

func parseHexRGB(hex, field string) ([3]int, error) {
	s := strings.TrimPrefix(strings.TrimSpace(hex), "#")
	if len(s) == 3 {
		s = string([]byte{s[0], s[0], s[1], s[1], s[2], s[2]})
	}
	if len(s) != 6 {
		return [3]int{}, fmt.Errorf("%s %q must be #rgb or #rrggbb", field, hex)
	}
	n, err := strconv.ParseUint(s, 16, 32)
	if err != nil {
		return [3]int{}, fmt.Errorf("%s %q must be #rgb or #rrggbb", field, hex)
	}
	return [3]int{int((n >> 16) & 255), int((n >> 8) & 255), int(n & 255)}, nil
}

func compositeOnionLayer(out, src []byte, gAlpha int, tintRGB *[3]int) {
	for i := 0; i < len(src); i += 4 {
		sa := int(src[i+3])
		if sa == 0 {
			continue
		}
		a := sa
		if gAlpha != 255 {
			a = div255(sa * gAlpha)
		}
		if a == 0 {
			continue
		}
		r, g, b := int(src[i]), int(src[i+1]), int(src[i+2])
		if tintRGB != nil {
			r = (r*90 + tintRGB[0]*165 + 127) / 255
			g = (g*90 + tintRGB[1]*165 + 127) / 255
			b = (b*90 + tintRGB[2]*165 + 127) / 255
		}
		da := int(out[i+3])
		if da == 0 {
			out[i] = byte(r)
			out[i+1] = byte(g)
			out[i+2] = byte(b)
			out[i+3] = byte(a)
		} else {
			t := div255(da * (255 - a))
			oa := a + t
			out[i] = byte((r*a + int(out[i])*t + (oa >> 1)) / oa)
			out[i+1] = byte((g*a + int(out[i+1])*t + (oa >> 1)) / oa)
			out[i+2] = byte((b*a + int(out[i+2])*t + (oa >> 1)) / oa)
			out[i+3] = byte(oa)
		}
	}
}

func SpriteOnionRaster(doc *Document, spriteID string, frame float64, opts *SpriteOnionOptions) (*SpriteRasterResult, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	frames := sprite.Arr("frames")
	if math.Trunc(frame) != frame || frame < 0 || int(frame) >= len(frames) {
		return nil, fmt.Errorf("frame %s does not exist; sprite %q has %d frame(s)", jsonv.FormatNumber(frame), spriteID, len(frames))
	}
	f := int(frame)
	before := SpriteOnionDefaultBefore
	after := SpriteOnionDefaultAfter
	opacity := SpriteOnionDefaultOpacity
	tint := true
	beforeColor := SpriteOnionDefaultBeforeColor
	afterColor := SpriteOnionDefaultAfterColor
	loop := false
	tag := ""
	includeCurrent := true
	if opts != nil {
		if opts.Before != nil {
			before = *opts.Before
		}
		if opts.After != nil {
			after = *opts.After
		}
		if opts.Opacity != nil {
			opacity = *opts.Opacity
		}
		if opts.Tint != nil {
			tint = *opts.Tint
		}
		if opts.BeforeColor != "" {
			beforeColor = opts.BeforeColor
		}
		if opts.AfterColor != "" {
			afterColor = opts.AfterColor
		}
		loop = opts.Loop
		tag = opts.Tag
		if opts.IncludeCurrent != nil {
			includeCurrent = *opts.IncludeCurrent
		}
	}
	if before < 0 || before > SpriteOnionMaxSteps {
		return nil, fmt.Errorf("onion.before must be an integer from 0 to %d", SpriteOnionMaxSteps)
	}
	if after < 0 || after > SpriteOnionMaxSteps {
		return nil, fmt.Errorf("onion.after must be an integer from 0 to %d", SpriteOnionMaxSteps)
	}
	if math.IsNaN(opacity) || math.IsInf(opacity, 0) || opacity < 0.05 || opacity > 0.95 {
		return nil, fmt.Errorf("onion.opacity must be a number from 0.05 to 0.95")
	}
	var beforeRGB, afterRGB *[3]int
	if tint {
		br, err := parseHexRGB(beforeColor, "onion.beforeColor")
		if err != nil {
			return nil, err
		}
		ar, err := parseHexRGB(afterColor, "onion.afterColor")
		if err != nil {
			return nil, err
		}
		beforeRGB = &br
		afterRGB = &ar
	}
	minF, maxF := 0, len(frames)-1
	if tag != "" {
		t, err := findSpriteTag(sprite, tag)
		if err != nil {
			return nil, err
		}
		minF = t.From
		maxF = min(t.To, len(frames)-1)
	}
	span := maxF - minF + 1
	w, h := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	if (before == 0 && after == 0) || span <= 1 || f < minF || f > maxF {
		if !includeCurrent {
			return &SpriteRasterResult{Width: w, Height: h, Data: make([]byte, w*h*4)}, nil
		}
		return SpriteRaster(doc, spriteID, frame)
	}
	neighbor := func(delta int) (int, bool) {
		raw := f + delta
		if raw >= minF && raw <= maxF {
			return raw, true
		}
		if !loop {
			return 0, false
		}
		wrapped := minF + (((raw-minF)%span + span) % span)
		if wrapped == f {
			return 0, false
		}
		return wrapped, true
	}
	cache := map[int]*SpriteRasterResult{}
	rasterOf := func(idx int) (*SpriteRasterResult, error) {
		if r, ok := cache[idx]; ok {
			return r, nil
		}
		r, err := SpriteRaster(doc, spriteID, float64(idx))
		if err != nil {
			return nil, err
		}
		cache[idx] = r
		return r, nil
	}
	baseA := int(math.Floor(opacity*255 + 0.5))
	out := make([]byte, w*h*4)

	for d := before; d >= 1; d-- {
		nf, ok := neighbor(-d)
		if !ok {
			continue
		}
		r, err := rasterOf(nf)
		if err != nil {
			return nil, err
		}
		gAlpha := max(1, (baseA*(before+1-d))/before)
		compositeOnionLayer(out, r.Data, gAlpha, beforeRGB)
	}
	for d := after; d >= 1; d-- {
		nf, ok := neighbor(d)
		if !ok {
			continue
		}
		r, err := rasterOf(nf)
		if err != nil {
			return nil, err
		}
		gAlpha := max(1, (baseA*(after+1-d))/after)
		compositeOnionLayer(out, r.Data, gAlpha, afterRGB)
	}
	if includeCurrent {
		cur, err := rasterOf(f)
		if err != nil {
			return nil, err
		}
		compositeOnionLayer(out, cur.Data, 255, nil)
	}
	return &SpriteRasterResult{Width: w, Height: h, Data: out}, nil
}

func SpriteOnionFrameDoc(doc *Document, frame int, opts *SpriteOnionOptions, spriteID string) (*Document, error) {
	if opts == nil {
		return SpriteFrameDoc(doc, frame), nil
	}
	var nodes *jsonv.Object
	src := Nodes(doc)
	for _, id := range src.Keys() {
		n := src.Obj(id)
		if n == nil || n.Str("type") != "sprite" {
			continue
		}
		if spriteID != "" && id != spriteID {
			continue
		}
		f := max(0, min(frame, len(n.Arr("frames"))-1))
		useOpts := *opts
		if useOpts.Tag != "" && spriteID == "" {
			if _, err := findSpriteTag(n, useOpts.Tag); err != nil {
				useOpts.Tag = ""
			}
		}
		r, err := SpriteOnionRaster(doc, id, float64(f), &useOpts)
		if err != nil {
			return nil, err
		}
		if nodes == nil {
			nodes = src.Spread()
		}
		layerID := id + "-__onion"
		for nodes.Has(layerID) {
			layerID += "_"
		}
		cel := jsonv.NewObject("x", 0.0, "y", 0.0, "w", float64(r.Width), "h", float64(r.Height), "data", EncodeCel(r.Data, 4))
		layer := jsonv.NewObject(
			"id", layerID,
			"name", "Onion",
			"parentId", id,
			"type", "sprite_layer",
			"opacity", 1.0,
			"visible", true,
			"locked", false,
			"cels", jsonv.NewObject("0", cel),
		)
		ns := n.Spread()
		ns.Set("colorMode", "rgba")
		ns.Set("transparentIndex", nil)
		ns.Set("children", []any{layerID})
		ns.Delete("rig")
		nodes.Set(id, ns)
		nodes.Set(layerID, layer)
	}
	if nodes == nil {
		return doc, nil
	}
	out := doc.Spread()
	out.Set("nodes", nodes)
	return out, nil
}

func rgbaKeyHex(key uint32) string {
	r := byte((key >> 24) & 255)
	g := byte((key >> 16) & 255)
	b := byte((key >> 8) & 255)
	a := byte(key & 255)
	if a == 255 {
		return fmt.Sprintf("#%02x%02x%02x", r, g, b)
	}
	return fmt.Sprintf("#%02x%02x%02x%02x", r, g, b, a)
}

type auditFrameStats struct {
	area   int
	baseY  int
	height int
	cx     float64
	cy     float64
}

func SpriteAuditAnimation(doc *Document, spriteID string, opts SpriteAuditOptions) (*SpriteAnimationAudit, error) {
	sprite := GetNode(doc, spriteID)
	if sprite == nil || sprite.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", spriteID)
	}
	seq, err := SpritePlaySequence(doc, spriteID, opts.Tag)
	if err != nil {
		return nil, err
	}
	playOrder := true
	if opts.PlayOrder != nil {
		playOrder = *opts.PlayOrder
	}
	var frames []int
	rawFrames := sprite.Arr("frames")
	if playOrder {
		frames = seq.Frames
	} else if seq.Tag != nil {
		frames = make([]int, 0, seq.Tag.To-seq.Tag.From+1)
		for i := seq.Tag.From; i <= seq.Tag.To && i < len(rawFrames); i++ {
			frames = append(frames, i)
		}
	} else {
		frames = make([]int, len(rawFrames))
		for i := range frames {
			frames[i] = i
		}
	}

	w, h := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
	seenUnique := map[int]bool{}
	uniqueFrames := make([]int, 0, len(frames))
	for _, f := range frames {
		if !seenUnique[f] {
			seenUnique[f] = true
			uniqueFrames = append(uniqueFrames, f)
		}
	}
	sort.Ints(uniqueFrames)

	rasters := make(map[int]*SpriteRasterResult, len(uniqueFrames))
	stats := make(map[int]auditFrameStats, len(uniqueFrames))
	clippedEdges := []SpriteClippedEdgeEntry{}
	emptyFrames := []int{}

	colorFrameCount := map[uint32]int{}
	colorLastFrame := map[uint32]int{}

	var baseYMin, baseYMax *int
	minArea, maxArea := math.MaxInt, 0
	minHeight, maxHeight := math.MaxInt, 0

	for _, f := range uniqueFrames {
		r, err := SpriteRaster(doc, spriteID, float64(f))
		if err != nil {
			return nil, err
		}
		rasters[f] = r
		data := r.Data
		area, sumX, sumY := 0, 0, 0
		minX, maxX := w, -1
		minY, maxY := h, -1

		for y := range h {
			rowOff := y * w * 4
			for x := range w {
				o := rowOff + x*4
				a := data[o+3]
				if a == 0 {
					continue
				}
				area++
				sumX += x
				sumY += y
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
				key := uint32(data[o])<<24 | uint32(data[o+1])<<16 | uint32(data[o+2])<<8 | uint32(a)
				if last, ok := colorLastFrame[key]; !ok || last != f {
					colorLastFrame[key] = f
					colorFrameCount[key]++
				}
			}
		}

		if area == 0 {
			emptyFrames = append(emptyFrames, f)
			stats[f] = auditFrameStats{}
		} else {
			height := maxY - minY + 1
			cx := float64(sumX) / float64(area)
			cy := float64(sumY) / float64(area)
			stats[f] = auditFrameStats{area: area, baseY: maxY, height: height, cx: cx, cy: cy}
			if baseYMin == nil || maxY < *baseYMin {
				v := maxY
				baseYMin = &v
			}
			if baseYMax == nil || maxY > *baseYMax {
				v := maxY
				baseYMax = &v
			}
			if area < minArea {
				minArea = area
			}
			if area > maxArea {
				maxArea = area
			}
			if height < minHeight {
				minHeight = height
			}
			if height > maxHeight {
				maxHeight = height
			}

			edges := []string{}
			if minY == 0 {
				edges = append(edges, "top")
			}
			if maxX == w-1 {
				edges = append(edges, "right")
			}
			if maxY == h-1 {
				edges = append(edges, "bottom")
			}
			if minX == 0 {
				edges = append(edges, "left")
			}
			if len(edges) > 0 {
				clippedEdges = append(clippedEdges, SpriteClippedEdgeEntry{Frame: f, Edges: edges})
			}
		}
	}

	staticTransitions := []SpriteStaticTransition{}
	maxCenterStep := 0.0
	var maxCenterStepIndex *int
	for i := 1; i < len(frames); i++ {
		fPrev, fCur := frames[i-1], frames[i]
		if fPrev == fCur || bytes.Equal(rasters[fPrev].Data, rasters[fCur].Data) {
			staticTransitions = append(staticTransitions, SpriteStaticTransition{Step: i, FromFrame: fPrev, ToFrame: fCur})
		}
		sPrev, sCur := stats[fPrev], stats[fCur]
		if sPrev.area > 0 && sCur.area > 0 {
			dx := sCur.cx - sPrev.cx
			dy := sCur.cy - sPrev.cy
			dist := Round4(math.Sqrt(dx*dx + dy*dy))
			if dist > maxCenterStep {
				maxCenterStep = dist
				idx := i
				maxCenterStepIndex = &idx
			}
		}
	}

	oscillatingPixels := 0
	if len(frames) >= 3 {
		totalPixels := w * h
		oscillated := make([]byte, totalPixels)
		for i := 1; i < len(frames)-1; i++ {
			fPrev, fCur, fNext := frames[i-1], frames[i], frames[i+1]
			if fPrev == fCur || fCur == fNext || fPrev == fNext {
				continue
			}
			dPrev, dCur, dNext := rasters[fPrev].Data, rasters[fCur].Data, rasters[fNext].Data
			for p := range totalPixels {
				if oscillated[p] != 0 {
					continue
				}
				o := p * 4
				aPrev, aCur, aNext := dPrev[o+3], dCur[o+3], dNext[o+3]
				if aPrev == 0 || aCur == 0 || aNext == 0 {
					continue
				}
				if dPrev[o] == dNext[o] && dPrev[o+1] == dNext[o+1] && dPrev[o+2] == dNext[o+2] && aPrev == aNext &&
					(dCur[o] != dPrev[o] || dCur[o+1] != dPrev[o+1] || dCur[o+2] != dPrev[o+2] || aCur != aPrev) {
					oscillated[p] = 1
					oscillatingPixels++
				}
			}
		}
	}

	singleHexes := []string{}
	if len(uniqueFrames) >= 2 {
		for key, count := range colorFrameCount {
			if count == 1 {
				singleHexes = append(singleHexes, rgbaKeyHex(key))
			}
		}
		slices.Sort(singleHexes)
	}
	cappedSingles := singleHexes
	if len(cappedSingles) > SpriteAuditMaxSingleColors {
		cappedSingles = cappedSingles[:SpriteAuditMaxSingleColors]
	}

	var loopSeam *SpriteLoopSeam
	if seq.Loop && len(frames) >= 2 {
		fromFrame, toFrame := frames[len(frames)-1], frames[0]
		dFrom, dTo := rasters[fromFrame].Data, rasters[toFrame].Data
		unionOpaque, changedPixels := 0, 0
		for o := 0; o < len(dFrom); o += 4 {
			aFrom, aTo := dFrom[o+3], dTo[o+3]
			if aFrom == 0 && aTo == 0 {
				continue
			}
			unionOpaque++
			if dFrom[o] != dTo[o] || dFrom[o+1] != dTo[o+1] || dFrom[o+2] != dTo[o+2] || aFrom != aTo {
				changedPixels++
			}
		}
		sFrom, sTo := stats[fromFrame], stats[toFrame]
		baseYDelta, centerDelta := 0, 0.0
		if sFrom.area > 0 && sTo.area > 0 {
			d := sFrom.baseY - sTo.baseY
			if d < 0 {
				d = -d
			}
			baseYDelta = d
			dx := sFrom.cx - sTo.cx
			dy := sFrom.cy - sTo.cy
			centerDelta = Round4(math.Sqrt(dx*dx + dy*dy))
		}
		changedRatio := 0.0
		if unionOpaque > 0 {
			changedRatio = Round4(float64(changedPixels) / float64(unionOpaque))
		}
		loopSeam = &SpriteLoopSeam{
			FromFrame:     fromFrame,
			ToFrame:       toFrame,
			ChangedPixels: changedPixels,
			ChangedRatio:  changedRatio,
			BaseYDelta:    baseYDelta,
			CenterDelta:   centerDelta,
		}
	}

	baseYRange := 0
	if baseYMin != nil && baseYMax != nil {
		baseYRange = *baseYMax - *baseYMin
	}
	hasNonEmpty := maxArea > 0
	outMinArea, areaRatio := 0, 1.0
	outMinHeight, heightRatio := 0, 1.0
	if hasNonEmpty {
		outMinArea = minArea
		areaRatio = Round4(float64(minArea) / float64(maxArea))
		outMinHeight = minHeight
		heightRatio = Round4(float64(minHeight) / float64(maxHeight))
	}

	return &SpriteAnimationAudit{
		Frames:            frames,
		StaticTransitions: staticTransitions,
		ClippedEdges:      clippedEdges,
		PivotDrift: SpritePivotDrift{
			BaseYMin:           baseYMin,
			BaseYMax:           baseYMax,
			BaseYRange:         baseYRange,
			MaxCenterStep:      maxCenterStep,
			MaxCenterStepIndex: maxCenterStepIndex,
		},
		AreaStability: SpriteAreaStability{
			EmptyFrames: emptyFrames,
			MinArea:     outMinArea,
			MaxArea:     maxArea,
			AreaRatio:   areaRatio,
			MinHeight:   outMinHeight,
			MaxHeight:   maxHeight,
			HeightRatio: heightRatio,
		},
		PaletteFlicker: SpritePaletteFlicker{
			OscillatingPixels:     oscillatingPixels,
			SingleFrameColorCount: len(singleHexes),
			SingleFrameColors:     cappedSingles,
		},
		LoopSeam: loopSeam,
	}, nil
}

func (a *SpriteAnimationAudit) ToObject() *jsonv.Object {
	framesArr := make([]any, len(a.Frames))
	for i, f := range a.Frames {
		framesArr[i] = float64(f)
	}
	staticArr := make([]any, len(a.StaticTransitions))
	for i, st := range a.StaticTransitions {
		staticArr[i] = jsonv.NewObject("step", float64(st.Step), "fromFrame", float64(st.FromFrame), "toFrame", float64(st.ToFrame))
	}
	clippedArr := make([]any, len(a.ClippedEdges))
	for i, ce := range a.ClippedEdges {
		edges := make([]any, len(ce.Edges))
		for j, e := range ce.Edges {
			edges[j] = e
		}
		clippedArr[i] = jsonv.NewObject("frame", float64(ce.Frame), "edges", edges)
	}
	var baseYMin, baseYMax, maxCenterIdx any
	if a.PivotDrift.BaseYMin != nil {
		baseYMin = float64(*a.PivotDrift.BaseYMin)
	}
	if a.PivotDrift.BaseYMax != nil {
		baseYMax = float64(*a.PivotDrift.BaseYMax)
	}
	if a.PivotDrift.MaxCenterStepIndex != nil {
		maxCenterIdx = float64(*a.PivotDrift.MaxCenterStepIndex)
	}
	pivotObj := jsonv.NewObject(
		"baseYMin", baseYMin,
		"baseYMax", baseYMax,
		"baseYRange", float64(a.PivotDrift.BaseYRange),
		"maxCenterStep", a.PivotDrift.MaxCenterStep,
		"maxCenterStepIndex", maxCenterIdx,
	)
	emptyArr := make([]any, len(a.AreaStability.EmptyFrames))
	for i, f := range a.AreaStability.EmptyFrames {
		emptyArr[i] = float64(f)
	}
	areaObj := jsonv.NewObject(
		"emptyFrames", emptyArr,
		"minArea", float64(a.AreaStability.MinArea),
		"maxArea", float64(a.AreaStability.MaxArea),
		"areaRatio", a.AreaStability.AreaRatio,
		"minHeight", float64(a.AreaStability.MinHeight),
		"maxHeight", float64(a.AreaStability.MaxHeight),
		"heightRatio", a.AreaStability.HeightRatio,
	)
	singlesArr := make([]any, len(a.PaletteFlicker.SingleFrameColors))
	for i, c := range a.PaletteFlicker.SingleFrameColors {
		singlesArr[i] = c
	}
	flickerObj := jsonv.NewObject(
		"oscillatingPixels", float64(a.PaletteFlicker.OscillatingPixels),
		"singleFrameColorCount", float64(a.PaletteFlicker.SingleFrameColorCount),
		"singleFrameColors", singlesArr,
	)
	var seam any
	if a.LoopSeam != nil {
		seam = jsonv.NewObject(
			"fromFrame", float64(a.LoopSeam.FromFrame),
			"toFrame", float64(a.LoopSeam.ToFrame),
			"changedPixels", float64(a.LoopSeam.ChangedPixels),
			"changedRatio", a.LoopSeam.ChangedRatio,
			"baseYDelta", float64(a.LoopSeam.BaseYDelta),
			"centerDelta", a.LoopSeam.CenterDelta,
		)
	}
	return jsonv.NewObject(
		"frames", framesArr,
		"staticTransitions", staticArr,
		"clippedEdges", clippedArr,
		"pivotDrift", pivotObj,
		"areaStability", areaObj,
		"paletteFlicker", flickerObj,
		"loopSeam", seam,
	)
}
