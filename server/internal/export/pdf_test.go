package export

import (
	"bytes"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

func pdfOf(t *testing.T, root string) []byte {
	t.Helper()
	out, err := Export(loadExample(t, "styles.paprika.json"), root, FormatPDF, 1)
	if err != nil {
		t.Fatal(err)
	}
	return out.Data
}

func TestPDFDrawsBoxEffectsAsImages(t *testing.T) {
	if n := bytes.Count(pdfOf(t, "flat"), []byte("/Subtype /Image")); n != 0 {
		t.Errorf("a flat card has no effects but the PDF holds %d images", n)
	}
	if n := bytes.Count(pdfOf(t, "neu"), []byte("/Subtype /Image")); n < 2 {
		t.Errorf("the neumorphic card and its inset button need an image each, got %d", n)
	}
	if n := bytes.Count(pdfOf(t, "glass"), []byte("/Subtype /Image")); n < 2 {
		t.Errorf("the gradient tile and the glass card need an image each, got %d", n)
	}
}

func TestPDFKeepsColorAlpha(t *testing.T) {
	if !bytes.Contains(pdfOf(t, "dark"), []byte("/CA 0.08")) {
		t.Error("the dark card's rgba(255,255,255,0.08) stroke lost its alpha")
	}
}

func TestSVGLayerRegionCoversShadow(t *testing.T) {
	doc := loadExample(t, "styles.paprika.json")
	m, err := core.MeasureFromLayout(doc, "neu")
	if err != nil {
		t.Fatal(err)
	}
	layers, err := core.ExportSVGLayers(doc, "neu", &m, []string{"neu-card"})
	if err != nil {
		t.Fatal(err)
	}
	l, ok := layers["neu-card"]
	if !ok {
		t.Fatal("no layer for neu-card")
	}
	b := m.Boxes["neu-card"]
	if r := l.Region; r[0] > b[0]-40 || r[1] > b[1]-40 || r[0]+r[2] < b[0]+b[2]+40 || r[1]+r[3] < b[1]+b[3]+40 {
		t.Errorf("region %v does not cover the 8px offset, 16px blur shadows around %v", r, b)
	}
	if bytes.Contains([]byte(l.SVG), []byte(`data-paprika-id="neu-card-title"`)) {
		t.Error("the layer of a card without filter must leave its children to the vector pass")
	}
}
