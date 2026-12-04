package core

import (
	"errors"
	"fmt"
	"slices"
	"sort"
	"strconv"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type celBox struct{ x, y, w, h int }

type celGrid struct {
	celBox
	px []byte
}

type paintWrite struct {
	box celBox
	px  []byte
}

func spriteFill(sprite *Node) []byte {
	if sprite.Str("colorMode") != "indexed" {
		return make([]byte, 4)
	}
	if v, ok := sprite.Get("transparentIndex"); ok && v != nil {
		return []byte{byte(v.(float64))}
	}
	return []byte{0}
}

func blankGrid(box celBox, fill []byte) *celGrid {
	bpp := len(fill)
	px := make([]byte, box.w*box.h*bpp)
	if slices.ContainsFunc(fill, func(b byte) bool { return b != 0 }) {
		for i := range box.w * box.h {
			copy(px[i*bpp:], fill)
		}
	}
	return &celGrid{box, px}
}

func reframeGrid(g *celGrid, box celBox, fill []byte) *celGrid {
	out := blankGrid(box, fill)
	if g == nil {
		return out
	}
	bpp := len(fill)
	x0 := max(g.x, box.x)
	x1 := min(g.x+g.w, box.x+box.w)
	for y := max(g.y, box.y); y < min(g.y+g.h, box.y+box.h); y++ {
		if x1 <= x0 {
			break
		}
		src := ((y-g.y)*g.w + (x0 - g.x)) * bpp
		copy(out.px[((y-box.y)*box.w+(x0-box.x))*bpp:], g.px[src:src+(x1-x0)*bpp])
	}
	return out
}

func gridOfCel(cel *jsonv.Object, bpp int) (*celGrid, error) {
	if cel == nil || !cel.Has("data") {
		return nil, nil
	}
	px, msg := DecodeCel(cel, bpp)
	if msg != "" {
		return nil, errors.New(msg)
	}
	return &celGrid{celBox{int(cel.Num("x")), int(cel.Num("y")), int(cel.Num("w")), int(cel.Num("h"))}, px}, nil
}

func unionBox(a, b celBox) celBox {
	x := min(a.x, b.x)
	y := min(a.y, b.y)
	return celBox{x, y, max(a.x+a.w, b.x+b.w) - x, max(a.y+a.h, b.y+b.h) - y}
}

func encodeGrid(g *celGrid, bpp int) *jsonv.Object {
	return jsonv.NewObject("x", float64(g.x), "y", float64(g.y), "w", float64(g.w), "h", float64(g.h), "data", EncodeCel(g.px, bpp))
}

func boxObject(b celBox) *jsonv.Object {
	return jsonv.NewObject("x", float64(b.x), "y", float64(b.y), "w", float64(b.w), "h", float64(b.h))
}

func spriteOfLayer(doc *Document, layer *Node) *Node {
	pid, _ := layer.Get("parentId")
	if s, ok := pid.(string); ok {
		if p := GetNode(doc, s); p != nil && p.Str("type") == "sprite" {
			return p
		}
	}
	return nil
}

func collectPaintWrites(sprite, op *jsonv.Object, bpp int, allowed []celBox) ([]paintWrite, error) {
	W := int(sprite.Num("gridWidth"))
	H := int(sprite.Num("gridHeight"))
	grid := fmt.Sprintf("%d×%d grid", W, H)
	fits := func(b celBox) bool {
		if b.x+b.w <= W && b.y+b.h <= H {
			return true
		}
		for _, a := range allowed {
			if b.x >= a.x && b.y >= a.y && b.x+b.w <= a.x+a.w && b.y+b.h <= a.y+a.h {
				return true
			}
		}
		return false
	}
	var writes []paintWrite
	for r, raw := range op.Arr("runs") {
		run := raw.(*jsonv.Object)
		values := run.Arr("values")
		if len(values)%bpp != 0 {
			return nil, fmt.Errorf("run %d: rgba values come in fours (r, g, b, a)", r)
		}
		n := len(values) / bpp
		x, y := int(run.Num("x")), int(run.Num("y"))
		if !fits(celBox{x, y, n, 1}) {
			return nil, fmt.Errorf("run %d reaches past the %s", r, grid)
		}
		px := make([]byte, len(values))
		for k, v := range values {
			px[k] = byte(v.(float64))
		}
		writes = append(writes, paintWrite{celBox{x, y, n, 1}, px})
	}
	if rect := op.Obj("rect"); rect != nil {
		b := celBox{int(rect.Num("x")), int(rect.Num("y")), int(rect.Num("w")), int(rect.Num("h"))}
		if !fits(b) {
			return nil, fmt.Errorf("rect reaches past the %s", grid)
		}
		px, msg := DecodeCel(rect, bpp)
		if msg != "" {
			return nil, fmt.Errorf("rect: %s", msg)
		}
		writes = append(writes, paintWrite{b, px})
	}
	return writes, nil
}

func paintDiffRuns(before, after *celGrid, fill []byte) []any {
	bpp := len(fill)
	value := func(x, y, k int) byte {
		if after == nil || x < after.x || y < after.y || x >= after.x+after.w || y >= after.y+after.h {
			return fill[k]
		}
		return after.px[((y-after.y)*after.w+(x-after.x))*bpp+k]
	}
	var runs []any
	for y := before.y; y < before.y+before.h; y++ {
		var run *jsonv.Object
		var values []any
		for x := before.x; x < before.x+before.w; x++ {
			p := ((y-before.y)*before.w + (x - before.x)) * bpp
			changed := false
			for k := range bpp {
				if before.px[p+k] != value(x, y, k) {
					changed = true
				}
			}
			if !changed {
				if run != nil {
					run.Set("values", values)
				}
				run = nil
				continue
			}
			if run == nil {
				run = jsonv.NewObject("x", float64(x), "y", float64(y))
				values = nil
				runs = append(runs, run)
			}
			for k := range bpp {
				values = append(values, float64(before.px[p+k]))
			}
		}
		if run != nil {
			run.Set("values", values)
		}
	}
	return runs
}

func ApplyPaint(doc *Document, op *jsonv.Object) ([]any, error) {
	id := op.Str("id")
	layer := GetNode(doc, id)
	if layer == nil || layer.Str("type") != "sprite_layer" {
		return nil, fmt.Errorf("%q is not a sprite layer", id)
	}
	sprite := spriteOfLayer(doc, layer)
	if sprite == nil {
		return nil, fmt.Errorf("sprite layer %q has no sprite", id)
	}
	frame := int(op.Num("frame"))
	frames := len(sprite.Arr("frames"))
	if frame >= frames {
		return nil, fmt.Errorf("frame %d does not exist; sprite %q has %d frame(s)", frame, sprite.Str("id"), frames)
	}
	bpp := SpriteBytesPerPixel(sprite)
	fill := spriteFill(sprite)
	key := strconv.Itoa(frame)
	cels := layer.Obj("cels")
	old := cels.Obj(key)
	oldLink := old != nil && old.Has("link")
	hasWrites := len(op.Arr("runs")) > 0 || op.Has("rect")
	if oldLink && !op.Bool("unlink") && hasWrites {
		return nil, fmt.Errorf("cel %s of %q links to frame %s; pass unlink: true to paint it", key, id, jsonv.FormatNumber(old.Num("link")))
	}
	var before, cur *celGrid
	var err error
	if !oldLink {
		if before, err = gridOfCel(old, bpp); err != nil {
			return nil, err
		}
		cur = before
	} else if op.Bool("unlink") {
		if cur, err = gridOfCel(cels.Obj(jsonv.FormatNumber(old.Num("link"))), bpp); err != nil {
			return nil, err
		}
	}
	var allowed []celBox
	if cur != nil {
		allowed = append(allowed, cur.celBox)
	}
	if c := op.Obj("cel"); c != nil && !c.Has("link") {
		allowed = append(allowed, celBox{int(c.Num("x")), int(c.Num("y")), int(c.Num("w")), int(c.Num("h"))})
	}
	writes, err := collectPaintWrites(sprite, op, bpp, allowed)
	if err != nil {
		return nil, err
	}
	if len(writes) > 0 {
		var box celBox
		if cur != nil {
			box = cur.celBox
		} else {
			box = writes[0].box
		}
		for _, w := range writes {
			box = unionBox(box, w.box)
		}
		if cur == nil || cur.celBox != box {
			cur = reframeGrid(cur, box, fill)
		} else {
			cur = &celGrid{cur.celBox, slices.Clone(cur.px)}
		}
		for _, w := range writes {
			for y := range w.box.h {
				copy(cur.px[((w.box.y-cur.y+y)*cur.w+(w.box.x-cur.x))*bpp:], w.px[y*w.box.w*bpp:(y+1)*w.box.w*bpp])
			}
		}
	}
	var next *jsonv.Object
	celV, hasCel := op.Get("cel")
	switch {
	case hasCel && celV == nil:
		next = nil
	case hasCel && celV.(*jsonv.Object).Has("link"):
		next = jsonv.NewObject("link", celV.(*jsonv.Object).Num("link"))
	case hasCel:
		c := celV.(*jsonv.Object)
		next = encodeGrid(reframeGrid(cur, celBox{int(c.Num("x")), int(c.Num("y")), int(c.Num("w")), int(c.Num("h"))}, fill), bpp)
	case cur != nil:
		next = encodeGrid(cur, bpp)
	default:
		next = old
	}
	layer = own(doc, id)
	nc := jsonv.Clone(layer.Obj("cels")).(*jsonv.Object)
	if next != nil {
		nc.Set(key, next)
	} else {
		nc.Delete(key)
	}
	layer.Set("cels", sortCels(nc))
	nextLink := next != nil && next.Has("link")
	if old == nil {
		if next != nil {
			return []any{jsonv.NewObject("op", "paint", "id", id, "frame", float64(frame), "cel", nil)}, nil
		}
		return []any{}, nil
	}
	if oldLink {
		if nextLink && next.Num("link") == old.Num("link") {
			return []any{}, nil
		}
		return []any{jsonv.NewObject("op", "paint", "id", id, "frame", float64(frame), "cel", jsonv.NewObject("link", old.Num("link")))}, nil
	}
	var after *celGrid
	if nextLink {
		after, err = gridOfCel(nc.Obj(jsonv.FormatNumber(next.Num("link"))), bpp)
	} else {
		after, err = gridOfCel(next, bpp)
	}
	if err != nil {
		return nil, err
	}
	inv := jsonv.NewObject("op", "paint", "id", id, "frame", float64(frame))
	if runs := paintDiffRuns(before, after, fill); len(runs) > 0 {
		inv.Set("runs", runs)
	}
	if nextLink {
		inv.Set("unlink", true)
	}
	if after == nil || after.celBox != before.celBox {
		inv.Set("cel", boxObject(before.celBox))
	}
	if inv.Len() > 3 {
		return []any{inv}, nil
	}
	return []any{}, nil
}

type celEntry struct {
	k   int
	cel *jsonv.Object
}

func sortCels(o *jsonv.Object) *jsonv.Object {
	var entries []celEntry
	for _, k := range o.Keys() {
		n, _ := strconv.Atoi(k)
		entries = append(entries, celEntry{n, o.Obj(k)})
	}
	return celsFrom(entries)
}

func celsFrom(entries []celEntry) *jsonv.Object {
	sort.SliceStable(entries, func(a, b int) bool { return entries[a].k < entries[b].k })
	out := jsonv.NewObject()
	for _, e := range entries {
		out.Set(strconv.Itoa(e.k), e.cel)
	}
	return out
}

func spriteLayerIDs(doc *Document, sprite *Node) []string {
	var out []string
	for _, id := range sprite.Strings("children") {
		if l := GetNode(doc, id); l != nil && l.Str("type") == "sprite_layer" {
			out = append(out, id)
		}
	}
	return out
}

func remapCels(doc *Document, sprite *Node, m func(int) int) {
	for _, id := range spriteLayerIDs(doc, sprite) {
		layer := own(doc, id)
		cels := layer.Obj("cels")
		var entries []celEntry
		for _, k := range cels.Keys() {
			n, _ := strconv.Atoi(k)
			c := cels.Obj(k)
			if c.Has("link") {
				c = jsonv.NewObject("link", float64(m(int(c.Num("link")))))
			}
			entries = append(entries, celEntry{m(n), c})
		}
		layer.Set("cels", celsFrom(entries))
	}
	if rig := sprite.Obj("rig"); rig != nil {
		if poses := rig.Obj("poses"); poses != nil {
			var entries []celEntry
			for _, k := range poses.Keys() {
				n, _ := strconv.Atoi(k)
				entries = append(entries, celEntry{m(n), poses.Obj(k)})
			}
			nr := rig.Spread()
			nr.Set("poses", celsFrom(entries))
			sprite.Set("rig", nr)
		}
	}
}

func frameDurations(sprite *Node, from, to int) []any {
	var out []any
	for _, f := range sprite.Arr("frames")[from:to] {
		out = append(out, f.(*jsonv.Object).Num("duration"))
	}
	return out
}

func insertSpriteFrames(doc *Document, sprite *Node, at int, durations []any) {
	count := len(durations)
	frames := sprite.Arr("frames")
	var next []any
	next = append(next, frames[:at]...)
	for _, d := range durations {
		next = append(next, jsonv.NewObject("duration", d))
	}
	next = append(next, frames[at:]...)
	sprite.Set("frames", next)
	var tags []any
	for _, raw := range sprite.Arr("tags") {
		t := jsonv.Clone(raw).(*jsonv.Object)
		if int(t.Num("from")) >= at {
			t.Set("from", t.Num("from")+float64(count))
		}
		if int(t.Num("to")) >= at {
			t.Set("to", t.Num("to")+float64(count))
		}
		tags = append(tags, t)
	}
	if tags == nil {
		tags = []any{}
	}
	sprite.Set("tags", tags)
	remapCels(doc, sprite, func(k int) int {
		if k >= at {
			return k + count
		}
		return k
	})
}

func ApplySpriteFrames(doc *Document, op *jsonv.Object) ([]any, error) {
	id := op.Str("id")
	if s := GetNode(doc, id); s == nil || s.Str("type") != "sprite" {
		return nil, fmt.Errorf("%q is not a sprite", id)
	}
	sprite := own(doc, id)
	n := len(sprite.Arr("frames"))
	count := 1
	if op.Has("count") {
		count = int(op.Num("count"))
	}
	at := int(op.Num("at"))
	action := op.Str("action")
	if op.Has("to") && action != "move" {
		return nil, errors.New("to is only for move")
	}
	if op.Has("durations") && action != "insert" {
		return nil, errors.New("durations is only for insert")
	}
	checkRange := func() error {
		if at+count > n {
			return fmt.Errorf("frames %d..%d do not exist; sprite %q has %d frame(s)", at, at+count-1, id, n)
		}
		return nil
	}
	checkCount := func(total int) error {
		if total > SpriteMaxFrames {
			return fmt.Errorf("sprite %q would have %d frames; the limit is %d", id, total, SpriteMaxFrames)
		}
		return nil
	}
	switch action {
	case "insert":
		if at > n {
			return nil, fmt.Errorf("insert at %d: sprite %q has %d frame(s)", at, id, n)
		}
		durations := op.Arr("durations")
		if op.Has("durations") && len(durations) != count {
			return nil, fmt.Errorf("durations has %d entries; count is %d", len(durations), count)
		}
		if err := checkCount(n + count); err != nil {
			return nil, err
		}
		if !op.Has("durations") {
			durations = make([]any, count)
			for i := range durations {
				durations[i] = float64(100)
			}
		}
		insertSpriteFrames(doc, sprite, at, durations)
		return []any{jsonv.NewObject("op", "sprite_frames", "id", id, "action", "delete", "at", float64(at), "count", float64(count))}, nil
	case "duplicate":
		if err := checkRange(); err != nil {
			return nil, err
		}
		if err := checkCount(n + count); err != nil {
			return nil, err
		}
		end := at + count
		var poseCopies []celEntry
		if rig := sprite.Obj("rig"); rig != nil {
			if poses := rig.Obj("poses"); poses != nil {
				for s := at; s < end; s++ {
					if p := poses.Obj(strconv.Itoa(s)); p != nil {
						poseCopies = append(poseCopies, celEntry{s + count, jsonv.Clone(p).(*jsonv.Object)})
					}
				}
			}
		}
		layers := spriteLayerIDs(doc, sprite)
		copies := make([][]celEntry, len(layers))
		for i, lid := range layers {
			cels := GetNode(doc, lid).Obj("cels")
			for s := at; s < end; s++ {
				c := cels.Obj(strconv.Itoa(s))
				if c == nil {
					continue
				}
				if c.Has("link") && int(c.Num("link")) >= at {
					c = jsonv.NewObject("link", c.Num("link")+float64(count))
				}
				copies[i] = append(copies[i], celEntry{s + count, c})
			}
		}
		insertSpriteFrames(doc, sprite, end, frameDurations(sprite, at, end))
		if rig := sprite.Obj("rig"); rig != nil && len(poseCopies) > 0 {
			poses := rig.Obj("poses")
			var entries []celEntry
			for _, k := range poses.Keys() {
				n, _ := strconv.Atoi(k)
				entries = append(entries, celEntry{n, poses.Obj(k)})
			}
			nr := rig.Spread()
			nr.Set("poses", celsFrom(append(entries, poseCopies...)))
			sprite.Set("rig", nr)
		}
		for i, lid := range layers {
			if len(copies[i]) == 0 {
				continue
			}
			layer := own(doc, lid)
			cels := layer.Obj("cels")
			var entries []celEntry
			for _, k := range cels.Keys() {
				n, _ := strconv.Atoi(k)
				entries = append(entries, celEntry{n, cels.Obj(k)})
			}
			layer.Set("cels", celsFrom(append(entries, copies[i]...)))
		}
		return []any{jsonv.NewObject("op", "sprite_frames", "id", id, "action", "delete", "at", float64(end), "count", float64(count))}, nil
	case "move":
		if !op.Has("to") {
			return nil, errors.New("move needs to (the first index of the frames after the move)")
		}
		if err := checkRange(); err != nil {
			return nil, err
		}
		to := int(op.Num("to"))
		if to > n-count {
			return nil, fmt.Errorf("move to %d: with %d frame(s) moved, the last start is %d", to, count, n-count)
		}
		if to == at {
			return []any{}, nil
		}
		order := make([]int, n)
		for i := range order {
			order[i] = i
		}
		block := slices.Clone(order[at : at+count])
		rest := slices.Delete(slices.Clone(order), at, at+count)
		order = slices.Insert(rest, to, block...)
		index := make([]int, n)
		frames := sprite.Arr("frames")
		next := make([]any, n)
		for i, old := range order {
			index[old] = i
			next[i] = frames[old]
		}
		sprite.Set("frames", next)
		remapCels(doc, sprite, func(k int) int { return index[k] })
		return []any{jsonv.NewObject("op", "sprite_frames", "id", id, "action", "move", "at", float64(to), "count", float64(count), "to", float64(at))}, nil
	default:
		if err := checkRange(); err != nil {
			return nil, err
		}
		if count >= n {
			return nil, fmt.Errorf("sprite %q needs at least one frame", id)
		}
		end := at + count
		gone := func(k int) bool { return k >= at && k < end }
		shift := func(k int) int {
			if k >= end {
				return k - count
			}
			return k
		}
		inverse := []any{jsonv.NewObject("op", "sprite_frames", "id", id, "action", "insert", "at", float64(at), "count", float64(count), "durations", frameDurations(sprite, at, end))}
		prevTags := sprite.Arr("tags")
		tags := []any{}
		for _, raw := range prevTags {
			t := jsonv.Clone(raw).(*jsonv.Object)
			from, to := int(t.Num("from")), int(t.Num("to"))
			switch {
			case from >= end:
				from -= count
			case from >= at:
				from = at
			}
			switch {
			case to >= end:
				to -= count
			case to >= at:
				to = at - 1
			}
			if from > to {
				continue
			}
			t.Set("from", float64(from))
			t.Set("to", float64(to))
			tags = append(tags, t)
		}
		if !jsonv.Equal(tags, prevTags) {
			inverse = append(inverse, jsonv.NewObject("op", "update", "id", id, "props", jsonv.NewObject("tags", prevTags)))
		}
		if prevRig := sprite.Obj("rig"); prevRig != nil {
			var entries []celEntry
			hadDeletedPose := false
			if poses := prevRig.Obj("poses"); poses != nil {
				for _, key := range poses.Keys() {
					k, _ := strconv.Atoi(key)
					if gone(k) {
						hadDeletedPose = true
					} else {
						entries = append(entries, celEntry{shift(k), poses.Obj(key)})
					}
				}
			}
			if hadDeletedPose {
				inverse = append(inverse, jsonv.NewObject("op", "update", "id", id, "props", jsonv.NewObject("rig", jsonv.Clone(prevRig))))
			}
			nr := prevRig.Spread()
			nr.Set("poses", celsFrom(entries))
			sprite.Set("rig", nr)
		}
		var layerInverse []any
		for _, lid := range spriteLayerIDs(doc, sprite) {
			layer := own(doc, lid)
			cels := layer.Obj("cels")
			restore := jsonv.NewObject()
			owner := map[int]int{}
			var entries []celEntry
			for _, key := range cels.Keys() {
				k, _ := strconv.Atoi(key)
				c := cels.Obj(key)
				if gone(k) {
					restore.Set("cels."+key, c)
					continue
				}
				if !c.Has("link") {
					entries = append(entries, celEntry{shift(k), c})
					continue
				}
				t := int(c.Num("link"))
				if !gone(t) {
					entries = append(entries, celEntry{shift(k), jsonv.NewObject("link", float64(shift(t)))})
					continue
				}
				restore.Set("cels."+key, c)
				if first, ok := owner[t]; ok {
					entries = append(entries, celEntry{shift(k), jsonv.NewObject("link", float64(shift(first)))})
				} else {
					owner[t] = k
					entries = append(entries, celEntry{shift(k), cels.Obj(strconv.Itoa(t))})
				}
			}
			layer.Set("cels", celsFrom(entries))
			if restore.Len() > 0 {
				layerInverse = append(layerInverse, jsonv.NewObject("op", "update", "id", lid, "props", restore))
			}
		}
		frames := sprite.Arr("frames")
		sprite.Set("frames", slices.Concat(slices.Clone(frames[:at]), frames[end:]))
		sprite.Set("tags", tags)
		return append(inverse, layerInverse...), nil
	}
}
