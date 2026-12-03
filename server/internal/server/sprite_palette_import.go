package server

import (
	"bufio"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/vision"
)

type targetPalette struct {
	entries []any
	rgba    [][4]uint8
	nearest bool
}

func parseGPL(text string) ([]any, error) {
	sc := bufio.NewScanner(strings.NewReader(text))
	first := true
	var out []any
	for n := 1; sc.Scan(); n++ {
		line := strings.TrimSpace(sc.Text())
		if first {
			first = false
			if !strings.HasPrefix(line, "GIMP Palette") {
				return nil, errors.New(`a .gpl palette starts with the line "GIMP Palette"`)
			}
			continue
		}
		if line == "" || line[0] == '#' || strings.HasPrefix(line, "Name:") || strings.HasPrefix(line, "Columns:") {
			continue
		}
		f := strings.Fields(line)
		if len(f) < 3 {
			return nil, fmt.Errorf(".gpl line %d: expected \"R G B [name]\", got %q", n, line)
		}
		var c [3]uint8
		for i := range c {
			v, err := strconv.Atoi(f[i])
			if err != nil || v < 0 || v > 255 {
				return nil, fmt.Errorf(".gpl line %d: %q is not a channel from 0 to 255", n, f[i])
			}
			c[i] = uint8(v)
		}
		e := jsonv.NewObject("color", spriteHex(c[0], c[1], c[2], 255))
		if name := strings.Join(f[3:], " "); name != "" && name != "Untitled" {
			e.Set("name", name)
		}
		out = append(out, e)
	}
	if len(out) == 0 {
		return nil, errors.New("the .gpl palette has no colors")
	}
	return out, nil
}

func paletteSource(v any) ([]any, error) {
	switch p := v.(type) {
	case []any:
		out := make([]any, 0, len(p))
		for _, e := range p {
			out = append(out, paletteEntry(e))
		}
		return out, nil
	case string:
		text := p
		if !strings.HasPrefix(strings.TrimSpace(p), "GIMP Palette") {
			data, _, err := readImageFile(p)
			if err != nil {
				return nil, fmt.Errorf("palette: %w", err)
			}
			text = string(data)
		}
		return parseGPL(text)
	}
	return nil, errors.New("palette is a list of colors, the text of a .gpl file or the path of one")
}

func buildTargetPalette(v any, match string) (*targetPalette, error) {
	entries, err := paletteSource(v)
	if err != nil {
		return nil, err
	}
	t := &targetPalette{nearest: match == "nearest"}
	for i, raw := range entries {
		e := raw.(*jsonv.Object)
		c, ok := core.ParseColor(e.Str("color"))
		if !ok {
			return nil, fmt.Errorf("palette[%d]: %q is not a color", i, e.Str("color"))
		}
		px := [4]uint8{spriteChannel(c.R), spriteChannel(c.G), spriteChannel(c.B), spriteChannel(c.A * 255)}
		if i == 0 && px[3] == 0 {
			px = [4]uint8{}
		} else if i == 0 {
			t.entries = append(t.entries, jsonv.NewObject("color", "#00000000", "name", "transparent"))
			t.rgba = append(t.rgba, [4]uint8{})
		}
		t.entries = append(t.entries, e)
		t.rgba = append(t.rgba, px)
	}
	if len(t.entries) > core.SpriteMaxPalette {
		return nil, fmt.Errorf("the palette has %d colors with the transparent entry at index 0; the cap is %d", len(t.entries), core.SpriteMaxPalette)
	}
	return t, nil
}

func spriteChannel(v float64) uint8 {
	return uint8(min(255, max(0, jsonv.Round(v))))
}

func (t *targetPalette) mapColors(colors [][4]uint8) (map[[4]uint8]int, []string, error) {
	out := make(map[[4]uint8]int, len(colors))
	var missing []string
	worst := 0.0
	for _, c := range colors {
		if i := t.exact(c); i > 0 {
			out[c] = i
			continue
		}
		missing = append(missing, spriteHex(c[0], c[1], c[2], c[3]))
		if t.nearest {
			i, d := t.closest(c)
			out[c] = i
			worst = max(worst, d)
		}
	}
	if len(missing) == 0 {
		return out, nil, nil
	}
	if !t.nearest {
		return nil, nil, fmt.Errorf("%s not in the palette: %s; add them to the palette or pass paletteMatch \"nearest\"", countWarning(len(missing), "image color"), listColors(missing))
	}
	return out, []string{fmt.Sprintf("%s not in the palette mapped to the nearest entry (largest difference ΔE %.1f): %s", countWarning(len(missing), "image color"), worst, listColors(missing))}, nil
}

func (t *targetPalette) exact(c [4]uint8) int {
	for i := 1; i < len(t.rgba); i++ {
		if t.rgba[i] == c {
			return i
		}
	}
	return 0
}

func (t *targetPalette) closest(c [4]uint8) (int, float64) {
	best, bestD := 0, -1.0
	for i := 1; i < len(t.rgba); i++ {
		p := t.rgba[i]
		if p[3] == 0 {
			continue
		}
		d := vision.DeltaE([3]uint8{c[0], c[1], c[2]}, [3]uint8{p[0], p[1], p[2]}) + absDiff(c[3], p[3])*100/255
		if bestD < 0 || d < bestD {
			best, bestD = i, d
		}
	}
	return best, bestD
}

func absDiff(a, b uint8) float64 {
	if a > b {
		return float64(a - b)
	}
	return float64(b - a)
}

func listColors(c []string) string {
	if len(c) > 8 {
		return strings.Join(c[:8], ", ") + fmt.Sprintf(" and %d more", len(c)-8)
	}
	return strings.Join(c, ", ")
}
