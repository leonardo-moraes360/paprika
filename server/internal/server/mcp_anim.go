package server

import (
	"context"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/export"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	z "github.com/leonardo-moraes360/paprika/server/internal/zod"
)

func onionFieldSchema() z.Schema {
	return z.Optional(z.Union(z.Bool(), z.Object(
		z.Field{Name: "before", Schema: z.Optional(z.Int().Min(0).Max(core.SpriteOnionMaxSteps))},
		z.Field{Name: "after", Schema: z.Optional(z.Int().Min(0).Max(core.SpriteOnionMaxSteps))},
		z.Field{Name: "opacity", Schema: z.Optional(z.Number().Min(0.05).Max(0.95))},
		z.Field{Name: "tint", Schema: z.Optional(z.Bool())},
		z.Field{Name: "beforeColor", Schema: z.Optional(z.String().Min(4).Max(16))},
		z.Field{Name: "afterColor", Schema: z.Optional(z.String().Min(4).Max(16))},
		z.Field{Name: "loop", Schema: z.Optional(z.Bool())},
		z.Field{Name: "tag", Schema: z.Optional(z.String().Min(1).Max(100))},
	)))
}

func parseOnionArg(a *jsonv.Object) (*core.SpriteOnionOptions, error) {
	v, ok := a.Get("onion")
	if !ok || v == nil {
		return nil, nil
	}
	switch x := v.(type) {
	case bool:
		if !x {
			return nil, nil
		}
		return &core.SpriteOnionOptions{}, nil
	case *jsonv.Object:
		opts := &core.SpriteOnionOptions{
			BeforeColor: x.Str("beforeColor"),
			AfterColor:  x.Str("afterColor"),
			Loop:        x.Bool("loop"),
			Tag:         x.Str("tag"),
		}
		if x.Has("before") {
			n := int(x.Num("before"))
			opts.Before = &n
		}
		if x.Has("after") {
			n := int(x.Num("after"))
			opts.After = &n
		}
		if x.Has("opacity") {
			n := x.Num("opacity")
			opts.Opacity = &n
		}
		if x.Has("tint") {
			b := x.Bool("tint")
			opts.Tint = &b
		}
		return opts, nil
	default:
		return nil, fmt.Errorf("onion must be true, false or an options object")
	}
}

func onionSummaryObject(o *core.SpriteOnionOptions) *jsonv.Object {
	before := core.SpriteOnionDefaultBefore
	after := core.SpriteOnionDefaultAfter
	opacity := core.SpriteOnionDefaultOpacity
	tint := true
	if o.Before != nil {
		before = *o.Before
	}
	if o.After != nil {
		after = *o.After
	}
	if o.Opacity != nil {
		opacity = *o.Opacity
	}
	if o.Tint != nil {
		tint = *o.Tint
	}
	out := jsonv.NewObject("before", float64(before), "after", float64(after), "opacity", opacity, "tint", tint, "loop", o.Loop)
	if o.Tag != "" {
		out.Set("tag", o.Tag)
	}
	return out
}

func parseOnionQuery(c *gin.Context) (*core.SpriteOnionOptions, error) {
	rawOnion := strings.TrimSpace(c.Query("onion"))
	hasSub := c.Query("onionBefore") != "" || c.Query("onionAfter") != "" ||
		c.Query("onionOpacity") != "" || c.Query("onionTint") != "" ||
		c.Query("onionBeforeColor") != "" || c.Query("onionAfterColor") != "" ||
		c.Query("onionLoop") != "" || c.Query("onionTag") != ""
	if rawOnion == "" && !hasSub {
		return nil, nil
	}
	if rawOnion == "false" || rawOnion == "0" {
		return nil, nil
	}
	if rawOnion != "" && rawOnion != "true" && rawOnion != "1" {
		return nil, fmt.Errorf("onion must be true or false")
	}
	opts := &core.SpriteOnionOptions{
		BeforeColor: c.Query("onionBeforeColor"),
		AfterColor:  c.Query("onionAfterColor"),
		Loop:        c.Query("onionLoop") == "true",
		Tag:         c.Query("onionTag"),
	}
	if s := c.Query("onionBefore"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil {
			return nil, fmt.Errorf("onionBefore must be a whole number from 0 to %d", core.SpriteOnionMaxSteps)
		}
		opts.Before = &v
	}
	if s := c.Query("onionAfter"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil {
			return nil, fmt.Errorf("onionAfter must be a whole number from 0 to %d", core.SpriteOnionMaxSteps)
		}
		opts.After = &v
	}
	if s := c.Query("onionOpacity"); s != "" {
		v, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return nil, fmt.Errorf("onionOpacity must be a number from 0.05 to 0.95")
		}
		opts.Opacity = &v
	}
	if s := c.Query("onionTint"); s != "" {
		if s != "true" && s != "false" {
			return nil, fmt.Errorf("onionTint must be true or false")
		}
		b := s == "true"
		opts.Tint = &b
	}
	return opts, nil
}

func defaultPreviewScale(gw, gh int) int {
	side := max(gw, gh)
	return max(1, min(16, (64+side-1)/side))
}

func registerAnimTools(k spriteToolKit) {
	k.add("preview_animation", z.Object(
		z.Field{Name: "id", Schema: z.String().Min(1)},
		z.Field{Name: "tag", Schema: z.Optional(z.String().Min(1).Max(100))},
		z.Field{Name: "scale", Schema: z.Optional(z.Int().Min(1).Max(64))},
		z.Field{Name: "columns", Schema: z.Optional(z.Int().Min(1).Max(64))},
		z.Field{Name: "playOrder", Schema: z.Default(z.Bool(), true)},
		z.Field{Name: "showRig", Schema: z.Optional(z.Bool())},
		z.Field{Name: "onion", Schema: onionFieldSchema()},
		z.Field{Name: "path", Schema: z.Optional(z.String().Min(1).Max(500))},
		workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		doc, err := k.docOf(a)
		if err != nil {
			return nil, err
		}
		sprite, err := spriteOf(doc, a.Str("id"))
		if err != nil {
			return nil, err
		}
		id := sprite.Str("id")
		tag := a.Str("tag")
		seq, err := core.SpritePlaySequence(doc, id, tag)
		if err != nil {
			return nil, err
		}
		onion, err := parseOnionArg(a)
		if err != nil {
			return nil, err
		}
		gw, gh := int(sprite.Num("gridWidth")), int(sprite.Num("gridHeight"))
		scale := int(a.Num("scale"))
		if scale == 0 {
			scale = defaultPreviewScale(gw, gh)
		}
		showRig := sprite.Obj("rig") != nil && len(sprite.Obj("rig").Arr("bones")) > 0
		if a.Has("showRig") {
			showRig = a.Bool("showRig")
		}
		playOrder := a.Bool("playOrder")
		base := spriteBaseName(sprite.Str("name"))
		res, err := export.ExportSprite(doc, id, base, export.SpriteOptions{
			Format:    export.SpriteFilmstrip,
			Tag:       tag,
			Scale:     scale,
			Columns:   int(a.Num("columns")),
			PlayOrder: playOrder,
			ShowRig:   showRig,
			Onion:     onion,
		})
		if err != nil {
			return nil, err
		}

		// Compute deterministic temporal audit diagnostics along the inspected sequence (ADR 0024).
		audit, err := core.SpriteAuditAnimation(doc, id, core.SpriteAuditOptions{
			Tag:       tag,
			PlayOrder: &playOrder,
		})
		if err != nil {
			return nil, err
		}
		auditObj := audit.ToObject()
		framesToCheck := audit.Frames

		// Summarize all tags on the sprite.
		tagsOut := []any{}
		for _, raw := range sprite.Arr("tags") {
			t, ok := raw.(*jsonv.Object)
			if !ok {
				continue
			}
			ts, err := core.SpritePlaySequence(doc, id, t.Str("name"))
			if err != nil {
				continue
			}
			seqArr := make([]any, len(ts.Frames))
			for i, f := range ts.Frames {
				seqArr[i] = float64(f)
			}
			to := jsonv.NewObject(
				"name", t.Str("name"),
				"from", t.Num("from"),
				"to", t.Num("to"),
				"direction", ts.Tag.Direction,
				"loop", ts.Loop,
				"totalDurationMs", float64(ts.TotalDurationMs),
				"fps", ts.FPS,
				"sequence", seqArr,
			)
			if ts.Repeat != nil {
				to.Set("repeat", float64(*ts.Repeat))
			}
			tagsOut = append(tagsOut, to)
		}

		framesOut := auditObj.Arr("frames")
		staticTransitions := auditObj.Arr("staticTransitions")
		loopSeamVal, _ := auditObj.Get("loopSeam")
		sc := jsonv.NewObject(
			"spriteId", id,
			"width", float64(res.Width),
			"height", float64(res.Height),
			"scale", float64(scale),
			"frames", framesOut,
			"frameCount", float64(len(framesToCheck)),
			"totalDurationMs", float64(seq.TotalDurationMs),
			"fps", seq.FPS,
			"loop", seq.Loop,
			"playOrder", playOrder,
			"showRig", showRig,
			"tags", tagsOut,
			"staticTransitions", staticTransitions,
			"clippedEdges", auditObj.Arr("clippedEdges"),
			"pivotDrift", auditObj.Obj("pivotDrift"),
			"areaStability", auditObj.Obj("areaStability"),
			"paletteFlicker", auditObj.Obj("paletteFlicker"),
			"loopSeam", loopSeamVal,
		)
		if seq.Repeat != nil {
			sc.Set("repeat", float64(*seq.Repeat))
		}
		if tag != "" {
			sc.Set("tag", tag)
		}
		if onion != nil {
			sc.Set("onion", onionSummaryObject(onion))
		}
		if rig := sprite.Obj("rig"); rig != nil && len(rig.Arr("bones")) > 0 {
			posed := 0
			if p := rig.Obj("poses"); p != nil {
				posed = p.Len()
			}
			sc.Set("rig", jsonv.NewObject("bones", float64(len(rig.Arr("bones"))), "posedFrames", float64(posed)))
		}

		pngData := res.Files[0].Data
		summary := fmt.Sprintf("filmstrip: %d frame(s), %dms total (%.4g fps), %d×%d px (scale %d×)", len(framesToCheck), seq.TotalDurationMs, seq.FPS, res.Width, res.Height, scale)
		if tag != "" {
			summary += fmt.Sprintf(", tag %q", tag)
		}
		if len(staticTransitions) > 0 {
			summary += fmt.Sprintf(", %d static transition(s)", len(staticTransitions))
		}
		if len(audit.ClippedEdges) > 0 {
			summary += fmt.Sprintf(", %d clipped frame(s)", len(audit.ClippedEdges))
		}
		if audit.PaletteFlicker.OscillatingPixels > 0 {
			summary += fmt.Sprintf(", %d flickering pixel(s)", audit.PaletteFlicker.OscillatingPixels)
		}
		if audit.PivotDrift.BaseYRange > 0 {
			summary += fmt.Sprintf(", baseY drift %d px", audit.PivotDrift.BaseYRange)
		}
		if rel := a.Str("path"); rel != "" {
			abs, err := writeScreenshot(k.dbPath(), rel, pngData)
			if err != nil {
				return nil, err
			}
			sc.Set("path", abs)
			return jsonv.NewObject("content", []any{jsonv.NewObject("type", "text", "text", summary+"\nsaved: "+abs)}, "structuredContent", sc), nil
		}
		return jsonv.NewObject("content", []any{
			jsonv.NewObject("type", "image", "data", base64.StdEncoding.EncodeToString(pngData), "mimeType", "image/png"),
			jsonv.NewObject("type", "text", "text", summary),
		}, "structuredContent", sc), nil
	})

	k.add("reframe_sprite", z.Object(
		z.Field{Name: "id", Schema: z.String().Min(1)},
		z.Field{Name: "scale", Schema: z.Optional(z.Number().Min(1).Max(3))},
		z.Field{Name: "square", Schema: z.Optional(z.Bool())},
		z.Field{Name: "gridWidth", Schema: z.Optional(z.Int().Min(1).Max(core.SpriteMaxGrid))},
		z.Field{Name: "gridHeight", Schema: z.Optional(z.Int().Min(1).Max(core.SpriteMaxGrid))},
		z.Field{Name: "anchor", Schema: z.Optional(z.Enum("center", "top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"))},
		z.Field{Name: "fill", Schema: z.Optional(z.Union(z.Int().Min(0).Max(core.SpriteMaxPalette-1), z.String().Min(1).Max(64)))},
		z.Field{Name: "fillLayerId", Schema: z.Optional(z.String().Min(1))},
		z.Field{Name: "allowCrop", Schema: z.Optional(z.Bool())},
		label(), batch(), workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		doc, err := k.docOf(a)
		if err != nil {
			return nil, err
		}
		sprite, err := spriteOf(doc, a.Str("id"))
		if err != nil {
			return nil, err
		}
		id := sprite.Str("id")
		opts := core.ReframeSpriteOptions{
			Anchor:    a.Str("anchor"),
			AllowCrop: a.Bool("allowCrop"),
		}
		if a.Has("scale") {
			v := a.Num("scale")
			opts.Scale = &v
		}
		if a.Has("square") {
			v := a.Bool("square")
			opts.Square = &v
		}
		if a.Has("gridWidth") {
			v := int(a.Num("gridWidth"))
			opts.GridWidth = &v
		}
		if a.Has("gridHeight") {
			v := int(a.Num("gridHeight"))
			opts.GridHeight = &v
		}
		if fv, ok := a.Get("fill"); ok && fv != nil {
			if fs, ok := fv.(string); ok && (fs == "transparent" || fs == ".") {
				opts.Fill = &core.SpriteReframeFill{Kind: "transparent"}
			} else if ok && fs == "edge-extend" {
				opts.Fill = &core.SpriteReframeFill{Kind: "edge-extend", LayerID: a.Str("fillLayerId")}
			} else {
				bpp := core.SpriteBytesPerPixel(sprite)
				var transp []byte
				if bpp == 4 {
					transp = []byte{0, 0, 0, 0}
				} else if tv, ok := sprite.Get("transparentIndex"); ok && tv != nil {
					transp = []byte{byte(tv.(float64))}
				}
				val, err := (spriteTarget{sprite: sprite, bpp: bpp, transparent: transp}).colorValue(doc, fv)
				if err != nil {
					return nil, fmt.Errorf("fill: %w", err)
				}
				opts.Fill = &core.SpriteReframeFill{Kind: "color", Value: val, LayerID: a.Str("fillLayerId")}
			}
		} else if a.Has("fillLayerId") {
			return nil, fmt.Errorf("fillLayerId requires a non-transparent fill (palette index, color or \"edge-extend\")")
		}

		plan, err := core.ReframeSpriteOps(doc, id, opts)
		if err != nil {
			return nil, err
		}
		var head WorkspaceHead
		if len(plan.Ops) > 0 {
			_, head, err = k.applyHere(a, plan.Ops, spriteArgLabel(a, "reframe sprite"))
			if err != nil {
				return nil, err
			}
		} else {
			head = WorkspaceHead{Doc: doc}
		}
		out := jsonv.NewObject(
			"created", []any{},
			"version", float64(head.Version),
			"spriteId", id,
			"oldWidth", float64(plan.OldWidth),
			"oldHeight", float64(plan.OldHeight),
			"newWidth", float64(plan.NewWidth),
			"newHeight", float64(plan.NewHeight),
			"offsetX", float64(plan.OffsetX),
			"offsetY", float64(plan.OffsetY),
			"shiftedLayers", jsonv.FromGo(plan.ShiftedLayers),
			"shiftedRootBones", jsonv.FromGo(plan.ShiftedRootBones),
			"croppedPixels", float64(plan.CroppedPixels),
		)
		if len(plan.Ops) > 0 {
			k.stamp(out, head)
		}
		return resultWithRoots(out, head.Doc, []string{id}), nil
	})
}
