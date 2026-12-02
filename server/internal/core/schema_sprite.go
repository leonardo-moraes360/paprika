package core

import (
	"fmt"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	z "github.com/leonardo-moraes360/paprika/server/internal/zod"
)

const (
	SpriteMaxGrid      = 1024
	SpriteMaxFrames    = 512
	SpriteMaxLayers    = 64
	SpriteMaxPalette   = 256
	SpriteMaxLayerData = 4_000_000
	celShapeMsg        = "a cel is {x, y, w, h, data} or {link: frame}"
)

func spriteInt(min, max float64) z.Schema { return z.Int().Min(min).Max(max) }

func spritePaletteEntrySchema() z.Schema {
	return z.Object(
		z.Field{Name: "color", Schema: z.String().Regex(`^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|\$[A-Za-z0-9_.-]+)$`, `/^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|\$[\w.-]+)$/`, `a palette color is "#rrggbb", "#rrggbbaa" or "$token"`)},
		z.Field{Name: "name", Schema: z.Optional(z.String().Max(100))},
	)
}

func spriteFrameSchema() z.Schema {
	return z.Object(z.Field{Name: "duration", Schema: z.Default(spriteInt(1, 65_535), 100.0)})
}

func spriteTagSchema() z.Schema {
	return z.Object(
		z.Field{Name: "name", Schema: z.String().Min(1).Max(100)},
		z.Field{Name: "from", Schema: spriteInt(0, SpriteMaxFrames-1)},
		z.Field{Name: "to", Schema: spriteInt(0, SpriteMaxFrames-1)},
		z.Field{Name: "direction", Schema: z.Default(z.Enum("forward", "reverse", "pingpong", "pingpong_reverse"), "forward")},
		z.Field{Name: "repeat", Schema: z.Optional(spriteInt(0, 65_535))},
	)
}

func spriteCelSchema() z.Schema {
	return z.Object(
		z.Field{Name: "x", Schema: z.Optional(spriteInt(0, SpriteMaxGrid-1))},
		z.Field{Name: "y", Schema: z.Optional(spriteInt(0, SpriteMaxGrid-1))},
		z.Field{Name: "w", Schema: z.Optional(spriteInt(1, SpriteMaxGrid))},
		z.Field{Name: "h", Schema: z.Optional(spriteInt(1, SpriteMaxGrid))},
		z.Field{Name: "data", Schema: z.Optional(z.String().Max(SpriteMaxLayerData))},
		z.Field{Name: "link", Schema: z.Optional(spriteInt(0, SpriteMaxFrames-1))},
	).Check(func(v any) string {
		o, _ := v.(*jsonv.Object)
		if o == nil {
			return ""
		}
		pixels := 0
		for _, k := range []string{"x", "y", "w", "h", "data"} {
			if o.Has(k) {
				pixels++
			}
		}
		if o.Has("link") && pixels == 0 || !o.Has("link") && pixels == 5 {
			return ""
		}
		return celShapeMsg
	})
}

func spriteSchema() *z.ObjectSchema {
	return nodeSchema("sprite",
		z.Field{Name: "children", Schema: z.Default(z.Array(z.String()).Max(SpriteMaxLayers), []any{})},
		z.Field{Name: "gridWidth", Schema: z.Default(spriteInt(1, SpriteMaxGrid), 16.0)},
		z.Field{Name: "gridHeight", Schema: z.Default(spriteInt(1, SpriteMaxGrid), 16.0)},
		z.Field{Name: "colorMode", Schema: z.Default(z.Enum("indexed", "rgba"), "indexed")},
		z.Field{Name: "palette", Schema: z.Default(z.Array(spritePaletteEntrySchema()).Max(SpriteMaxPalette), []any{})},
		z.Field{Name: "transparentIndex", Schema: z.Default(z.Nullable(spriteInt(0, SpriteMaxPalette-1)), 0.0)},
		z.Field{Name: "frames", Schema: z.Default(z.Array(spriteFrameSchema()).Min(1).Max(SpriteMaxFrames), []any{jsonv.NewObject("duration", 100.0)})},
		z.Field{Name: "tags", Schema: z.Default(z.Array(spriteTagSchema()).Max(256), []any{})},
	).Extend(z.Field{Name: "radius", Schema: cornerRadiusSchema()}).Issues(checkSpriteTags)
}

func checkSpriteTags(v *jsonv.Object) []z.ObjectIssue {
	frames := len(v.Arr("frames"))
	var issues []z.ObjectIssue
	for k, item := range v.Arr("tags") {
		t, ok := item.(*jsonv.Object)
		if !ok {
			continue
		}
		from, to := int(t.Num("from")), int(t.Num("to"))
		if from > to {
			issues = append(issues, z.ObjectIssue{Path: []any{"tags", k}, Message: fmt.Sprintf("tag %q starts after it ends (from %d, to %d)", t.Str("name"), from, to)})
		} else if to >= frames {
			issues = append(issues, z.ObjectIssue{Path: []any{"tags", k}, Message: fmt.Sprintf("tag %q ends at frame %d; the sprite has %d frame(s)", t.Str("name"), to, frames)})
		}
	}
	return issues
}

func spriteLayerSchema() *z.ObjectSchema {
	return z.Object(
		baseField("id"), baseField("name"), baseField("parentId"),
		z.Field{Name: "type", Schema: z.Literal("sprite_layer")},
		baseField("opacity"), baseField("visible"), baseField("locked"),
		z.Field{Name: "reference", Schema: z.Optional(z.Bool())},
		z.Field{Name: "cels", Schema: z.Default(z.Record(z.String().Regex(`^(0|[1-9][0-9]{0,2})$`, `/^(0|[1-9][0-9]{0,2})$/`, "a cel key is a frame index (0, 1, 2...)"), spriteCelSchema()), jsonv.NewObject())},
	)
}

func paintBoxFields() []z.Field {
	return []z.Field{
		{Name: "x", Schema: spriteInt(0, SpriteMaxGrid-1)},
		{Name: "y", Schema: spriteInt(0, SpriteMaxGrid-1)},
		{Name: "w", Schema: spriteInt(1, SpriteMaxGrid)},
		{Name: "h", Schema: spriteInt(1, SpriteMaxGrid)},
	}
}
