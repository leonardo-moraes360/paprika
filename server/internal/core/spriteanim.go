package core

import (
	"fmt"
	"math"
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
	Before      *int
	After       *int
	Opacity     *float64
	Tint        *bool
	BeforeColor string
	AfterColor  string
	Loop        bool
	Tag         string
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
	if (before == 0 && after == 0) || span <= 1 || f < minF || f > maxF {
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
	w, h := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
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
	cur, err := rasterOf(f)
	if err != nil {
		return nil, err
	}
	compositeOnionLayer(out, cur.Data, 255, nil)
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
