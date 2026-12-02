package server

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"strconv"
	"strings"

	"github.com/gen2brain/avif"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/render/renderv1"
)

const sidecarImageBudget = 192 * 1024 * 1024

func sidecarImage(src string) (rasterInfo, error) {
	data, err := decodeDataURL(src)
	if err != nil {
		return rasterInfo{}, err
	}
	info, err := sniffRaster(data)
	if err != nil {
		return rasterInfo{}, err
	}
	switch {
	case info.mime == "image/gif":
		return rasterInfo{}, errors.New("GIF is drawn by the browser")
	case info.animated:
		return rasterInfo{}, fmt.Errorf("animated %s is drawn by the browser", info.mime)
	}
	return info, nil
}

func sidecarPixels(src string) (*renderv1.Image, error) {
	info, err := sidecarImage(src)
	if err != nil {
		return nil, err
	}
	var img image.Image
	if info.mime == "image/avif" {
		img, err = avif.Decode(bytes.NewReader(info.data))
	} else {
		img, _, err = decodePixels(info)
	}
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 || b.Dx() > maxImageSide || b.Dy() > maxImageSide {
		return nil, fmt.Errorf("image is %dx%d", b.Dx(), b.Dy())
	}
	px := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(px, px.Bounds(), img, b.Min, draw.Src)
	return &renderv1.Image{Width: uint32(b.Dx()), Height: uint32(b.Dy()), Rgba: px.Pix}, nil
}

func spritePixels(doc *core.Document, src string) (*renderv1.Image, error) {
	id, frame, ok := strings.Cut(strings.TrimPrefix(src, "sprite:"), "@")
	f, err := strconv.Atoi(frame)
	if !ok || err != nil {
		return nil, fmt.Errorf("bad sprite picture %q", src)
	}
	r, err := core.SpriteRaster(doc, id, float64(f))
	if err != nil {
		return nil, err
	}
	return &renderv1.Image{Width: uint32(r.Width), Height: uint32(r.Height), Rgba: r.Data}, nil
}

func sidecarImages(doc *core.Document, srcs []string) []*renderv1.Image {
	out := make([]*renderv1.Image, len(srcs))
	budget := sidecarImageBudget
	for i, src := range srcs {
		var img *renderv1.Image
		var err error
		if strings.HasPrefix(src, "sprite:") {
			img, err = spritePixels(doc, src)
		} else {
			img, err = sidecarPixels(src)
		}
		if err != nil || len(img.Rgba) > budget {
			out[i] = &renderv1.Image{}
			continue
		}
		budget -= len(img.Rgba)
		out[i] = img
	}
	return out
}
