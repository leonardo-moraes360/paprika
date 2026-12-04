package export

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"

	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

const (
	filmstripHeaderH = 18
	filmstripMargin  = 8
	filmstripMinW    = 76
	filmstripMaxCols = 8
)

var (
	filmstripBg      = color.NRGBA{0x11, 0x15, 0x1c, 0xff}
	filmstripHeader  = color.NRGBA{0x1f, 0x24, 0x30, 0xff}
	filmstripBorder  = color.NRGBA{0x33, 0x41, 0x55, 0xff}
	filmstripText    = color.NRGBA{0xe2, 0xe8, 0xf0, 0xff}
	filmstripCheckA  = color.NRGBA{0xe5, 0xe7, 0xeb, 0xff}
	filmstripCheckB  = color.NRGBA{0xcb, 0xd5, 0xe1, 0xff}
	filmstripBoneCol = color.NRGBA{0xf5, 0x9e, 0x0b, 0xff}
	filmstripJointIn = color.NRGBA{0x22, 0xd3, 0xee, 0xff}
	filmstripOutline = color.NRGBA{0x0f, 0x17, 0x2a, 0xff}
)

func fillRect(img *image.NRGBA, x0, y0, w, h int, c color.NRGBA) {
	b := img.Bounds()
	x1, y1 := min(b.Max.X, x0+w), min(b.Max.Y, y0+h)
	for y := max(b.Min.Y, y0); y < y1; y++ {
		for x := max(b.Min.X, x0); x < x1; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
}

func strokeRect(img *image.NRGBA, x0, y0, w, h int, c color.NRGBA) {
	fillRect(img, x0, y0, w, 1, c)
	fillRect(img, x0, y0+h-1, w, 1, c)
	fillRect(img, x0, y0, 1, h, c)
	fillRect(img, x0+w-1, y0, 1, h, c)
}

func drawChecker(img *image.NRGBA, x0, y0, w, h, tile int) {
	for y := range h {
		for x := range w {
			c := filmstripCheckA
			if ((x/tile)+(y/tile))&1 == 1 {
				c = filmstripCheckB
			}
			img.SetNRGBA(x0+x, y0+y, c)
		}
	}
}

func blitOverScaled(dst *image.NRGBA, ox, oy int, src *core.SpriteRasterResult, scale int) {
	for sy := range src.Height {
		for sx := range src.Width {
			i := (sy*src.Width + sx) * 4
			sa := int(src.Data[i+3])
			if sa == 0 {
				continue
			}
			sr, sg, sb := int(src.Data[i]), int(src.Data[i+1]), int(src.Data[i+2])
			for dy := range scale {
				py := oy + sy*scale + dy
				for dx := range scale {
					px := ox + sx*scale + dx
					if sa == 255 {
						dst.SetNRGBA(px, py, color.NRGBA{byte(sr), byte(sg), byte(sb), 255})
						continue
					}
					bg := dst.NRGBAAt(px, py)
					inv := 255 - sa
					r := (sr*sa + int(bg.R)*inv + 127) / 255
					g := (sg*sa + int(bg.G)*inv + 127) / 255
					b := (sb*sa + int(bg.B)*inv + 127) / 255
					dst.SetNRGBA(px, py, color.NRGBA{byte(r), byte(g), byte(b), 255})
				}
			}
		}
	}
}

func drawPixelDot(img *image.NRGBA, clip image.Rectangle, cx, cy, r int, c color.NRGBA) {
	for dy := -r; dy <= r; dy++ {
		for dx := -r; dx <= r; dx++ {
			if dx*dx+dy*dy > r*r {
				continue
			}
			pt := image.Pt(cx+dx, cy+dy)
			if pt.In(clip) {
				img.SetNRGBA(pt.X, pt.Y, c)
			}
		}
	}
}

func drawClippedLine(img *image.NRGBA, clip image.Rectangle, x0, y0, x1, y1 int, c color.NRGBA) {
	dx := x1 - x0
	if dx < 0 {
		dx = -dx
	}
	dy := y1 - y0
	if dy < 0 {
		dy = -dy
	}
	sx, sy := -1, -1
	if x0 < x1 {
		sx = 1
	}
	if y0 < y1 {
		sy = 1
	}
	err := dx - dy
	for {
		pt := image.Pt(x0, y0)
		if pt.In(clip) {
			img.SetNRGBA(x0, y0, c)
		}
		if x0 == x1 && y0 == y1 {
			return
		}
		e2 := 2 * err
		if e2 > -dy {
			err -= dy
			x0 += sx
		}
		if e2 < dx {
			err += dx
			y0 += sy
		}
	}
}

func drawRigOverlay(img *image.NRGBA, ox, oy, w, h, scale int, sprite *core.Node, frame int) {
	rig := sprite.Obj("rig")
	if rig == nil || len(rig.Arr("bones")) == 0 {
		return
	}
	clip := image.Rect(ox, oy, ox+w, oy+h)
	f := frame
	bones := core.RigWorldBones(rig, &f)
	toX := func(v float64) int { return ox + int(math.Round(v*float64(scale))) }
	toY := func(v float64) int { return oy + int(math.Round(v*float64(scale))) }
	for _, b := range bones {
		x0, y0 := toX(b.X), toY(b.Y)
		x1, y1 := toX(b.TipX), toY(b.TipY)
		// Dark halo + bright amber bone shaft for readability over any palette.
		for _, off := range [][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
			drawClippedLine(img, clip, x0+off[0], y0+off[1], x1+off[0], y1+off[1], filmstripOutline)
		}
		drawClippedLine(img, clip, x0, y0, x1, y1, filmstripBoneCol)
	}
	for _, b := range bones {
		x0, y0 := toX(b.X), toY(b.Y)
		drawPixelDot(img, clip, x0, y0, 3, filmstripOutline)
		drawPixelDot(img, clip, x0, y0, 2, filmstripJointIn)
	}
}

func drawFilmstripLabel(img *image.NRGBA, x, y int, text string) {
	d := &font.Drawer{
		Dst:  img,
		Src:  image.NewUniform(filmstripText),
		Face: basicfont.Face7x13,
		Dot:  fixed.P(x, y),
	}
	d.DrawString(text)
}

func filmstripGrid(n, columns int, layout string) (cols, rows int) {
	if columns > 0 {
		c := min(n, columns)
		return c, (n + c - 1) / c
	}
	switch layout {
	case "columns":
		return 1, n
	case "packed":
		c := int(math.Ceil(math.Sqrt(float64(n))))
		return c, (n + c - 1) / c
	default:
		c := min(n, filmstripMaxCols)
		return c, (n + c - 1) / c
	}
}

func spriteFilmstrip(doc *core.Document, sprite *core.Node, run spriteRun, durations []int, w, h int, base string, o SpriteOptions) (SpriteResult, error) {
	seq := run.frames
	if o.PlayOrder {
		dir := "forward"
		if o.Tag != "" && len(run.tags) > 0 {
			dir = run.tags[0].Direction
		}
		seq = playOrder(run.frames, dir)
	}
	n := len(seq)
	cols, rows := filmstripGrid(n, o.Columns, o.Layout)
	gap := max(8, o.Padding)
	cellW := max(w, filmstripMinW)
	cellH := h + filmstripHeaderH
	sw := filmstripMargin*2 + cols*cellW + (cols-1)*gap
	sh := filmstripMargin*2 + rows*cellH + (rows-1)*gap
	if sw > spriteMaxOut || sh > spriteMaxOut {
		return SpriteResult{}, fmt.Errorf("the filmstrip would be %d×%d px; the cap is %d px per side", sw, sh, spriteMaxOut)
	}

	canvas := image.NewNRGBA(image.Rect(0, 0, sw, sh))
	fillRect(canvas, 0, 0, sw, sh, filmstripBg)
	tile := max(4, min(16, o.Scale*2))
	cache := map[int]*core.SpriteRasterResult{}
	rasterOf := func(f int) (*core.SpriteRasterResult, error) {
		if r, ok := cache[f]; ok {
			return r, nil
		}
		var r *core.SpriteRasterResult
		var err error
		if o.Onion != nil {
			onion := *o.Onion
			if onion.Tag == "" && o.Tag != "" {
				onion.Tag = o.Tag
			}
			r, err = core.SpriteOnionRaster(doc, sprite.Str("id"), float64(f), &onion)
		} else {
			r, err = core.SpriteRaster(doc, sprite.Str("id"), float64(f))
		}
		if err != nil {
			return nil, err
		}
		cache[f] = r
		return r, nil
	}

	for i, f := range seq {
		r, err := rasterOf(f)
		if err != nil {
			return SpriteResult{}, err
		}
		cx := filmstripMargin + (i%cols)*(cellW+gap)
		cy := filmstripMargin + (i/cols)*(cellH+gap)
		fillRect(canvas, cx, cy, cellW, filmstripHeaderH, filmstripHeader)
		label := fmt.Sprintf("#%d %dms", f, durations[f])
		maxChars := max(1, (cellW-8)/7)
		if len(label) > maxChars {
			label = fmt.Sprintf("#%d", f)
		}
		drawFilmstripLabel(canvas, cx+4, cy+13, label)

		bodyY := cy + filmstripHeaderH
		drawChecker(canvas, cx, bodyY, cellW, h, tile)
		ox := cx + (cellW-w)/2
		blitOverScaled(canvas, ox, bodyY, r, o.Scale)
		if o.ShowRig {
			drawRigOverlay(canvas, ox, bodyY, w, h, o.Scale, sprite, f)
		}
		strokeRect(canvas, cx, cy, cellW, cellH, filmstripBorder)
	}

	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, canvas); err != nil {
		return SpriteResult{}, err
	}
	return SpriteResult{
		Files:  []SpriteFile{{base + "-filmstrip.png", "image/png", pngBuf.Bytes()}},
		Width:  sw,
		Height: sh,
		Frames: n,
	}, nil
}
