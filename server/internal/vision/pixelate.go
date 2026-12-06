package vision

import (
	"fmt"
	"image"
	"math"
	"sort"
)

const (
	PixelateAutoGrid  = "auto_grid"
	PixelateKCentroid = "k_centroid"
	PixelatePixelOE   = "pixeloe"

	pixelateMaxDim    = 1024
	pixelateMaxColors = 255
)

// PixelateOptions configures deterministic pixel-art grid recovery, downscaling,
// alpha cleanup, and shared OKLab palette quantization across one or more frames.
type PixelateOptions struct {
	Mode           string  // "auto_grid" (default), "k_centroid", "pixeloe"
	TargetWidth    int     // optional for auto_grid; required (or TargetHeight) for k_centroid / pixeloe
	TargetHeight   int     // optional; inferred from aspect ratio when only TargetWidth is set
	CleanAlpha     *bool   // default true: snap alpha to 0 or 255 using AlphaThreshold
	AlphaThreshold int     // 1..255, default 128 when CleanAlpha is true
	MaxColors      int     // 2..255, default 24 when 0 and !SkipQuantize
	SharedPalette  *bool   // default true: extract one OKLab palette across all frames
	SkipQuantize   bool    // when true (explicit target palette supplied), skip internal quantization
	OutlineWeight  float64 // 0..1 for pixeloe contrast preservation (default 0.5)
}

// PixelateResult holds the pixelated frames and diagnostic metadata.
type PixelateResult struct {
	Frames        []*image.NRGBA
	Mode          string
	DetectedStepX int
	DetectedStepY int
	TargetWidth   int
	TargetHeight  int
	PaletteColors int
	Warnings      []string
}

// PixelateFrames recovers a crisp pixel grid, cleans alpha, and quantizes colors
// deterministically in pure Go across one or more same-size frames.
func PixelateFrames(frames []*image.NRGBA, opts PixelateOptions) (*PixelateResult, error) {
	if len(frames) == 0 {
		return nil, fmt.Errorf("pixelate: no frames provided")
	}
	srcW, srcH := frames[0].Bounds().Dx(), frames[0].Bounds().Dy()
	if srcW <= 0 || srcH <= 0 {
		return nil, fmt.Errorf("pixelate: empty frame dimensions %d×%d", srcW, srcH)
	}
	for i, f := range frames[1:] {
		if f.Bounds().Dx() != srcW || f.Bounds().Dy() != srcH {
			return nil, fmt.Errorf("pixelate: frame %d is %d×%d; frame 0 is %d×%d", i+1, f.Bounds().Dx(), f.Bounds().Dy(), srcW, srcH)
		}
	}

	mode := opts.Mode
	if mode == "" {
		mode = PixelateAutoGrid
	}
	switch mode {
	case PixelateAutoGrid, PixelateKCentroid, PixelatePixelOE:
	default:
		return nil, fmt.Errorf("pixelate: unknown mode %q (expected auto_grid, k_centroid or pixeloe)", mode)
	}

	cleanAlpha := true
	if opts.CleanAlpha != nil {
		cleanAlpha = *opts.CleanAlpha
	}
	alphaThr := opts.AlphaThreshold
	if alphaThr == 0 {
		alphaThr = 128
	}
	if alphaThr < 1 || alphaThr > 255 {
		return nil, fmt.Errorf("pixelate: alphaThreshold must be 1..255, got %d", alphaThr)
	}

	sharedPalette := true
	if opts.SharedPalette != nil {
		sharedPalette = *opts.SharedPalette
	}
	maxColors := opts.MaxColors
	if !opts.SkipQuantize {
		if maxColors == 0 {
			maxColors = 24
		}
		if maxColors < 2 || maxColors > pixelateMaxColors {
			return nil, fmt.Errorf("pixelate: maxColors must be 2..%d, got %d", pixelateMaxColors, maxColors)
		}
	}
	outlineWeight := opts.OutlineWeight
	if outlineWeight <= 0 {
		outlineWeight = 0.5
	}
	if outlineWeight > 1 {
		outlineWeight = 1
	}

	if opts.TargetWidth < 0 || opts.TargetHeight < 0 {
		return nil, fmt.Errorf("pixelate: targetWidth and targetHeight must be positive")
	}
	if opts.TargetWidth > pixelateMaxDim || opts.TargetHeight > pixelateMaxDim {
		return nil, fmt.Errorf("pixelate: target size %d×%d exceeds cap %d×%d", opts.TargetWidth, opts.TargetHeight, pixelateMaxDim, pixelateMaxDim)
	}

	var warnings []string
	stepX, phaseX := 1, 0
	stepY, phaseY := 1, 0
	targetW, targetH := opts.TargetWidth, opts.TargetHeight

	if mode == PixelateAutoGrid {
		stepX, phaseX, stepY, phaseY = detectGridSteps(frames, alphaThr, cleanAlpha)
		if targetW == 0 && targetH == 0 {
			if stepX > 1 || stepY > 1 {
				targetW = gridCellCount(srcW, stepX, phaseX)
				targetH = gridCellCount(srcH, stepY, phaseY)
			} else {
				targetW, targetH = srcW, srcH
				if srcW > pixelateMaxDim || srcH > pixelateMaxDim {
					return nil, fmt.Errorf("pixelate auto_grid could not detect a pixel grid on %d×%d image (exceeds %d×%d cap); pass targetWidth/targetHeight explicitly", srcW, srcH, pixelateMaxDim, pixelateMaxDim)
				}
				warnings = append(warnings, "pixelate auto_grid: no upscaled pixel grid detected; kept source resolution")
			}
		}
	} else {
		if targetW == 0 && targetH == 0 {
			return nil, fmt.Errorf("pixelate mode %q requires targetWidth and/or targetHeight (or use mode \"auto_grid\")", mode)
		}
	}

	if targetW == 0 && targetH > 0 {
		targetW = max(1, int(math.Round(float64(srcW)*float64(targetH)/float64(srcH))))
	} else if targetH == 0 && targetW > 0 {
		targetH = max(1, int(math.Round(float64(srcH)*float64(targetW)/float64(srcW))))
	}
	if targetW > pixelateMaxDim || targetH > pixelateMaxDim {
		return nil, fmt.Errorf("pixelate: resolved size %d×%d exceeds cap %d×%d", targetW, targetH, pixelateMaxDim, pixelateMaxDim)
	}

	outFrames := make([]*image.NRGBA, len(frames))
	useGridPhase := mode == PixelateAutoGrid && opts.TargetWidth == 0 && opts.TargetHeight == 0 && (stepX > 1 || stepY > 1)
	for fi, src := range frames {
		if targetW == srcW && targetH == srcH && !useGridPhase {
			outFrames[fi] = cleanAlphaCopy(src, cleanAlpha, uint8(alphaThr))
			continue
		}
		if mode == PixelatePixelOE {
			outFrames[fi] = downsamplePixelOE(src, targetW, targetH, cleanAlpha, uint8(alphaThr), outlineWeight)
		} else {
			outFrames[fi] = downsampleKCentroid(src, targetW, targetH, cleanAlpha, uint8(alphaThr), useGridPhase, stepX, phaseX, stepY, phaseY)
		}
	}

	palCount := 0
	if !opts.SkipQuantize {
		if sharedPalette {
			palCount = quantizeFramesOKLab(outFrames, maxColors)
		} else {
			seen := map[[3]uint8]struct{}{}
			for _, f := range outFrames {
				quantizeFramesOKLab([]*image.NRGBA{f}, maxColors)
				for i := 0; i < len(f.Pix); i += 4 {
					if f.Pix[i+3] != 0 {
						seen[[3]uint8{f.Pix[i], f.Pix[i+1], f.Pix[i+2]}] = struct{}{}
					}
				}
			}
			palCount = len(seen)
		}
	} else {
		palCount = countUniqueOpaqueColors(outFrames)
	}

	return &PixelateResult{
		Frames:        outFrames,
		Mode:          mode,
		DetectedStepX: stepX,
		DetectedStepY: stepY,
		TargetWidth:   targetW,
		TargetHeight:  targetH,
		PaletteColors: palCount,
		Warnings:      warnings,
	}, nil
}

func gridCellStart(step, phase int) int {
	if step <= 1 {
		return 0
	}
	if phase > step/2 {
		return phase - step
	}
	return phase
}

func gridCellCount(dim, step, phase int) int {
	if step <= 1 {
		return dim
	}
	start := gridCellStart(step, phase)
	return max(1, (dim-start+step/2)/step)
}

func detectGridSteps(frames []*image.NRGBA, alphaThr int, cleanAlpha bool) (stepX, phaseX, stepY, phaseY int) {
	w, h := frames[0].Bounds().Dx(), frames[0].Bounds().Dy()
	minX, minY, maxX, maxY := w, h, -1, -1
	thr := uint8(1)
	if cleanAlpha {
		thr = uint8(alphaThr)
	}
	gx := make([]float64, w)
	gy := make([]float64, h)

	for _, img := range frames {
		for y := range h {
			row := img.Pix[y*img.Stride : y*img.Stride+w*4]
			var prevRow []byte
			if y > 0 {
				prevRow = img.Pix[(y-1)*img.Stride : (y-1)*img.Stride+w*4]
			}
			for x := range w {
				o := x * 4
				r, g, b, a := row[o], row[o+1], row[o+2], row[o+3]
				if a >= thr {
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
				if x > 0 {
					po := (x - 1) * 4
					pa := row[po+3]
					if a >= thr || pa >= thr {
						gx[x] += pixDiff(r, g, b, a, row[po], row[po+1], row[po+2], pa)
					}
				}
				if y > 0 {
					pa := prevRow[o+3]
					if a >= thr || pa >= thr {
						gy[y] += pixDiff(r, g, b, a, prevRow[o], prevRow[o+1], prevRow[o+2], pa)
					}
				}
			}
		}
	}
	if maxX < minX || maxY < minY {
		return 1, 0, 1, 0
	}
	stepX, phaseX = detectAxisStep(gx, minX, maxX, w)
	stepY, phaseY = detectAxisStep(gy, minY, maxY, h)
	return stepX, phaseX, stepY, phaseY
}

func pixDiff(r1, g1, b1, a1, r2, g2, b2, a2 uint8) float64 {
	return math.Abs(float64(r1)-float64(r2)) +
		math.Abs(float64(g1)-float64(g2)) +
		math.Abs(float64(b1)-float64(b2)) +
		1.5*math.Abs(float64(a1)-float64(a2))
}

func detectAxisStep(profile []float64, lo, hi, dim int) (int, int) {
	// Include one pixel outside the opaque bbox to capture outer silhouette edges.
	start := max(1, lo)
	end := min(dim-1, hi+1)
	span := end - start + 1
	if span < 8 {
		return 1, 0
	}
	maxStep := min(64, dim/4)
	if maxStep < 2 {
		return 1, 0
	}
	// Compress gradient magnitudes with sqrt so interior color boundaries
	// contribute alongside high-contrast silhouette edges.
	weights := make([]float64, span)
	totalW := 0.0
	for i := range span {
		v := profile[start+i]
		if v > 0 {
			w := math.Sqrt(v)
			weights[i] = w
			totalW += w
		}
	}
	if totalW <= 0 {
		return 1, 0
	}

	bestStep, bestPhase := 1, 0
	bestScore := 0.0

	for s := 2; s <= maxStep; s++ {
		if span/s < 3 {
			break
		}
		for p := range s {
			onSum, offSum := 0.0, 0.0
			onCnt, offCnt := 0, 0
			for i := range span {
				idx := start + i
				if idx%s == p {
					onSum += weights[i]
					onCnt++
				} else {
					offSum += weights[i]
					offCnt++
				}
			}
			if onCnt < 2 || offCnt < 2 {
				continue
			}
			meanOn := onSum / float64(onCnt)
			meanOff := offSum / float64(offCnt)
			if meanOn <= meanOff*1.4 {
				continue
			}
			// Excess gradient fraction captured by grid lines (s, p) above uniform chance.
			// Peaks strictly at the fundamental pixel step S (beats both sub-harmonics S/k and multiples k*S).
			score := (onSum / totalW) - (float64(onCnt) / float64(span))
			if score < 0.18 {
				continue
			}
			if bestStep > 1 && s%bestStep == 0 && score <= bestScore*1.02 {
				continue
			}
			if score > bestScore {
				bestScore = score
				bestStep = s
				bestPhase = p
			}
		}
	}
	return bestStep, bestPhase
}

func cleanAlphaCopy(src *image.NRGBA, cleanAlpha bool, thr uint8) *image.NRGBA {
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		sRow := src.Pix[y*src.Stride : y*src.Stride+w*4]
		dRow := out.Pix[y*out.Stride : y*out.Stride+w*4]
		for x := range w {
			o := x * 4
			a := sRow[o+3]
			if cleanAlpha {
				if a < thr {
					continue
				}
				dRow[o], dRow[o+1], dRow[o+2], dRow[o+3] = sRow[o], sRow[o+1], sRow[o+2], 255
			} else if a > 0 {
				copy(dRow[o:o+4], sRow[o:o+4])
			}
		}
	}
	return out
}

func cellRange(dstIdx, srcDim, dstDim int, usePhase bool, step, phase int) (int, int) {
	var c0, c1 int
	if usePhase && step > 1 {
		start := gridCellStart(step, phase)
		c0 = start + dstIdx*step
		c1 = c0 + step
	} else {
		c0 = (dstIdx * srcDim) / dstDim
		c1 = ((dstIdx + 1) * srcDim) / dstDim
		if c1 <= c0 {
			c1 = c0 + 1
		}
	}
	if c0 < 0 {
		c0 = 0
	}
	if c1 > srcDim {
		c1 = srcDim
	}
	if c1 <= c0 {
		c0 = min(srcDim-1, max(0, c0))
		c1 = c0 + 1
	}
	return c0, c1
}

type cellPixel struct {
	r, g, b, a uint8
	lum        float64
}

func collectCellPixels(src *image.NRGBA, x0, y0, x1, y1 int, cleanAlpha bool, thr uint8, buf []cellPixel) ([]cellPixel, int) {
	buf = buf[:0]
	total := (x1 - x0) * (y1 - y0)
	alphaCutoff := uint8(1)
	if cleanAlpha {
		alphaCutoff = thr
	}
	for y := y0; y < y1; y++ {
		row := src.Pix[y*src.Stride:]
		for x := x0; x < x1; x++ {
			o := x * 4
			a := row[o+3]
			if a < alphaCutoff {
				continue
			}
			r, g, b := row[o], row[o+1], row[o+2]
			lum := 0.2126*float64(r) + 0.7152*float64(g) + 0.0722*float64(b)
			buf = append(buf, cellPixel{r: r, g: g, b: b, a: a, lum: lum})
		}
	}
	return buf, total
}

func kCentroidSample(px []cellPixel, cleanAlpha bool) [4]uint8 {
	n := len(px)
	if n == 0 {
		return [4]uint8{}
	}
	outAlpha := uint8(255)
	if !cleanAlpha {
		sumA := 0
		for _, p := range px {
			sumA += int(p.a)
		}
		outAlpha = uint8((sumA + n/2) / n)
	}
	if n == 1 {
		return [4]uint8{px[0].r, px[0].g, px[0].b, outAlpha}
	}
	minR, maxR := px[0].r, px[0].r
	minG, maxG := px[0].g, px[0].g
	minB, maxB := px[0].b, px[0].b
	sumR, sumG, sumB := 0, 0, 0
	for _, p := range px {
		if p.r < minR {
			minR = p.r
		}
		if p.r > maxR {
			maxR = p.r
		}
		if p.g < minG {
			minG = p.g
		}
		if p.g > maxG {
			maxG = p.g
		}
		if p.b < minB {
			minB = p.b
		}
		if p.b > maxB {
			maxB = p.b
		}
		sumR += int(p.r)
		sumG += int(p.g)
		sumB += int(p.b)
	}
	// Fast path for flat cells.
	if int(maxR-minR) <= 8 && int(maxG-minG) <= 8 && int(maxB-minB) <= 8 {
		return [4]uint8{
			uint8((sumR + n/2) / n),
			uint8((sumG + n/2) / n),
			uint8((sumB + n/2) / n),
			outAlpha,
		}
	}

	// Deterministic 2-means in RGB: seed 0 = darkest pixel, seed 1 = farthest from seed 0.
	seed0 := 0
	for i := 1; i < n; i++ {
		if px[i].lum < px[seed0].lum {
			seed0 = i
		}
	}
	c0 := [3]float64{float64(px[seed0].r), float64(px[seed0].g), float64(px[seed0].b)}
	seed1, maxD := seed0, -1.0
	for i := range n {
		dr := float64(px[i].r) - c0[0]
		dg := float64(px[i].g) - c0[1]
		db := float64(px[i].b) - c0[2]
		d := dr*dr + dg*dg + db*db
		if d > maxD {
			maxD = d
			seed1 = i
		}
	}
	c1 := [3]float64{float64(px[seed1].r), float64(px[seed1].g), float64(px[seed1].b)}

	var cnt0, cnt1 int
	for range 6 {
		var s0, s1 [3]float64
		cnt0, cnt1 = 0, 0
		for _, p := range px {
			dr0, dg0, db0 := float64(p.r)-c0[0], float64(p.g)-c0[1], float64(p.b)-c0[2]
			dr1, dg1, db1 := float64(p.r)-c1[0], float64(p.g)-c1[1], float64(p.b)-c1[2]
			if dr0*dr0+dg0*dg0+db0*db0 <= dr1*dr1+dg1*dg1+db1*db1 {
				s0[0] += float64(p.r)
				s0[1] += float64(p.g)
				s0[2] += float64(p.b)
				cnt0++
			} else {
				s1[0] += float64(p.r)
				s1[1] += float64(p.g)
				s1[2] += float64(p.b)
				cnt1++
			}
		}
		if cnt0 == 0 || cnt1 == 0 {
			break
		}
		nc0 := [3]float64{s0[0] / float64(cnt0), s0[1] / float64(cnt0), s0[2] / float64(cnt0)}
		nc1 := [3]float64{s1[0] / float64(cnt1), s1[1] / float64(cnt1), s1[2] / float64(cnt1)}
		if math.Abs(nc0[0]-c0[0])+math.Abs(nc0[1]-c0[1])+math.Abs(nc0[2]-c0[2])+
			math.Abs(nc1[0]-c1[0])+math.Abs(nc1[1]-c1[1])+math.Abs(nc1[2]-c1[2]) < 0.5 {
			c0, c1 = nc0, nc1
			break
		}
		c0, c1 = nc0, nc1
	}

	chosen := c0
	if cnt1 > cnt0 {
		chosen = c1
	} else if cnt1 == cnt0 {
		// Deterministic tie-break: cluster closer to the center pixel of the cell.
		mid := px[n/2]
		d0 := (float64(mid.r)-c0[0])*(float64(mid.r)-c0[0]) + (float64(mid.g)-c0[1])*(float64(mid.g)-c0[1]) + (float64(mid.b)-c0[2])*(float64(mid.b)-c0[2])
		d1 := (float64(mid.r)-c1[0])*(float64(mid.r)-c1[0]) + (float64(mid.g)-c1[1])*(float64(mid.g)-c1[1]) + (float64(mid.b)-c1[2])*(float64(mid.b)-c1[2])
		if d1 < d0 {
			chosen = c1
		}
	}
	return [4]uint8{clampU8(chosen[0]), clampU8(chosen[1]), clampU8(chosen[2]), outAlpha}
}

func clampU8(v float64) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return uint8(math.Floor(v + 0.5))
}

func downsampleKCentroid(src *image.NRGBA, dstW, dstH int, cleanAlpha bool, thr uint8, usePhase bool, stepX, phaseX, stepY, phaseY int) *image.NRGBA {
	srcW, srcH := src.Bounds().Dx(), src.Bounds().Dy()
	out := image.NewNRGBA(image.Rect(0, 0, dstW, dstH))
	var buf []cellPixel
	for dy := range dstH {
		y0, y1 := cellRange(dy, srcH, dstH, usePhase, stepY, phaseY)
		dRow := out.Pix[dy*out.Stride:]
		for dx := range dstW {
			x0, x1 := cellRange(dx, srcW, dstW, usePhase, stepX, phaseX)
			var total int
			buf, total = collectCellPixels(src, x0, y0, x1, y1, cleanAlpha, thr, buf)
			if len(buf)*2 < total {
				continue
			}
			c := kCentroidSample(buf, cleanAlpha)
			o := dx * 4
			dRow[o], dRow[o+1], dRow[o+2], dRow[o+3] = c[0], c[1], c[2], c[3]
		}
	}
	return out
}

type oeCellStat struct {
	opaque bool
	lMin   float64
	lMax   float64
	lMean  float64
}

func downsamplePixelOE(src *image.NRGBA, dstW, dstH int, cleanAlpha bool, thr uint8, outlineWeight float64) *image.NRGBA {
	srcW, srcH := src.Bounds().Dx(), src.Bounds().Dy()
	out := image.NewNRGBA(image.Rect(0, 0, dstW, dstH))
	stats := make([]oeCellStat, dstW*dstH)
	var buf []cellPixel

	// Pass 1: per-cell luminance statistics.
	for dy := range dstH {
		y0, y1 := cellRange(dy, srcH, dstH, false, 1, 0)
		for dx := range dstW {
			x0, x1 := cellRange(dx, srcW, dstW, false, 1, 0)
			var total int
			buf, total = collectCellPixels(src, x0, y0, x1, y1, cleanAlpha, thr, buf)
			if len(buf)*2 < total {
				continue
			}
			lMin, lMax, lSum := buf[0].lum, buf[0].lum, 0.0
			for _, p := range buf {
				if p.lum < lMin {
					lMin = p.lum
				}
				if p.lum > lMax {
					lMax = p.lum
				}
				lSum += p.lum
			}
			stats[dy*dstW+dx] = oeCellStat{
				opaque: true,
				lMin:   lMin,
				lMax:   lMax,
				lMean:  lSum / float64(len(buf)),
			}
		}
	}

	contrastThr := 48.0 * (1.2 - 0.6*outlineWeight)

	// Pass 2: outline/highlight-aware sampling using 3×3 neighborhood contrast.
	for dy := range dstH {
		y0, y1 := cellRange(dy, srcH, dstH, false, 1, 0)
		dRow := out.Pix[dy*out.Stride:]
		for dx := range dstW {
			st := stats[dy*dstW+dx]
			if !st.opaque {
				continue
			}
			x0, x1 := cellRange(dx, srcW, dstW, false, 1, 0)
			buf, _ = collectCellPixels(src, x0, y0, x1, y1, cleanAlpha, thr, buf)

			var c [4]uint8
			if st.lMax-st.lMin > 24 {
				locSum, locCnt := 0.0, 0
				for ny := max(0, dy-1); ny <= min(dstH-1, dy+1); ny++ {
					for nx := max(0, dx-1); nx <= min(dstW-1, dx+1); nx++ {
						ns := stats[ny*dstW+nx]
						if ns.opaque {
							locSum += ns.lMean
							locCnt++
						}
					}
				}
				localL := st.lMean
				if locCnt > 0 {
					localL = locSum / float64(locCnt)
				}
				darkContrast := localL - st.lMin
				brightContrast := st.lMax - localL
				switch {
				case darkContrast >= contrastThr && darkContrast >= brightContrast:
					c = extremeLuminanceSample(buf, st.lMin+24, true, cleanAlpha)
				case brightContrast >= contrastThr:
					c = extremeLuminanceSample(buf, st.lMax-24, false, cleanAlpha)
				default:
					c = kCentroidSample(buf, cleanAlpha)
				}
			} else {
				c = kCentroidSample(buf, cleanAlpha)
			}
			o := dx * 4
			dRow[o], dRow[o+1], dRow[o+2], dRow[o+3] = c[0], c[1], c[2], c[3]
		}
	}
	return out
}

func extremeLuminanceSample(px []cellPixel, cutoff float64, dark bool, cleanAlpha bool) [4]uint8 {
	sumR, sumG, sumB, sumA, cnt := 0, 0, 0, 0, 0
	for _, p := range px {
		if (dark && p.lum <= cutoff) || (!dark && p.lum >= cutoff) {
			sumR += int(p.r)
			sumG += int(p.g)
			sumB += int(p.b)
			sumA += int(p.a)
			cnt++
		}
	}
	if cnt == 0 {
		return kCentroidSample(px, cleanAlpha)
	}
	a := uint8(255)
	if !cleanAlpha {
		a = uint8((sumA + cnt/2) / cnt)
	}
	return [4]uint8{
		uint8((sumR + cnt/2) / cnt),
		uint8((sumG + cnt/2) / cnt),
		uint8((sumB + cnt/2) / cnt),
		a,
	}
}

func countUniqueOpaqueColors(frames []*image.NRGBA) int {
	seen := map[[3]uint8]struct{}{}
	for _, f := range frames {
		for i := 0; i < len(f.Pix); i += 4 {
			if f.Pix[i+3] != 0 {
				seen[[3]uint8{f.Pix[i], f.Pix[i+1], f.Pix[i+2]}] = struct{}{}
			}
		}
	}
	return len(seen)
}

func quantizeFramesOKLab(frames []*image.NRGBA, maxColors int) int {
	exact := map[[3]uint8]int{}
	exactTooMany := false
	for _, f := range frames {
		for i := 0; i < len(f.Pix); i += 4 {
			if f.Pix[i+3] == 0 {
				continue
			}
			key := [3]uint8{f.Pix[i], f.Pix[i+1], f.Pix[i+2]}
			if _, ok := exact[key]; ok {
				exact[key]++
			} else if len(exact) < 4096 {
				exact[key] = 1
			} else {
				exactTooMany = true
				break
			}
		}
		if exactTooMany {
			break
		}
	}
	if len(exact) == 0 && !exactTooMany {
		return 0
	}
	// Already within budget: preserve exact colors losslessly.
	if !exactTooMany && len(exact) <= maxColors {
		return len(exact)
	}

	var bs []bucket
	if !exactTooMany {
		keys := make([][3]uint8, 0, len(exact))
		for k := range exact {
			keys = append(keys, k)
		}
		// Deterministic sort order before k-means.
		sort.Slice(keys, func(i, j int) bool {
			if keys[i][0] != keys[j][0] {
				return keys[i][0] < keys[j][0]
			}
			if keys[i][1] != keys[j][1] {
				return keys[i][1] < keys[j][1]
			}
			return keys[i][2] < keys[j][2]
		})
		bs = make([]bucket, len(keys))
		for i, k := range keys {
			n := float64(exact[k])
			bs[i] = bucket{
				n:     n,
				sum:   [3]float64{float64(k[0]) * n, float64(k[1]) * n, float64(k[2]) * n},
				sumNE: [3]float64{float64(k[0]) * n, float64(k[1]) * n, float64(k[2]) * n},
				lab:   labFromBytes(k[0], k[1], k[2]),
				w:     n,
			}
		}
	} else {
		hist := make([]bucket, 32768)
		for _, f := range frames {
			for i := 0; i < len(f.Pix); i += 4 {
				if f.Pix[i+3] == 0 {
					continue
				}
				r, g, b := f.Pix[i], f.Pix[i+1], f.Pix[i+2]
				k := int(r>>3)<<10 | int(g>>3)<<5 | int(b>>3)
				bk := &hist[k]
				bk.n++
				bk.sum[0] += float64(r)
				bk.sum[1] += float64(g)
				bk.sum[2] += float64(b)
				bk.sumNE[0] += float64(r)
				bk.sumNE[1] += float64(g)
				bk.sumNE[2] += float64(b)
			}
		}
		for k := range hist {
			bk := hist[k]
			if bk.n == 0 {
				continue
			}
			bk.lab = labFromRGBf(bk.sum[0]/bk.n, bk.sum[1]/bk.n, bk.sum[2]/bk.n)
			bk.w = bk.n
			bs = append(bs, bk)
		}
	}

	k := min(len(bs), maxColors)
	clusters := kmeans(bs, k)
	sort.SliceStable(clusters, func(i, j int) bool { return clusters[i].n > clusters[j].n })

	type palEntry struct {
		rgb [3]uint8
		lab lab
	}
	pal := make([]palEntry, 0, len(clusters))
	dedup := map[[3]uint8]bool{}
	for _, cl := range clusters {
		rgbf := cl.rgb()
		c := [3]uint8{clampU8(rgbf[0]), clampU8(rgbf[1]), clampU8(rgbf[2])}
		if dedup[c] {
			continue
		}
		dedup[c] = true
		pal = append(pal, palEntry{rgb: c, lab: labFromBytes(c[0], c[1], c[2])})
	}
	if len(pal) == 0 {
		return 0
	}

	lookup := make(map[[3]uint8][3]uint8, len(bs))
	for _, f := range frames {
		for i := 0; i < len(f.Pix); i += 4 {
			if f.Pix[i+3] == 0 {
				continue
			}
			key := [3]uint8{f.Pix[i], f.Pix[i+1], f.Pix[i+2]}
			mapped, ok := lookup[key]
			if !ok {
				pl := labFromBytes(key[0], key[1], key[2])
				bestIdx, bestD := 0, math.MaxFloat64
				for pi, pe := range pal {
					if d := pl.dist2(pe.lab); d < bestD {
						bestIdx, bestD = pi, d
					}
				}
				mapped = pal[bestIdx].rgb
				lookup[key] = mapped
			}
			f.Pix[i], f.Pix[i+1], f.Pix[i+2] = mapped[0], mapped[1], mapped[2]
		}
	}
	return len(pal)
}
