package core

import (
	"slices"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func bytesOf(arr []any) []byte {
	out := make([]byte, len(arr))
	for i, v := range arr {
		out[i] = byte(v.(float64))
	}
	return out
}

func intsOf(b []byte) []any {
	out := make([]any, len(b))
	for i, v := range b {
		out[i] = float64(v)
	}
	return out
}

func TestGoldenSpriteCodec(t *testing.T) {
	g := loadGolden(t).Obj("spriteCodec")
	for _, v := range g.Arr("rle") {
		c := v.(*jsonv.Object)
		px, bpp := bytesOf(c.Arr("px")), int(c.Num("bpp"))
		if got := RLEEncode(px, bpp); !slices.Equal(got, bytesOf(c.Arr("packed"))) {
			t.Errorf("rle %v: got %v want %v", c.Arr("px"), got, c.Arr("packed"))
		}
		eq(t, "cel", EncodeCel(px, bpp), c.Str("cel"))
	}
	for _, v := range g.Arr("decode") {
		c := v.(*jsonv.Object)
		got, msg := RLEDecode(bytesOf(c.Arr("data")), int(c.Num("bpp")), int(c.Num("n")))
		var res any = msg
		if msg == "" {
			res = intsOf(got)
		}
		r, _ := c.Get("result")
		eq(t, "decode "+jsonv.Stringify(c.Arr("data"), ""), jsonv.Stringify(res, ""), jsonv.Stringify(r, ""))
	}
	for _, v := range g.Arr("b64") {
		c := v.(*jsonv.Object)
		got, ok := Base64Decode(c.Str("s"))
		var res, again any
		if ok {
			res, again = intsOf(got), Base64Encode(got)
		}
		r, _ := c.Get("result")
		a, _ := c.Get("again")
		eq(t, "b64 "+c.Str("s"), jsonv.Stringify([]any{res, again}, ""), jsonv.Stringify([]any{r, a}, ""))
	}
}

func TestGoldenSpriteRaster(t *testing.T) {
	g := loadGolden(t)
	docs := baseDocs(t, g)
	for _, v := range g.Arr("spriteRasters") {
		c := v.(*jsonv.Object)
		r, err := SpriteRaster(docs[c.Str("doc")], c.Str("id"), c.Num("frame"))
		label := c.Str("doc") + "/" + c.Str("id") + "/" + jsonv.FormatNumber(c.Num("frame"))
		if c.Has("error") {
			if err == nil {
				t.Errorf("%s: expected error %q", label, c.Str("error"))
				continue
			}
			eq(t, label, err.Error(), c.Str("error"))
			continue
		}
		if err != nil {
			t.Errorf("%s: %v", label, err)
			continue
		}
		want := c.Obj("result")
		got := jsonv.NewObject("width", float64(r.Width), "height", float64(r.Height), "data", intsOf(r.Data))
		eq(t, label, jsonv.Stringify(got, ""), jsonv.Stringify(want, ""))
	}
}
