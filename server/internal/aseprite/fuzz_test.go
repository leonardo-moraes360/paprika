package aseprite

import "testing"

func FuzzDecodeAseprite(f *testing.F) {
	// Minimal 128-byte header with valid magic 0xA5E0.
	hdr := make([]byte, 128)
	hdr[4] = 0xE0
	hdr[5] = 0xA5
	hdr[6] = 1  // 1 frame
	hdr[8] = 8  // width
	hdr[10] = 8 // height
	hdr[12] = 32
	f.Add(hdr)
	f.Add([]byte{})
	f.Add([]byte("not an aseprite file"))
	f.Fuzz(func(t *testing.T, data []byte) {
		if len(data) > 256*1024 {
			return
		}
		_, _ = Decode(data)
	})
}
