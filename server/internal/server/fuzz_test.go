package server

import (
	"testing"

	"github.com/paprikaoss/paprika/server/internal/core"
	"github.com/paprikaoss/paprika/server/internal/jsonv"
)

func FuzzSniffRaster(f *testing.F) {
	f.Add([]byte("\x89PNG\r\n\x1a\n"))
	f.Add([]byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10})
	f.Add([]byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"))
	f.Add([]byte("RIFF\x18\x00\x00\x00WEBPVP8L\x0c\x00\x00\x00\x2f\x00\x00\x00\x00"))
	f.Add([]byte("\x00\x00\x00\x14ftypavif\x00\x00\x00\x00avif"))
	f.Fuzz(func(t *testing.T, data []byte) {
		if len(data) > 256*1024 {
			return
		}
		_, _ = sniffRaster(data)
	})
}

func FuzzCheckPackageContent(f *testing.F) {
	f.Add([]byte(`{"format":"paprika/1","id":"d1","name":"Lib","tokens":{"bg":"url(https://evil.example)"},"rootIds":[],"nodes":{}}`))
	f.Add([]byte(`{"format":"paprika/1","id":"d1","name":"Lib","tokens":{"bg":"\\75rl(https://evil.example)"},"rootIds":[],"nodes":{}}`))
	f.Add([]byte(`{"format":"paprika/1","id":"d1","name":"Lib","tokens":{},"rootIds":[],"nodes":{},"assets":{"a":"data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="}}`))
	f.Fuzz(func(t *testing.T, raw []byte) {
		if len(raw) > 64*1024 {
			return
		}
		v, err := jsonv.Parse(raw)
		if err != nil {
			return
		}
		doc, err := core.ParseDocument(v)
		if err != nil {
			return
		}
		_ = checkPackageContent(doc)
	})
}
