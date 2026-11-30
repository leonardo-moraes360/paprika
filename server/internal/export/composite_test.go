package export

import (
	"image"
	"testing"
)

func compose(t *testing.T, svg string, w, h int) *image.RGBA {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	if err := compositeSVG(img, prepareSVGForLayers(svg)); err != nil {
		t.Fatal(err)
	}
	return img
}

func alphaAt(img *image.RGBA, x, y int) uint8 { return img.Pix[img.PixOffset(x, y)+3] }

func TestCompositeInnerShadowHole(t *testing.T) {
	img := compose(t, `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><defs><clipPath id="c"><rect x="10" y="10" width="80" height="80"/></clipPath></defs><g clip-path="url(#c)"><path d="M-20 -20 V120 H120 V-20 Z M20 20 H80 V80 H20 Z" fill-rule="evenodd" fill="#000000"/></g></svg>`, 100, 100)
	if a := alphaAt(img, 50, 50); a != 0 {
		t.Errorf("the hole is painted: alpha %d at the center", a)
	}
	if a := alphaAt(img, 15, 50); a != 255 {
		t.Errorf("the ring is not painted: alpha %d", a)
	}
	if a := alphaAt(img, 5, 50); a != 0 {
		t.Errorf("the clip leaks: alpha %d outside it", a)
	}
}

func TestCompositeBlurReachesBeyondCanvas(t *testing.T) {
	img := compose(t, `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><defs><filter id="b"><feGaussianBlur stdDeviation="20"/></filter></defs><ellipse cx="-30" cy="50" rx="40" ry="40" fill="#000000" filter="url(#b)"/></svg>`, 100, 100)
	if a := alphaAt(img, 10, 50); a < 60 {
		t.Errorf("a blurred shape centered outside the canvas lost its glow inside it: alpha %d at x=10", a)
	}
}

func TestCompositeStrokeFollowsScale(t *testing.T) {
	img := compose(t, `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 50 50"><rect x="5" y="5" width="30" height="30" fill="none" stroke="#000000" stroke-width="3"/></svg>`, 200, 200)
	run := 0
	for x := range 200 {
		if alphaAt(img, x, 100) > 128 {
			run++
		} else if run > 0 {
			break
		}
	}
	if run < 11 || run > 13 {
		t.Errorf("a 3-unit stroke at 4x is %d px wide, want 12", run)
	}
}
