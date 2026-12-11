package server

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"

	"github.com/paprikaoss/paprika/server/internal/core"
)

type WASMScreenshotter interface {
	ScreenshotWASM(ctx context.Context, workspaceID string, doc *core.Document, rootID string, scale float64) (png []byte, width, height int, err error)
}

func canvasBase(host string, port int) string {
	switch host {
	case "", "0.0.0.0", "::", "[::]":
		host = "127.0.0.1"
	}
	return (&url.URL{Scheme: "http", Host: net.JoinHostPort(host, strconv.Itoa(port))}).String()
}

func (c *Chrome) ScreenshotWASM(ctx context.Context, _ string, doc *core.Document, rootID string, scale float64) ([]byte, int, int, error) {
	if c.Render == nil {
		return nil, 0, 0, errors.New(`renderer "wasm" is unavailable: paprika-render sidecar not found. Build it with 'cargo build --release --features server' in crates/render or set PAPRIKA_RENDER`)
	}
	id := rootID
	if id == "" {
		id = core.ContentPageID(doc)
	}
	if id != "" && core.GetNode(doc, id) == nil {
		return nil, 0, 0, fmt.Errorf(`renderer "wasm": node "%s" does not exist`, id)
	}
	png, w, h, _, err := c.renderSidecar(ctx, c.Render, doc, rootID, scale, "")
	return png, w, h, err
}
