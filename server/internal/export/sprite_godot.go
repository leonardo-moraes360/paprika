package export

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
)

type sheetAnimation struct {
	Name            string  `json:"name"`
	Frames          []int   `json:"frames"`
	Direction       string  `json:"direction"`
	Loop            bool    `json:"loop"`
	Repeat          *int    `json:"repeat,omitempty"`
	TotalDurationMs int     `json:"totalDurationMs"`
	FPS             float64 `json:"fps"`
}

type aseLayer struct {
	Name      string `json:"name"`
	Opacity   int    `json:"opacity"`
	BlendMode string `json:"blendMode"`
}

type aseFrameTag struct {
	Name      string `json:"name"`
	From      int    `json:"from"`
	To        int    `json:"to"`
	Direction string `json:"direction"`
	Repeat    string `json:"repeat,omitempty"`
}

func spriteSheetLayers(doc *core.Document, sprite *core.Node) []aseLayer {
	out := make([]aseLayer, 0)
	for _, lid := range sprite.Strings("children") {
		l := core.GetNode(doc, lid)
		if l == nil || l.Str("type") != "sprite_layer" || l.Bool("reference") {
			continue
		}
		op := 1.0
		if l.Has("opacity") {
			op = l.Num("opacity")
		}
		byteOp := max(0, min(255, int(math.Round(op*255))))
		out = append(out, aseLayer{
			Name:      l.Str("name"),
			Opacity:   byteOp,
			BlendMode: "normal",
		})
	}
	return out
}

func spriteSheetAnimations(run spriteRun, durations []int) []sheetAnimation {
	build := func(name string, indices []int, dir string, repeat *int) sheetAnimation {
		order := playOrder(indices, dir)
		outFrames := make([]int, len(order))
		total := 0
		for i, idx := range order {
			f := run.frames[idx]
			outFrames[i] = f
			total += durations[f]
		}
		fps := 0.0
		if total > 0 {
			fps = core.Round4(float64(len(order)*1000) / float64(total))
		}
		return sheetAnimation{
			Name:            name,
			Frames:          outFrames,
			Direction:       dir,
			Loop:            repeat == nil || *repeat != 1,
			Repeat:          repeat,
			TotalDurationMs: total,
			FPS:             fps,
		}
	}
	if len(run.tags) == 0 {
		indices := make([]int, len(run.frames))
		for i := range indices {
			indices[i] = i
		}
		return []sheetAnimation{build("default", indices, "forward", nil)}
	}
	out := make([]sheetAnimation, 0, len(run.tags))
	for _, t := range run.tags {
		indices := make([]int, 0, t.To-t.From+1)
		for i := t.From; i <= t.To && i < len(run.frames); i++ {
			indices = append(indices, i)
		}
		if len(indices) == 0 {
			continue
		}
		out = append(out, build(t.Name, indices, t.Direction, t.Repeat))
	}
	return out
}

func godotEscape(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `"`, `\"`)
	return s
}

func godotFormatFloat(v float64) string {
	s := strconv.FormatFloat(core.Round4(v), 'f', -1, 64)
	if !strings.Contains(s, ".") {
		s += ".0"
	}
	return s
}

func godotSpriteFrames(run spriteRun, durations []int, rects []sheetRect, imageName string) []byte {
	n := len(run.frames)
	var b strings.Builder
	fmt.Fprintf(&b, "[gd_resource type=\"SpriteFrames\" load_steps=%d format=3]\n\n", n+2)
	fmt.Fprintf(&b, "[ext_resource type=\"Texture2D\" path=\"res://%s\" id=\"1_sheet\"]\n\n", godotEscape(imageName))
	for i, r := range rects {
		fmt.Fprintf(&b, "[sub_resource type=\"AtlasTexture\" id=\"AtlasTexture_%d\"]\n", i+1)
		b.WriteString("atlas = ExtResource(\"1_sheet\")\n")
		fmt.Fprintf(&b, "region = Rect2(%d, %d, %d, %d)\n\n", r.X, r.Y, r.W, r.H)
	}
	b.WriteString("[resource]\n")
	b.WriteString("animations = [")

	type animSpec struct {
		name    string
		indices []int
		dir     string
		loop    bool
	}
	var specs []animSpec
	if len(run.tags) == 0 {
		indices := make([]int, n)
		for i := range indices {
			indices[i] = i
		}
		specs = append(specs, animSpec{name: "default", indices: indices, dir: "forward", loop: true})
	} else {
		for _, t := range run.tags {
			indices := make([]int, 0, t.To-t.From+1)
			for i := t.From; i <= t.To && i < n; i++ {
				indices = append(indices, i)
			}
			if len(indices) == 0 {
				continue
			}
			loop := t.Repeat == nil || *t.Repeat != 1
			specs = append(specs, animSpec{name: t.Name, indices: indices, dir: t.Direction, loop: loop})
		}
	}

	for si, sp := range specs {
		if si > 0 {
			b.WriteString(", ")
		}
		order := playOrder(sp.indices, sp.dir)
		baseDur := 0
		for _, idx := range order {
			d := durations[run.frames[idx]]
			if baseDur == 0 || d < baseDur {
				baseDur = d
			}
		}
		if baseDur <= 0 {
			baseDur = 100
		}
		speed := 1000.0 / float64(baseDur)
		b.WriteString("{\n\"frames\": [")
		for oi, idx := range order {
			if oi > 0 {
				b.WriteString(", ")
			}
			mult := float64(durations[run.frames[idx]]) / float64(baseDur)
			fmt.Fprintf(&b, "{\n\"duration\": %s,\n\"texture\": SubResource(\"AtlasTexture_%d\")\n}", godotFormatFloat(mult), idx+1)
		}
		fmt.Fprintf(&b, "],\n\"loop\": %t,\n\"name\": &\"%s\",\n\"speed\": %s\n}", sp.loop, godotEscape(sp.name), godotFormatFloat(speed))
	}
	b.WriteString("]\n")
	return []byte(b.String())
}
