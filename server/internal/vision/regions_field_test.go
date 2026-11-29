package vision

import (
	"image/color"
	"math"
	"strings"
	"testing"
)

func silkCanvas(w, h int) *canvas {
	c := newCanvas(w, h, white)
	for y := range h {
		for x := range w {
			u, v := float64(x)/float64(w), float64(y)/float64(h)
			s := 0.5 + 0.5*math.Sin(6*u+3*math.Sin(4*v)+2*v)
			c.img.SetNRGBA(x, y, color.NRGBA{uint8(120 + 100*s), uint8(60 + 70*s*s), uint8(170 + 60*(1-s)), 255})
		}
	}
	return c
}

func glowCanvas(w, h int) *canvas {
	c := newCanvas(w, h, white)
	cx, cy := float64(w)/2, float64(h)/2
	for y := range h {
		for x := range w {
			a := math.Exp(-math.Max(0, math.Hypot(float64(x)-cx, float64(y)-cy)-60) / 50)
			c.img.SetNRGBA(x, y, color.NRGBA{uint8(255 - a*135), uint8(255 - a*175), uint8(255 - a*15), 255})
		}
	}
	c.ellipse(color.NRGBA{250, 200, 60, 255}, cx, cy, 45, 45, 0)
	return c
}

func TestSilkBackgroundIsASmoothField(t *testing.T) {
	const w, h = 960, 640
	res, err := Analyze(silkCanvas(w, h).img, Options{})
	if err != nil {
		t.Fatal(err)
	}
	photos := regionOf(res, KindPhoto)
	if len(photos) != 1 {
		t.Errorf("the field should be one region, got %d: %+v", len(photos), photos)
	}
	var area float64
	for _, r := range photos {
		if !strings.Contains(r.Why, "smooth colour field") {
			t.Errorf("photo region without the field reason: %+v", r)
		}
		area += r.Box.Width * r.Box.Height
	}
	if area < 0.8*w*h {
		t.Fatalf("smooth field covers %.0f of %d px: %+v", area, w*h, res.Regions)
	}
	if n := len(regionOf(res, KindGradient)); n != 0 {
		t.Errorf("silk is no ramp, got %d gradient regions", n)
	}
}

func TestGlowStaysOffTheWhitePlateau(t *testing.T) {
	const w, h = 960, 640
	res, err := Analyze(glowCanvas(w, h).img, Options{})
	if err != nil {
		t.Fatal(err)
	}
	grads := regionOf(res, KindGradient)
	if len(grads) != 1 || grads[0].Gradient == nil || grads[0].Gradient.Type != "radial" {
		t.Fatalf("want one radial gradient region: %+v", res.Regions)
	}
	g := grads[0].Box
	for _, at := range [][2]float64{{20, 20}, {w - 20, 20}, {20, h - 20}, {w - 20, h - 20}} {
		if at[0] >= g.X && at[0] < g.X+g.Width && at[1] >= g.Y && at[1] < g.Y+g.Height {
			t.Errorf("the glow region %+v spills onto the white corner %v", g, at)
		}
	}
	var disc *Blob
	for i := range res.Blobs {
		b := &res.Blobs[i]
		if math.Abs(b.BBox.Width-90) < 8 && math.Abs(b.BBox.Height-90) < 8 {
			disc = b
		}
	}
	if disc == nil || disc.Suggest == "skip-in-gradient" {
		t.Errorf("the centre disc should stay a shape: %+v", disc)
	}
}

func TestSmoothPhotoOnWhiteIsOneRegionUnderItsShapes(t *testing.T) {
	const w, h = 960, 640
	silk := silkCanvas(w, h)
	c := newCanvas(w, h, white)
	for y := 120; y < 520; y++ {
		for x := 160; x < 760; x++ {
			c.img.SetNRGBA(x, y, silk.img.NRGBAAt(x, y))
		}
	}
	c.roundRect(color.NRGBA{250, 250, 250, 255}, 400, 300, 110, 45, 18, 0)
	res, err := Analyze(c.img, Options{})
	if err != nil {
		t.Fatal(err)
	}
	photos := regionOf(res, KindPhoto)
	if len(photos) != 1 {
		t.Fatalf("want one region for the smooth photo, got %d: %+v", len(photos), res.Regions)
	}
	if b := photos[0].Box; b.Width*b.Height < 0.8*600*400 || b.Width*b.Height > 1.3*600*400 {
		t.Errorf("photo box %+v should match the 600x400 patch", b)
	}
	var card *Blob
	for i := range res.Blobs {
		if b := &res.Blobs[i]; math.Abs(b.BBox.Width-220) < 8 && math.Abs(b.BBox.Height-90) < 8 {
			card = b
		}
	}
	if card == nil || card.Suggest == "skip-in-photo" {
		t.Errorf("the card on the photo should stay a shape: %+v", card)
	}
}
