package export

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/gif"
	"image/png"
	"slices"
	"strings"
	"testing"

	"github.com/gen2brain/webp"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func spriteExportDoc(t *testing.T) *core.Document {
	t.Helper()
	cel := func(a, b byte) any {
		return jsonv.NewObject("x", 0.0, "y", 0.0, "w", 2.0, "h", 1.0, "data", core.EncodeCel([]byte{a, b}, 1))
	}
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject(
		"type", "sprite", "id", "s", "name", "Hero", "gridWidth", 2.0, "gridHeight", 1.0,
		"palette", []any{jsonv.NewObject("color", "#00000000"), jsonv.NewObject("color", "#ff0000"), jsonv.NewObject("color", "#0000ff")},
		"frames", []any{jsonv.NewObject("duration", 100.0), jsonv.NewObject("duration", 50.0), jsonv.NewObject("duration", 200.0)},
		"tags", []any{jsonv.NewObject("name", "walk", "from", 1.0, "to", 2.0, "direction", "pingpong")},
		"children", []any{jsonv.NewObject("type", "sprite_layer", "id", "l", "cels", jsonv.NewObject("0", cel(1, 0), "1", cel(2, 1), "2", cel(0, 2)))},
	))})
	if err != nil {
		t.Fatal(err)
	}
	return r.Doc
}

func TestSpriteSheetLayoutsAndJSON(t *testing.T) {
	doc := spriteExportDoc(t)
	for _, c := range []struct {
		layout string
		w, h   int
		second sheetRect
	}{
		{"rows", 2*2*3 + 2*1, 2, sheetRect{5, 0, 4, 2}},
		{"columns", 4, 2*3 + 2*1, sheetRect{0, 3, 4, 2}},
		{"packed", 4*2 + 1, 2*2 + 1, sheetRect{5, 0, 4, 2}},
	} {
		res, err := ExportSprite(doc, "s", "hero", SpriteOptions{Format: SpriteSheet, Layout: c.layout, Padding: 1, Scale: 2})
		if err != nil {
			t.Fatal(err)
		}
		if res.Width != c.w || res.Height != c.h || len(res.Files) != 2 {
			t.Fatalf("%s: %d×%d files=%d", c.layout, res.Width, res.Height, len(res.Files))
		}
		if res.Files[0].Name != "hero-sheet.png" || res.Files[1].Name != "hero-sheet.json" {
			t.Fatalf("names %q %q", res.Files[0].Name, res.Files[1].Name)
		}
		img, err := png.Decode(bytes.NewReader(res.Files[0].Data))
		if err != nil {
			t.Fatal(err)
		}
		if img.Bounds().Dx() != c.w || img.Bounds().Dy() != c.h {
			t.Fatalf("%s: png %v", c.layout, img.Bounds())
		}
		_, _, _, a := img.At(c.second.X, c.second.Y).RGBA()
		if r, _, b, _ := img.At(c.second.X+1, c.second.Y+1).RGBA(); a != 0xffff || r != 0 || b != 0xffff {
			t.Fatalf("%s: second frame pixels wrong", c.layout)
		}
		var meta struct {
			Image  string
			Frames []struct{ Frame, X, Y, W, H, Duration int }
			Tags   []struct {
				Name      string
				From, To  int
				Direction string
			}
		}
		if err := json.Unmarshal(res.Files[1].Data, &meta); err != nil {
			t.Fatal(err)
		}
		f := meta.Frames[1]
		if meta.Image != "hero-sheet.png" || len(meta.Frames) != 3 || f.X != c.second.X || f.Y != c.second.Y || f.W != 4 || f.Duration != 50 {
			t.Fatalf("%s: meta %+v", c.layout, meta)
		}
		if len(meta.Tags) != 1 || meta.Tags[0].From != 1 || meta.Tags[0].Direction != "pingpong" {
			t.Fatalf("tags %+v", meta.Tags)
		}
	}
}

func TestSpriteSheetAsepriteJSONAndTag(t *testing.T) {
	res, err := ExportSprite(spriteExportDoc(t), "s", "hero", SpriteOptions{Format: SpriteSheet, Tag: "walk", Scale: 1, JSON: "aseprite"})
	if err != nil {
		t.Fatal(err)
	}
	var ase struct {
		Frames []struct {
			Filename   string
			Frame      sheetRect
			SourceSize sheetSize
			Duration   int
		}
		Meta struct {
			App, Image, Format, Scale string
			Size                      sheetSize
			FrameTags                 []sheetTag
		}
	}
	if err := json.Unmarshal(res.Files[1].Data, &ase); err != nil {
		t.Fatal(err)
	}
	if len(ase.Frames) != 2 || ase.Frames[1].Filename != "hero 1" || ase.Frames[1].Frame.X != 2 || ase.Frames[0].Duration != 50 || ase.Frames[1].SourceSize.W != 2 {
		t.Fatalf("frames %+v", ase.Frames)
	}
	if ase.Meta.Image != "hero-sheet.png" || ase.Meta.Format != "RGBA8888" || ase.Meta.Scale != "1" || ase.Meta.Size.W != 4 {
		t.Fatalf("meta %+v", ase.Meta)
	}
	if len(ase.Meta.FrameTags) != 1 || ase.Meta.FrameTags[0] != (sheetTag{Name: "walk", From: 0, To: 1, Direction: "pingpong"}) {
		t.Fatalf("tags %+v", ase.Meta.FrameTags)
	}
}

func TestSpriteGIF(t *testing.T) {
	res, err := ExportSprite(spriteExportDoc(t), "s", "hero", SpriteOptions{Format: SpriteGIF, Scale: 3, Once: true})
	if err != nil {
		t.Fatal(err)
	}
	if res.Files[0].Name != "hero.gif" || res.Files[0].Mime != "image/gif" || len(res.Warnings) != 0 {
		t.Fatalf("file %+v warnings %v", res.Files[0].Name, res.Warnings)
	}
	g, err := gif.DecodeAll(bytes.NewReader(res.Files[0].Data))
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Image) != 3 || !slices.Equal(g.Delay, []int{10, 5, 20}) || g.LoopCount != -1 {
		t.Fatalf("frames=%d delays=%v loop=%d", len(g.Image), g.Delay, g.LoopCount)
	}
	first := g.Image[0]
	if first.Bounds().Dx() != 6 || first.Bounds().Dy() != 3 {
		t.Fatalf("bounds %v", first.Bounds())
	}
	if r, _, _, _ := first.At(0, 0).RGBA(); r != 0xffff {
		t.Fatal("first pixel must be red")
	}
	if _, _, _, a := first.At(4, 0).RGBA(); a != 0 {
		t.Fatal("empty pixel must be transparent")
	}
}

func TestSpriteGIFLoopsAndPlaysTheTagDirection(t *testing.T) {
	res, err := ExportSprite(spriteExportDoc(t), "s", "hero", SpriteOptions{Format: SpriteGIF, Tag: "walk", Scale: 1})
	if err != nil {
		t.Fatal(err)
	}
	g, _ := gif.DecodeAll(bytes.NewReader(res.Files[0].Data))
	if g.LoopCount != 0 || !slices.Equal(g.Delay, []int{5, 20}) {
		t.Fatalf("loop=%d delays=%v", g.LoopCount, g.Delay)
	}
	if got := playOrder([]int{1, 2, 3, 4}, "pingpong"); !slices.Equal(got, []int{1, 2, 3, 4, 3, 2}) {
		t.Fatalf("pingpong %v", got)
	}
	if got := playOrder([]int{1, 2, 3}, "pingpong_reverse"); !slices.Equal(got, []int{3, 2, 1, 2}) {
		t.Fatalf("pingpong_reverse %v", got)
	}
	if got := playOrder([]int{1, 2}, "reverse"); !slices.Equal(got, []int{2, 1}) {
		t.Fatalf("reverse %v", got)
	}
}

func TestSpriteGIFFallsBackPastTheExactPalette(t *testing.T) {
	m := image.NewNRGBA(image.Rect(0, 0, 300, 1))
	for x := range 300 {
		m.Pix[x*4], m.Pix[x*4+1], m.Pix[x*4+3] = byte(x), byte(x/256), 255
	}
	data, warnings, err := encodeGIF([]*image.NRGBA{m}, []int{100}, false)
	if err != nil || len(warnings) != 1 {
		t.Fatalf("err=%v warnings=%v", err, warnings)
	}
	if _, err := gif.DecodeAll(bytes.NewReader(data)); err != nil {
		t.Fatal(err)
	}
}

func TestSpriteWebPIsAnimated(t *testing.T) {
	res, err := ExportSprite(spriteExportDoc(t), "s", "hero", SpriteOptions{Format: SpriteWebP, Scale: 2})
	if err != nil {
		t.Fatal(err)
	}
	if res.Files[0].Name != "hero.webp" || res.Frames != 3 {
		t.Fatalf("%s frames=%d", res.Files[0].Name, res.Frames)
	}
	anim, err := webp.DecodeAll(bytes.NewReader(res.Files[0].Data))
	if err != nil {
		t.Fatal(err)
	}
	if len(anim.Image) != 3 || anim.Image[0].Bounds().Dx() != 4 {
		t.Fatalf("frames=%d", len(anim.Image))
	}
	if r, _, _, a := anim.Image[0].At(0, 0).RGBA(); r != 0xffff || a != 0xffff {
		t.Fatal("lossless first pixel must stay red")
	}
}

func TestSpriteFramesZip(t *testing.T) {
	res, err := ExportSprite(spriteExportDoc(t), "s", "hero", SpriteOptions{Format: SpriteFrames, Tag: "walk", Scale: 4})
	if err != nil {
		t.Fatal(err)
	}
	if res.Files[0].Name != "hero-frames.zip" {
		t.Fatal(res.Files[0].Name)
	}
	zr, err := zip.NewReader(bytes.NewReader(res.Files[0].Data), int64(len(res.Files[0].Data)))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range zr.File {
		names = append(names, f.Name)
		rc, _ := f.Open()
		img, err := png.Decode(rc)
		rc.Close()
		if err != nil || img.Bounds().Dx() != 8 || img.Bounds().Dy() != 4 {
			t.Fatalf("%s: %v", f.Name, err)
		}
	}
	if !slices.Equal(names, []string{"hero-1.png", "hero-2.png"}) {
		t.Fatalf("names %v", names)
	}
}

func TestSpriteExportRejects(t *testing.T) {
	doc := spriteExportDoc(t)
	if w, h := SpriteSheetSize(64, 64, 10, 4, 2, "packed"); w != 4*256+3*2 || h != 3*256+2*2 {
		t.Fatalf("packed size %d×%d", w, h)
	}
	for _, c := range []struct {
		id   string
		o    SpriteOptions
		want string
	}{
		{"nope", SpriteOptions{Format: SpriteSheet, Scale: 1}, "not a sprite"},
		{"s", SpriteOptions{Format: SpriteSheet, Scale: 0}, "scale"},
		{"s", SpriteOptions{Format: SpriteSheet, Scale: 1, Padding: 65}, "padding"},
		{"s", SpriteOptions{Format: SpriteSheet, Scale: 1, Tag: "run"}, "tags: walk"},
		{"s", SpriteOptions{Format: "bmp", Scale: 1}, "unsupported"},
	} {
		if _, err := ExportSprite(doc, c.id, "hero", c.o); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("%+v: err=%v want %q", c.o, err, c.want)
		}
	}
}

func TestSpriteSheetRigMetadataAndPosedPixels(t *testing.T) {
	cel := jsonv.NewObject("x", 1.0, "y", 1.0, "w", 1.0, "h", 1.0, "data", core.EncodeCel([]byte{1}, 1))
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject(
		"type", "sprite", "id", "s", "name", "Rigged", "gridWidth", 4.0, "gridHeight", 4.0,
		"palette", []any{jsonv.NewObject("color", "#00000000"), jsonv.NewObject("color", "#ff0000")},
		"frames", []any{jsonv.NewObject("duration", 100.0), jsonv.NewObject("duration", 100.0)},
		"rig", jsonv.NewObject(
			"bones", []any{jsonv.NewObject("id", "root", "name", "Root", "parentId", nil, "x", 1.0, "y", 1.0, "rotation", 0.0, "length", 2.0)},
			"poses", jsonv.NewObject("1", jsonv.NewObject("root", jsonv.NewObject("dx", 2.0, "dy", 1.0))),
		),
		"children", []any{jsonv.NewObject("type", "sprite_layer", "id", "l", "boneId", "root", "cels", jsonv.NewObject("0", cel, "1", jsonv.NewObject("link", 0.0)))},
	))})
	if err != nil {
		t.Fatal(err)
	}
	res, err := ExportSprite(r.Doc, "s", "rigged", SpriteOptions{Format: SpriteSheet, Scale: 1})
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(res.Files[0].Data))
	if err != nil {
		t.Fatal(err)
	}
	// Frame 0 at (0..3, 0..3): pixel (1,1) is red.
	if red, _, _, a := img.At(1, 1).RGBA(); red != 0xffff || a != 0xffff {
		t.Fatalf("frame 0 pixel (1,1) not red")
	}
	// Frame 1 at (4..7, 0..3): shifted by (+2, +1) -> pixel (4+3, 2) = (7, 2) is red, (4+1, 1) is transparent.
	if red, _, _, a := img.At(7, 2).RGBA(); red != 0xffff || a != 0xffff {
		t.Fatalf("frame 1 posed pixel (7,2) not red")
	}
	if _, _, _, a := img.At(5, 1).RGBA(); a != 0 {
		t.Fatalf("frame 1 old pixel (5,1) should be transparent")
	}
	var meta struct {
		Rig *sheetRig `json:"rig"`
	}
	if err := json.Unmarshal(res.Files[1].Data, &meta); err != nil {
		t.Fatal(err)
	}
	if meta.Rig == nil || len(meta.Rig.Bones) != 1 || meta.Rig.Bones[0].TipX != 3 || meta.Rig.Bindings["l"] != "root" {
		t.Fatalf("rig meta %+v", meta.Rig)
	}
	if _, ok := meta.Rig.Poses["1"]["root"]; !ok {
		t.Fatalf("rig poses %+v", meta.Rig.Poses)
	}
}

func TestSpriteSheetGodotAndAsepriteLayers(t *testing.T) {
	cel := func(a, b byte) any {
		return jsonv.NewObject("x", 0.0, "y", 0.0, "w", 2.0, "h", 1.0, "data", core.EncodeCel([]byte{a, b}, 1))
	}
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject(
		"type", "sprite", "id", "s", "name", "Knight", "gridWidth", 2.0, "gridHeight", 1.0,
		"palette", []any{jsonv.NewObject("color", "#00000000"), jsonv.NewObject("color", "#ff0000"), jsonv.NewObject("color", "#0000ff")},
		"frames", []any{jsonv.NewObject("duration", 100.0), jsonv.NewObject("duration", 200.0), jsonv.NewObject("duration", 100.0)},
		"tags", []any{
			jsonv.NewObject("name", "walk", "from", 0.0, "to", 2.0, "direction", "pingpong"),
			jsonv.NewObject("name", "slash", "from", 1.0, "to", 2.0, "direction", "reverse", "repeat", 1.0),
		},
		"children", []any{
			jsonv.NewObject("type", "sprite_layer", "id", "body", "name", "Body", "opacity", 0.5, "cels", jsonv.NewObject("0", cel(1, 0), "1", cel(2, 1), "2", cel(0, 2))),
			jsonv.NewObject("type", "sprite_layer", "id", "ref", "name", "Ref", "reference", true),
		},
	))})
	if err != nil {
		t.Fatal(err)
	}

	godot, err := ExportSprite(r.Doc, "s", "knight", SpriteOptions{Format: SpriteSheet, Scale: 2, JSON: "godot"})
	if err != nil {
		t.Fatal(err)
	}
	if len(godot.Files) != 2 || godot.Files[0].Name != "knight-sheet.png" || godot.Files[1].Name != "knight.tres" {
		t.Fatalf("godot files %+v", godot.Files)
	}
	tres := string(godot.Files[1].Data)
	for _, want := range []string{
		`[gd_resource type="SpriteFrames" load_steps=5 format=3]`,
		`path="res://knight-sheet.png"`,
		`region = Rect2(4, 0, 4, 2)`,
		`"name": &"walk"`,
		`"loop": true`,
		`"speed": 10.0`,
		`"duration": 2.0`,
		`"name": &"slash"`,
		`"loop": false`,
	} {
		if !strings.Contains(tres, want) {
			t.Fatalf("tres missing %q:\n%s", want, tres)
		}
	}

	ase, err := ExportSprite(r.Doc, "s", "knight", SpriteOptions{Format: SpriteSheet, Scale: 1, JSON: "aseprite"})
	if err != nil {
		t.Fatal(err)
	}
	var aseMeta struct {
		Meta struct {
			Layers    []aseLayer    `json:"layers"`
			FrameTags []aseFrameTag `json:"frameTags"`
		} `json:"meta"`
	}
	if err := json.Unmarshal(ase.Files[1].Data, &aseMeta); err != nil {
		t.Fatal(err)
	}
	if len(aseMeta.Meta.Layers) != 1 || aseMeta.Meta.Layers[0].Name != "Body" || aseMeta.Meta.Layers[0].Opacity != 128 {
		t.Fatalf("aseprite layers %+v", aseMeta.Meta.Layers)
	}
	if len(aseMeta.Meta.FrameTags) != 2 || aseMeta.Meta.FrameTags[1].Repeat != "1" {
		t.Fatalf("aseprite tags %+v", aseMeta.Meta.FrameTags)
	}

	own, err := ExportSprite(r.Doc, "s", "knight", SpriteOptions{Format: SpriteSheet, Scale: 1, JSON: "paprika"})
	if err != nil {
		t.Fatal(err)
	}
	var ownMeta struct {
		Animations []sheetAnimation `json:"animations"`
	}
	if err := json.Unmarshal(own.Files[1].Data, &ownMeta); err != nil {
		t.Fatal(err)
	}
	if len(ownMeta.Animations) != 2 || !slices.Equal(ownMeta.Animations[0].Frames, []int{0, 1, 2, 1}) || !ownMeta.Animations[0].Loop || ownMeta.Animations[1].Loop {
		t.Fatalf("paprika animations %+v", ownMeta.Animations)
	}
}

func TestSpriteFilmstripWithOnionAndRigOverlay(t *testing.T) {
	cel := jsonv.NewObject("x", 1.0, "y", 1.0, "w", 1.0, "h", 1.0, "data", core.EncodeCel([]byte{1}, 1))
	r, err := core.ApplyOps(core.CreateDocument("t", "d"), []any{jsonv.NewObject("op", "create", "node", jsonv.NewObject(
		"type", "sprite", "id", "s", "name", "Bot", "gridWidth", 4.0, "gridHeight", 4.0,
		"palette", []any{jsonv.NewObject("color", "#00000000"), jsonv.NewObject("color", "#ff0000")},
		"frames", []any{jsonv.NewObject("duration", 100.0), jsonv.NewObject("duration", 100.0), jsonv.NewObject("duration", 100.0)},
		"tags", []any{jsonv.NewObject("name", "wave", "from", 0.0, "to", 2.0, "direction", "pingpong")},
		"rig", jsonv.NewObject(
			"bones", []any{jsonv.NewObject("id", "root", "name", "Root", "parentId", nil, "x", 1.0, "y", 1.0, "rotation", 0.0, "length", 2.0)},
			"poses", jsonv.NewObject("1", jsonv.NewObject("root", jsonv.NewObject("dx", 1.0)), "2", jsonv.NewObject("root", jsonv.NewObject("dx", 2.0))),
		),
		"children", []any{jsonv.NewObject("type", "sprite_layer", "id", "l", "boneId", "root", "cels", jsonv.NewObject("0", cel, "1", jsonv.NewObject("link", 0.0), "2", jsonv.NewObject("link", 0.0)))},
	))})
	if err != nil {
		t.Fatal(err)
	}
	before := 1
	after := 1
	plain, err := ExportSprite(r.Doc, "s", "bot", SpriteOptions{Format: SpriteFilmstrip, Tag: "wave", Scale: 8, PlayOrder: true, Columns: 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(plain.Files) != 1 || plain.Files[0].Name != "bot-filmstrip.png" || plain.Frames != 4 {
		t.Fatalf("filmstrip %+v", plain)
	}
	img, err := png.Decode(bytes.NewReader(plain.Files[0].Data))
	if err != nil {
		t.Fatal(err)
	}
	if img.Bounds().Dx() != plain.Width || img.Bounds().Dy() != plain.Height {
		t.Fatalf("bounds mismatch %v vs %dx%d", img.Bounds(), plain.Width, plain.Height)
	}
	rich, err := ExportSprite(r.Doc, "s", "bot", SpriteOptions{
		Format: SpriteFilmstrip, Tag: "wave", Scale: 8, PlayOrder: true, Columns: 2, ShowRig: true,
		Onion: &core.SpriteOnionOptions{Before: &before, After: &after},
	})
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(plain.Files[0].Data, rich.Files[0].Data) {
		t.Fatal("expected rig overlay + onion skin filmstrip to differ from plain filmstrip")
	}
}
