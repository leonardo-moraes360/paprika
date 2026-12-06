package vision

import (
	"image"
	"image/color"
	"testing"
)

func makeUpscaledPixelArt(baseW, baseH, scale int, addBlur bool) *image.NRGBA {
	base := image.NewNRGBA(image.Rect(0, 0, baseW, baseH))
	pal := []color.NRGBA{
		{0, 0, 0, 0},
		{24, 20, 37, 255},   // outline
		{228, 59, 68, 255},  // red
		{254, 174, 52, 255}, // gold
		{99, 199, 77, 255},  // green
		{0, 149, 233, 255},  // blue
	}
	for y := 2; y < baseH-2; y++ {
		for x := 2; x < baseW-2; x++ {
			var c color.NRGBA
			if x == 2 || x == baseW-3 || y == 2 || y == baseH-3 {
				c = pal[1]
			} else {
				idx := 2 + ((x/3 + y/3) % 4)
				c = pal[idx]
			}
			base.SetNRGBA(x, y, c)
		}
	}
	out := image.NewNRGBA(image.Rect(0, 0, baseW*scale, baseH*scale))
	for y := range baseH * scale {
		for x := range baseW * scale {
			c := base.NRGBAAt(x/scale, y/scale)
			if addBlur && (x%scale == 0 || y%scale == 0) && x > 0 && y > 0 {
				// Simulate slight anti-aliasing / JPEG fringe along grid lines
				prev := base.NRGBAAt((x-1)/scale, y/scale)
				if prev.A > 0 && c.A > 0 && prev != c {
					c = color.NRGBA{
						R: uint8((int(c.R)*3 + int(prev.R)) / 4),
						G: uint8((int(c.G)*3 + int(prev.G)) / 4),
						B: uint8((int(c.B)*3 + int(prev.B)) / 4),
						A: 255,
					}
				} else if prev.A == 0 && c.A > 0 {
					c.A = 200
				}
			}
			out.SetNRGBA(x, y, c)
		}
	}
	return out
}

func TestPixelateAutoGridRecoversExactResolution(t *testing.T) {
	for _, scale := range []int{4, 6, 8} {
		src := makeUpscaledPixelArt(16, 16, scale, true)
		res, err := PixelateFrames([]*image.NRGBA{src}, PixelateOptions{
			Mode:      PixelateAutoGrid,
			MaxColors: 16,
		})
		if err != nil {
			t.Fatalf("scale %d: %v", scale, err)
		}
		if res.DetectedStepX != scale || res.DetectedStepY != scale {
			t.Fatalf("scale %d: detected step %dx%d, want %dx%d", scale, res.DetectedStepX, res.DetectedStepY, scale, scale)
		}
		if res.TargetWidth != 16 || res.TargetHeight != 16 {
			t.Fatalf("scale %d: target %dx%d, want 16x16", scale, res.TargetWidth, res.TargetHeight)
		}
		// Verify clean alpha (no semi-transparent pixels)
		out := res.Frames[0]
		for i := 3; i < len(out.Pix); i += 4 {
			if out.Pix[i] != 0 && out.Pix[i] != 255 {
				t.Fatalf("scale %d: found semi-transparent alpha %d", scale, out.Pix[i])
			}
		}
		if res.PaletteColors > 16 || res.PaletteColors < 5 {
			t.Fatalf("scale %d: unexpected palette count %d", scale, res.PaletteColors)
		}
	}
}

func TestPixelatePixelOEPreservesThinOutline(t *testing.T) {
	// 64x64 bright red square with a thin 1px black outline at the boundary, downscaled to 16x16 (4x4 cells).
	src := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for y := 8; y < 56; y++ {
		for x := 8; x < 56; x++ {
			if x == 8 || x == 55 || y == 8 || y == 55 {
				src.SetNRGBA(x, y, color.NRGBA{10, 10, 15, 255})
			} else {
				src.SetNRGBA(x, y, color.NRGBA{230, 180, 140, 255})
			}
		}
	}
	resKC, err := PixelateFrames([]*image.NRGBA{src}, PixelateOptions{
		Mode:         PixelateKCentroid,
		TargetWidth:  16,
		TargetHeight: 16,
		MaxColors:    8,
	})
	if err != nil {
		t.Fatal(err)
	}
	resOE, err := PixelateFrames([]*image.NRGBA{src}, PixelateOptions{
		Mode:          PixelatePixelOE,
		TargetWidth:   16,
		TargetHeight:  16,
		MaxColors:     8,
		OutlineWeight: 0.7,
	})
	if err != nil {
		t.Fatal(err)
	}
	countDark := func(img *image.NRGBA) int {
		n := 0
		for i := 0; i < len(img.Pix); i += 4 {
			if img.Pix[i+3] == 255 && img.Pix[i] < 40 && img.Pix[i+1] < 40 && img.Pix[i+2] < 40 {
				n++
			}
		}
		return n
	}
	kcDark := countDark(resKC.Frames[0])
	oeDark := countDark(resOE.Frames[0])
	if oeDark <= kcDark || oeDark < 40 {
		t.Fatalf("expected pixeloe to preserve thin outline better than k_centroid: pixeloe=%d dark px, k_centroid=%d dark px", oeDark, kcDark)
	}
}

func TestPixelateSharedPaletteAcrossFrames(t *testing.T) {
	// Two 32x32 frames with slight hue/brightness noise simulating AI frame-to-frame drift
	f0 := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	f1 := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	for y := 4; y < 28; y++ {
		for x := 4; x < 28; x++ {
			f0.SetNRGBA(x, y, color.NRGBA{uint8(180 + (x % 12)), uint8(60 + (y % 10)), 50, 255})
			f1.SetNRGBA(x, y, color.NRGBA{uint8(182 + (x % 12)), uint8(62 + (y % 10)), 52, 255})
		}
	}
	shared := true
	res, err := PixelateFrames([]*image.NRGBA{f0, f1}, PixelateOptions{
		Mode:          PixelateKCentroid,
		TargetWidth:   16,
		TargetHeight:  16,
		MaxColors:     4,
		SharedPalette: &shared,
	})
	if err != nil {
		t.Fatal(err)
	}
	// Total unique colors across BOTH frames must be <= 4
	totalColors := countUniqueOpaqueColors(res.Frames)
	if totalColors > 4 {
		t.Fatalf("shared palette exceeded maxColors=4: got %d colors across frames", totalColors)
	}
	// Deterministic: running twice produces byte-identical output
	res2, err := PixelateFrames([]*image.NRGBA{f0, f1}, PixelateOptions{
		Mode:          PixelateKCentroid,
		TargetWidth:   16,
		TargetHeight:  16,
		MaxColors:     4,
		SharedPalette: &shared,
	})
	if err != nil {
		t.Fatal(err)
	}
	for fi := range res.Frames {
		if string(res.Frames[fi].Pix) != string(res2.Frames[fi].Pix) {
			t.Fatalf("non-deterministic output on frame %d", fi)
		}
	}
}

func TestPixelateAutoGridNative1xStays1x(t *testing.T) {
	// Genuine 1:1 pixel art (different colors every single pixel) should NOT be over-collapsed.
	src := image.NewNRGBA(image.Rect(0, 0, 24, 24))
	for y := 2; y < 22; y++ {
		for x := 2; x < 22; x++ {
			src.SetNRGBA(x, y, color.NRGBA{
				R: uint8(40 + ((x*37 + y*17) % 180)),
				G: uint8(40 + ((x*23 + y*53) % 180)),
				B: uint8(40 + ((x*71 + y*29) % 180)),
				A: 255,
			})
		}
	}
	res, err := PixelateFrames([]*image.NRGBA{src}, PixelateOptions{Mode: PixelateAutoGrid, MaxColors: 16})
	if err != nil {
		t.Fatal(err)
	}
	if res.DetectedStepX != 1 || res.DetectedStepY != 1 || res.TargetWidth != 24 || res.TargetHeight != 24 {
		t.Fatalf("native 1x sprite misdetected: step=%dx%d size=%dx%d", res.DetectedStepX, res.DetectedStepY, res.TargetWidth, res.TargetHeight)
	}
	if len(res.Warnings) == 0 {
		t.Fatalf("expected warning when auto_grid finds no upscaled grid")
	}
}
