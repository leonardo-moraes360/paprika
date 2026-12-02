package asetest

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"

	"github.com/leonardo-moraes360/paprika/server/internal/aseprite"
)

type buf struct{ bytes.Buffer }

func (b *buf) u8(v int)  { b.WriteByte(byte(v)) }
func (b *buf) u16(v int) { _ = binary.Write(b, binary.LittleEndian, uint16(v)) }
func (b *buf) u32(v int) { _ = binary.Write(b, binary.LittleEndian, uint32(v)) }
func (b *buf) zero(n int) {
	b.Write(make([]byte, n))
}
func (b *buf) str(s string) {
	b.u16(len(s))
	b.WriteString(s)
}

type Options struct {
	OldPalette bool
	RawCels    bool
	Slices     int
}

func chunk(out *buf, kind int, body []byte) {
	out.u32(len(body) + 6)
	out.u16(kind)
	out.Write(body)
}

func Encode(f *aseprite.File, o Options) []byte {
	var frames buf
	for i, fr := range f.Frames {
		var chunks buf
		n := 0
		if i == 0 {
			if o.OldPalette {
				var c buf
				c.u16(1)
				c.u8(0)
				c.u8(len(f.Palette) % 256)
				for _, p := range f.Palette {
					c.u8(int(p.R))
					c.u8(int(p.G))
					c.u8(int(p.B))
				}
				chunk(&chunks, 0x0004, c.Bytes())
				n++
			}
			for _, l := range f.Layers {
				var c buf
				flags := 0
				if l.Visible {
					flags |= 1
				}
				if l.Background {
					flags |= 8
				}
				if l.Reference {
					flags |= 64
				}
				c.u16(flags)
				c.u16(l.Type)
				c.u16(l.ChildLevel)
				c.zero(4)
				c.u16(l.BlendMode)
				c.u8(int(l.Opacity))
				c.zero(3)
				c.str(l.Name)
				if l.Type == aseprite.LayerTilemap {
					c.u32(0)
				}
				chunk(&chunks, 0x2004, c.Bytes())
				n++
			}
			if !o.OldPalette && len(f.Palette) > 0 {
				var c buf
				c.u32(len(f.Palette))
				c.u32(0)
				c.u32(len(f.Palette) - 1)
				c.zero(8)
				for _, p := range f.Palette {
					if p.Name != "" {
						c.u16(1)
					} else {
						c.u16(0)
					}
					c.u8(int(p.R))
					c.u8(int(p.G))
					c.u8(int(p.B))
					c.u8(int(p.A))
					if p.Name != "" {
						c.str(p.Name)
					}
				}
				chunk(&chunks, 0x2019, c.Bytes())
				n++
			}
			if len(f.Tags) > 0 {
				var c buf
				c.u16(len(f.Tags))
				c.zero(8)
				dirs := map[string]int{"forward": 0, "reverse": 1, "pingpong": 2, "pingpong_reverse": 3}
				for _, t := range f.Tags {
					c.u16(t.From)
					c.u16(t.To)
					c.u8(dirs[t.Direction])
					c.u16(t.Repeat)
					c.zero(10)
					c.str(t.Name)
				}
				chunk(&chunks, 0x2018, c.Bytes())
				n++
			}
			for range o.Slices {
				chunk(&chunks, 0x2022, []byte{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0})
				n++
			}
		}
		for _, cel := range fr.Cels {
			var c buf
			c.u16(cel.Layer)
			c.u16(int(uint16(int16(cel.X))))
			c.u16(int(uint16(int16(cel.Y))))
			c.u8(int(cel.Opacity))
			switch {
			case cel.Link >= 0:
				c.u16(1)
				c.u16(int(uint16(int16(cel.ZIndex))))
				c.zero(5)
				c.u16(cel.Link)
			case o.RawCels:
				c.u16(0)
				c.u16(int(uint16(int16(cel.ZIndex))))
				c.zero(5)
				c.u16(cel.W)
				c.u16(cel.H)
				c.Write(cel.Pixels)
			default:
				c.u16(2)
				c.u16(int(uint16(int16(cel.ZIndex))))
				c.zero(5)
				c.u16(cel.W)
				c.u16(cel.H)
				zw := zlib.NewWriter(&c)
				_, _ = zw.Write(cel.Pixels)
				_ = zw.Close()
			}
			chunk(&chunks, 0x2005, c.Bytes())
			n++
		}
		frames.u32(16 + chunks.Len())
		frames.u16(0xF1FA)
		frames.u16(min(n, 0xFFFF))
		frames.u16(fr.Duration)
		frames.zero(2)
		frames.u32(n)
		frames.Write(chunks.Bytes())
	}
	var out buf
	out.u32(128 + frames.Len())
	out.u16(0xA5E0)
	out.u16(len(f.Frames))
	out.u16(f.Width)
	out.u16(f.Height)
	out.u16(f.Depth)
	out.u32(1)
	out.u16(100)
	out.zero(8)
	out.u8(f.TransparentIndex)
	out.zero(3)
	out.u16(len(f.Palette))
	out.zero(128 - out.Len())
	out.Write(frames.Bytes())
	return out.Bytes()
}
