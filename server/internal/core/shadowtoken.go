package core

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

var (
	shadowRefRe     = regexp.MustCompile(`^\$[A-Za-z0-9_.-]+$`)
	shadowLengthRe  = regexp.MustCompile(`^(-?(?:\d+\.?\d*|\.\d+))(px)?$`)
	shadowColorFnRe = regexp.MustCompile(`(?i)^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(`)
	shadowHexRe     = regexp.MustCompile(`(?i)^#[0-9a-f]{3,8}$`)
	shadowNamedRe   = regexp.MustCompile(`(?i)^[a-z]+$`)
)

func splitShadowTop(s string, comma bool) []string {
	var out []string
	depth := 0
	var cur strings.Builder
	flush := func() {
		if t := strings.TrimSpace(cur.String()); t != "" {
			out = append(out, t)
		}
		cur.Reset()
	}
	for _, ch := range s {
		switch ch {
		case '(':
			depth++
		case ')':
			if depth > 0 {
				depth--
			}
		}
		hit := depth == 0 && ((comma && ch == ',') || (!comma && unicode.IsSpace(ch)))
		if hit {
			flush()
			continue
		}
		cur.WriteRune(ch)
	}
	flush()
	return out
}

func shadowRefKind(doc *Document, ref string) string {
	if doc == nil {
		return ""
	}
	name := ref[1:]
	if meta := TokenMeta(doc); meta != nil {
		if m := meta.Obj(name); m != nil {
			if t := m.Str("type"); t != "" {
				if t == "color" {
					return "color"
				}
				return "length"
			}
		}
	}
	v, ok := Tokens(doc).Get(name)
	if !ok {
		if modes := Modes(doc); modes != nil {
			for _, k := range modes.Keys() {
				if mv, has := modes.Obj(k).Get(name); has {
					v, ok = mv, true
					break
				}
			}
		}
	}
	if !ok {
		return ""
	}
	switch t := v.(type) {
	case float64:
		return "length"
	case string:
		if !strings.HasPrefix(t, "$") {
			return "color"
		}
	}
	return ""
}

func shadowLayer(doc *Document, text string) (*jsonv.Object, string) {
	inner := false
	color := ""
	hasColor := false
	var lengths []any
	lengthsDone := false
	lastUnknown := false
	for _, p := range splitShadowTop(text, false) {
		lastUnknown = false
		if strings.EqualFold(p, "inset") {
			if inner {
				return nil, fmt.Sprintf(`"inset" appears twice in "%s"`, text)
			}
			inner = true
			if len(lengths) > 0 {
				lengthsDone = true
			}
			continue
		}
		m := shadowLengthRe.FindStringSubmatch(p)
		isRef := shadowRefRe.MatchString(p)
		kind := ""
		if isRef {
			kind = shadowRefKind(doc, p)
		}
		if m != nil || (isRef && kind != "color" && !(kind == "" && lengthsDone && !hasColor)) {
			if lengthsDone {
				return nil, fmt.Sprintf(`lengths must be together in "%s"`, text)
			}
			if m != nil {
				n, _ := strconv.ParseFloat(m[1], 64)
				lengths = append(lengths, n)
			} else {
				lengths = append(lengths, p)
				lastUnknown = kind == ""
			}
			continue
		}
		if isRef || shadowHexRe.MatchString(p) || shadowColorFnRe.MatchString(p) || shadowNamedRe.MatchString(p) {
			if hasColor {
				return nil, fmt.Sprintf(`two colors in "%s"`, text)
			}
			if strings.ContainsAny(p, ";{}<>") {
				return nil, fmt.Sprintf(`bad color "%s"`, p)
			}
			color, hasColor = p, true
			if len(lengths) > 0 {
				lengthsDone = true
			}
			continue
		}
		return nil, fmt.Sprintf(`cannot read "%s" in "%s"`, p, text)
	}
	if !hasColor && lastUnknown {
		color, hasColor = lengths[len(lengths)-1].(string), true
		lengths = lengths[:len(lengths)-1]
	}
	if len(lengths) < 2 || len(lengths) > 4 {
		return nil, fmt.Sprintf(`a shadow needs 2 to 4 lengths (x y [blur [spread]]) in "%s"`, text)
	}
	if !hasColor {
		return nil, fmt.Sprintf(`a shadow needs a color in "%s"`, text)
	}
	blur, spread := any(0.0), any(0.0)
	if len(lengths) > 2 {
		blur = lengths[2]
	}
	if len(lengths) > 3 {
		spread = lengths[3]
	}
	if b, ok := blur.(float64); ok && b < 0 {
		return nil, fmt.Sprintf(`blur cannot be negative in "%s"`, text)
	}
	s := jsonv.NewObject("x", lengths[0], "y", lengths[1], "blur", blur, "spread", spread, "color", color)
	if inner {
		s.Set("inner", true)
	}
	return s, ""
}

func ParseShadowToken(text string, doc *Document) ([]*jsonv.Object, string) {
	layers := splitShadowTop(text, true)
	if len(layers) == 0 {
		return nil, "a shadow token cannot be empty"
	}
	if len(layers) > 8 {
		return nil, "a shadow token holds at most 8 shadows"
	}
	out := make([]*jsonv.Object, 0, len(layers))
	for _, l := range layers {
		s, err := shadowLayer(doc, l)
		if err != "" {
			return nil, err
		}
		out = append(out, s)
	}
	return out, ""
}

func shadowsOf(doc *Document, n *Node, mode string) []*jsonv.Object {
	if n == nil {
		return nil
	}
	ref, ok := n.Get("shadow")
	s, isStr := ref.(string)
	if !ok || !isStr {
		return shadowNodes(n)
	}
	r, isStr := ResolveValue(doc, s, mode).(string)
	if !isStr || strings.HasPrefix(r, "$") {
		return nil
	}
	list, err := ParseShadowToken(r, doc)
	if err != "" {
		return nil
	}
	return list
}

func nodeShadows(doc *Document, n *Node) []*jsonv.Object {
	return shadowsOf(doc, n, ModeOf(doc, n))
}

func shadowTokenRef(n *Node) (string, bool) {
	v, ok := n.Get("shadow")
	s, isStr := v.(string)
	return s, ok && isStr
}

func tokenMetaType(doc *Document, name string) string {
	if meta := TokenMeta(doc); meta != nil {
		if m := meta.Obj(name); m != nil {
			return m.Str("type")
		}
	}
	return ""
}

func shadowTokenCSS(doc *Document, text string) string {
	list, err := ParseShadowToken(text, doc)
	if err != "" || len(list) == 0 {
		return "none"
	}
	paint := func(v any) any { return paintValue(doc, v, "", true) }
	parts := make([]string, 0, len(list))
	for _, s := range list {
		parts = append(parts, shadowBoxCSS(doc, s, "", true, paint))
	}
	return strings.Join(parts, ", ")
}
