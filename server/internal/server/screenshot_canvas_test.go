package server

import (
	"context"
	"strings"
	"testing"

	"github.com/paprikaoss/paprika/server/internal/core"
)

func wasmDoc(t *testing.T) *core.Document {
	t.Helper()
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	if out, isErr := callText(t, m, "create_nodes", obj("nodes", []any{obj("type", "rect", "id", "r", "width", 30.0, "height", 20.0, "fill", "#ff0000")})); isErr {
		t.Fatal(out)
	}
	return s.Doc()
}

func TestScreenshotWASMNeedsCanvas(t *testing.T) {
	c := &Chrome{}
	defer c.Close()
	_, _, _, err := c.ScreenshotWASM(context.Background(), "d", core.CreateDocument("T", "d"), "", 1)
	if err == nil || !strings.Contains(err.Error(), `renderer "wasm"`) || !strings.Contains(err.Error(), "paprika-render") {
		t.Fatalf("no sidecar: %v", err)
	}
}

func TestCanvasBase(t *testing.T) {
	for host, want := range map[string]string{"": "http://127.0.0.1:9", "0.0.0.0": "http://127.0.0.1:9", "localhost": "http://localhost:9", "::1": "http://[::1]:9"} {
		if got := canvasBase(host, 9); got != want {
			t.Errorf("%q: %s, want %s", host, got, want)
		}
	}
}

func TestRendererWASMArgOnPlainShot(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", &memShot{})
	out, isErr := callText(t, m, "render_screenshot", obj("renderer", "wasm"))
	if !isErr || !strings.Contains(out, `renderer "wasm" is not available`) {
		t.Fatalf("%v %q", isErr, out)
	}
	if _, isErr = callText(t, m, "render_screenshot", obj("renderer", "gpu")); !isErr {
		t.Fatal("renderer gpu accepted")
	}
}

func TestScreenshotWASMCapture(t *testing.T) {
	c := sidecarChrome(t)
	doc := wasmDoc(t)
	png, w, h, err := c.ScreenshotWASM(context.Background(), "ws one", doc, "r", 2)
	if err != nil {
		t.Fatal(err)
	}
	if w != 60 || h != 40 {
		t.Fatalf("size %d×%d", w, h)
	}
	if r, g, b := pngPixel(t, png, 5, 5); r < 250 || g > 5 || b > 5 {
		t.Fatalf("pixel %x %x %x", r, g, b)
	}
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", c)
	if _, isErr := callText(t, m, "render_screenshot", obj("renderer", "wasm", "mode", "dark")); !isErr {
		t.Fatal("mode accepted with wasm")
	}
}

func TestScreenshotWASMRejectsMissingNode(t *testing.T) {
	c := sidecarChrome(t)
	_, _, _, err := c.ScreenshotWASM(context.Background(), "d", wasmDoc(t), "missing", 1)
	if err == nil || !strings.Contains(err.Error(), `node "missing" does not exist`) {
		t.Fatalf("missing node: %v", err)
	}
}
