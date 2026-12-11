package core

import (
	"maps"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
)

const (
	cssMaxChars     = 512_000
	cssMaxRules     = 4_000
	cssMaxSelectors = 64
	cssMaxDecls     = 256
	cssMaxVarDepth  = 8
	cssMaxValLen    = 512
)

type cssDecl struct {
	name      string
	value     string
	important bool
}

type cssAttrMatch struct {
	name  string
	op    string
	value string
	ci    bool
}

type cssPseudo struct {
	kind string
	arg  *cssCompound
}

type cssCompound struct {
	tag     string
	id      string
	classes []string
	attrs   []cssAttrMatch
	pseudos []cssPseudo
	never   bool
}

type cssSelector struct {
	parts       []cssCompound
	combinators []byte
	a, b, c     int
}

type cssRule struct {
	selector cssSelector
	decls    []cssDecl
	order    int
}

type cssDomNode struct {
	el       *MarkupElement
	parent   *cssDomNode
	siblings []*cssDomNode
	index    int
	children []*cssDomNode
}

type cssWinner struct {
	value     string
	important bool
	inline    bool
	a, b, c   int
	order     int
}

var (
	cssNumRe    = regexp.MustCompile(`^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$`)
	cssLengthPr = map[string]bool{
		"font-size":      true,
		"width":          true,
		"height":         true,
		"min-width":      true,
		"max-width":      true,
		"min-height":     true,
		"max-height":     true,
		"gap":            true,
		"row-gap":        true,
		"column-gap":     true,
		"padding":        true,
		"padding-top":    true,
		"padding-right":  true,
		"padding-bottom": true,
		"padding-left":   true,
		"border-radius":  true,
		"border-width":   true,
		"letter-spacing": true,
		"line-height":    true,
		"left":           true,
		"top":            true,
		"outline-offset": true,
	}
)

func cssIsWS(c byte) bool {
	return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f'
}

func cssIsIdent(c byte) bool {
	return (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '-' || c == '_' || c >= 128
}

func cssTrim(s string) string {
	return strings.Trim(s, " \t\n\r\f")
}

func cssFields(s string) []string {
	var out []string
	i := 0
	for i < len(s) {
		for i < len(s) && cssIsWS(s[i]) {
			i++
		}
		if i >= len(s) {
			break
		}
		j := i
		for j < len(s) && !cssIsWS(s[j]) {
			j++
		}
		out = append(out, s[i:j])
		i = j
	}
	return out
}

func cssStripComments(src string) string {
	var b strings.Builder
	b.Grow(len(src))
	i := 0
	for i < len(src) {
		c := src[i]
		if c == '"' || c == '\'' {
			q := c
			b.WriteByte(c)
			i++
			for i < len(src) {
				ch := src[i]
				b.WriteByte(ch)
				i++
				if ch == '\\' && i < len(src) {
					b.WriteByte(src[i])
					i++
				} else if ch == q {
					break
				}
			}
			continue
		}
		if c == '/' && i+1 < len(src) && src[i+1] == '*' {
			end := indexFrom(src, "*/", i+2)
			if end < 0 {
				i = len(src)
			} else {
				i = end + 2
			}
			b.WriteByte(' ')
			continue
		}
		b.WriteByte(c)
		i++
	}
	return b.String()
}

func cssSkipString(s string, i int) int {
	q := s[i]
	i++
	for i < len(s) {
		if s[i] == '\\' && i+1 < len(s) {
			i += 2
			continue
		}
		if s[i] == q {
			return i + 1
		}
		i++
	}
	return i
}

func cssFindMatching(s string, start int, open, close byte) int {
	depth := 0
	i := start
	for i < len(s) {
		c := s[i]
		if c == '"' || c == '\'' {
			i = cssSkipString(s, i)
			continue
		}
		if c == open {
			depth++
		} else if c == close {
			depth--
			if depth == 0 {
				return i
			}
		}
		i++
	}
	return len(s)
}

func cssParseDeclarations(body string) []cssDecl {
	var out []cssDecl
	i, start, paren, bracket := 0, 0, 0, 0
	flush := func(end int) {
		if len(out) >= cssMaxDecls {
			return
		}
		raw := cssTrim(body[start:end])
		if raw == "" {
			return
		}
		colon := strings.IndexByte(raw, ':')
		if colon <= 0 {
			return
		}
		rawName := cssTrim(raw[:colon])
		if rawName == "" {
			return
		}
		name := rawName
		if !strings.HasPrefix(rawName, "--") {
			name = asciiLower(rawName)
		}
		val := cssTrim(raw[colon+1:])
		important := false
		if len(val) >= 10 {
			if bang := strings.LastIndexByte(val, '!'); bang >= 0 && asciiLower(cssTrim(val[bang+1:])) == "important" {
				important = true
				val = cssTrim(val[:bang])
			}
		}
		if val == "" || len(val) > cssMaxValLen {
			return
		}
		out = append(out, cssDecl{name: name, value: val, important: important})
	}
	for i < len(body) {
		c := body[i]
		if c == '"' || c == '\'' {
			i = cssSkipString(body, i)
			continue
		}
		switch c {
		case '(':
			paren++
		case ')':
			if paren > 0 {
				paren--
			}
		case '[':
			bracket++
		case ']':
			if bracket > 0 {
				bracket--
			}
		case ';':
			if paren == 0 && bracket == 0 {
				flush(i)
				start = i + 1
			}
		}
		i++
	}
	flush(len(body))
	return out
}

func cssSplitTopLevel(s string, sep byte) []string {
	var out []string
	i, start, paren, bracket := 0, 0, 0, 0
	for i < len(s) {
		c := s[i]
		if c == '"' || c == '\'' {
			i = cssSkipString(s, i)
			continue
		}
		switch c {
		case '(':
			paren++
		case ')':
			if paren > 0 {
				paren--
			}
		case '[':
			bracket++
		case ']':
			if bracket > 0 {
				bracket--
			}
		default:
			if c == sep && paren == 0 && bracket == 0 {
				out = append(out, s[start:i])
				start = i + 1
			}
		}
		i++
	}
	out = append(out, s[start:])
	return out
}

func cssParseAttrMatch(inner string) (cssAttrMatch, bool) {
	i := 0
	for i < len(inner) && cssIsWS(inner[i]) {
		i++
	}
	n0 := i
	for i < len(inner) && cssIsIdent(inner[i]) {
		i++
	}
	if i == n0 {
		return cssAttrMatch{}, false
	}
	name := asciiLower(inner[n0:i])
	for i < len(inner) && cssIsWS(inner[i]) {
		i++
	}
	if i >= len(inner) {
		return cssAttrMatch{name: name}, true
	}
	op := ""
	if inner[i] == '=' {
		op = "="
		i++
	} else if i+1 < len(inner) && inner[i+1] == '=' && (inner[i] == '~' || inner[i] == '|' || inner[i] == '^' || inner[i] == '$' || inner[i] == '*') {
		op = inner[i : i+2]
		i += 2
	} else {
		return cssAttrMatch{}, false
	}
	for i < len(inner) && cssIsWS(inner[i]) {
		i++
	}
	if i >= len(inner) {
		return cssAttrMatch{}, false
	}
	var val strings.Builder
	if inner[i] == '"' || inner[i] == '\'' {
		q := inner[i]
		i++
		for i < len(inner) && inner[i] != q {
			if inner[i] == '\\' && i+1 < len(inner) {
				i++
			}
			val.WriteByte(inner[i])
			i++
		}
		if i < len(inner) {
			i++
		}
	} else {
		v0 := i
		for i < len(inner) && !cssIsWS(inner[i]) {
			i++
		}
		val.WriteString(inner[v0:i])
	}
	for i < len(inner) && cssIsWS(inner[i]) {
		i++
	}
	ci := false
	if i < len(inner) && (inner[i] == 'i' || inner[i] == 'I') {
		ci = true
		i++
	}
	for i < len(inner) && cssIsWS(inner[i]) {
		i++
	}
	if i < len(inner) {
		return cssAttrMatch{}, false
	}
	return cssAttrMatch{name: name, op: op, value: val.String(), ci: ci}, true
}

func cssParseCompound(s string, i int, allowNot bool) (cssCompound, int, bool) {
	var comp cssCompound
	start := i
	if i < len(s) && s[i] == '*' {
		comp.tag = "*"
		i++
	} else if i < len(s) && cssIsIdent(s[i]) {
		t0 := i
		for i < len(s) && cssIsIdent(s[i]) {
			i++
		}
		comp.tag = asciiLower(s[t0:i])
	}
	for i < len(s) {
		c := s[i]
		if cssIsWS(c) || c == '>' || c == '+' || c == '~' {
			break
		}
		switch c {
		case '#':
			i++
			t0 := i
			for i < len(s) && cssIsIdent(s[i]) {
				i++
			}
			if i == t0 {
				return cssCompound{}, i, false
			}
			id := s[t0:i]
			if comp.id != "" && comp.id != id {
				comp.never = true
			}
			comp.id = id
		case '.':
			i++
			t0 := i
			for i < len(s) && cssIsIdent(s[i]) {
				i++
			}
			if i == t0 {
				return cssCompound{}, i, false
			}
			comp.classes = append(comp.classes, s[t0:i])
		case '[':
			cl := cssFindMatching(s, i, '[', ']')
			if cl >= len(s) {
				return cssCompound{}, i, false
			}
			m, ok := cssParseAttrMatch(cssTrim(s[i+1 : cl]))
			if !ok {
				return cssCompound{}, i, false
			}
			comp.attrs = append(comp.attrs, m)
			i = cl + 1
		case ':':
			if i+1 < len(s) && s[i+1] == ':' {
				i += 2
				for i < len(s) && cssIsIdent(s[i]) {
					i++
				}
				if i < len(s) && s[i] == '(' {
					cl := cssFindMatching(s, i, '(', ')')
					if cl < len(s) {
						i = cl + 1
					} else {
						i = len(s)
					}
				}
				comp.never = true
				continue
			}
			i++
			t0 := i
			for i < len(s) && cssIsIdent(s[i]) {
				i++
			}
			if i == t0 {
				return cssCompound{}, i, false
			}
			pname := asciiLower(s[t0:i])
			if i < len(s) && s[i] == '(' {
				cl := cssFindMatching(s, i, '(', ')')
				if cl >= len(s) {
					return cssCompound{}, i, false
				}
				argRaw := cssTrim(s[i+1 : cl])
				i = cl + 1
				if pname == "not" && allowNot {
					sub, next, ok := cssParseCompound(argRaw, 0, false)
					if !ok || next != len(argRaw) {
						comp.never = true
					} else {
						cp := sub
						comp.pseudos = append(comp.pseudos, cssPseudo{kind: "not", arg: &cp})
					}
				} else {
					comp.never = true
				}
			} else if pname == "root" || pname == "first-child" || pname == "last-child" || pname == "only-child" || pname == "empty" {
				comp.pseudos = append(comp.pseudos, cssPseudo{kind: pname})
			} else {
				comp.never = true
			}
		default:
			return cssCompound{}, i, false
		}
	}
	if i == start {
		return cssCompound{}, i, false
	}
	return comp, i, true
}

func cssCompoundSpecificity(c cssCompound) (int, int, int) {
	a, b, t := 0, len(c.classes)+len(c.attrs), 0
	if c.id != "" {
		a = 1
	}
	if c.tag != "" && c.tag != "*" {
		t = 1
	}
	for _, p := range c.pseudos {
		if p.kind == "not" && p.arg != nil {
			na, nb, nt := cssCompoundSpecificity(*p.arg)
			a += na
			b += nb
			t += nt
		} else {
			b++
		}
	}
	return a, b, t
}

func cssParseSelector(raw string) (cssSelector, bool) {
	s := cssTrim(raw)
	if s == "" {
		return cssSelector{}, false
	}
	var parts []cssCompound
	var combs []byte
	i := 0
	for i < len(s) {
		comp, next, ok := cssParseCompound(s, i, true)
		if !ok || comp.never {
			return cssSelector{}, false
		}
		parts = append(parts, comp)
		i = next
		sawSpace := false
		for i < len(s) && cssIsWS(s[i]) {
			sawSpace = true
			i++
		}
		if i >= len(s) {
			break
		}
		var comb byte
		if s[i] == '>' || s[i] == '+' || s[i] == '~' {
			comb = s[i]
			i++
			for i < len(s) && cssIsWS(s[i]) {
				i++
			}
		} else if sawSpace {
			comb = ' '
		} else {
			return cssSelector{}, false
		}
		if i >= len(s) {
			return cssSelector{}, false
		}
		combs = append(combs, comb)
	}
	if len(parts) == 0 {
		return cssSelector{}, false
	}
	a, b, c := 0, 0, 0
	for _, p := range parts {
		pa, pb, pc := cssCompoundSpecificity(p)
		a += pa
		b += pb
		c += pc
	}
	return cssSelector{parts: parts, combinators: combs, a: a, b: b, c: c}, true
}

func cssFindPreludeEnd(src string, i int) int {
	for i < len(src) {
		c := src[i]
		if c == '"' || c == '\'' {
			i = cssSkipString(src, i)
			continue
		}
		if c == '{' || c == ';' {
			return i
		}
		i++
	}
	return len(src)
}

func cssParseBlock(src string, rules *[]cssRule, warn func(string)) {
	i := 0
	for i < len(src) && len(*rules) < cssMaxRules {
		for i < len(src) && (cssIsWS(src[i]) || src[i] == ';') {
			i++
		}
		if i >= len(src) {
			break
		}
		if src[i] == '@' {
			i++
			n0 := i
			for i < len(src) && cssIsIdent(src[i]) {
				i++
			}
			atName := asciiLower(src[n0:i])
			j := i
			for j < len(src) && src[j] != '{' && src[j] != ';' {
				if src[j] == '"' || src[j] == '\'' {
					j = cssSkipString(src, j)
				} else {
					j++
				}
			}
			if j >= len(src) {
				break
			}
			prelude := cssTrim(src[i:j])
			if src[j] == ';' {
				if atName == "import" {
					warn("@import rules are not fetched")
				}
				i = j + 1
				continue
			}
			cl := cssFindMatching(src, j, '{', '}')
			inner := src[j+1 : cl]
			if cl < len(src) {
				i = cl + 1
			} else {
				i = len(src)
			}
			switch atName {
			case "media":
				cond := strings.Join(cssFields(asciiLower(prelude)), " ")
				if cond == "" || cond == "all" || cond == "screen" {
					cssParseBlock(inner, rules, warn)
				} else {
					warn("@media queries are not evaluated")
				}
			case "layer":
				cssParseBlock(inner, rules, warn)
			case "import":
				warn("@import rules are not fetched")
			}
			continue
		}
		open := cssFindPreludeEnd(src, i)
		if open >= len(src) {
			break
		}
		if src[open] == ';' {
			i = open + 1
			continue
		}
		prelude := cssTrim(src[i:open])
		cl := cssFindMatching(src, open, '{', '}')
		body := src[open+1 : cl]
		if cl < len(src) {
			i = cl + 1
		} else {
			i = len(src)
		}
		if prelude == "" {
			continue
		}
		decls := cssParseDeclarations(body)
		if len(decls) == 0 {
			continue
		}
		sels := cssSplitTopLevel(prelude, ',')
		limit := min(len(sels), cssMaxSelectors)
		for s := 0; s < limit && len(*rules) < cssMaxRules; s++ {
			if sel, ok := cssParseSelector(sels[s]); ok {
				*rules = append(*rules, cssRule{selector: sel, decls: decls, order: len(*rules)})
			}
		}
	}
}

func cssMatchesAttr(el *MarkupElement, m cssAttrMatch) bool {
	raw, ok := el.Attrs[m.name]
	if !ok {
		return false
	}
	if m.op == "" {
		return true
	}
	hay, needle := raw, m.value
	if m.ci {
		hay = asciiLower(hay)
		needle = asciiLower(needle)
	}
	switch m.op {
	case "=":
		return hay == needle
	case "~=":
		return needle != "" && slices.Contains(cssFields(hay), needle)
	case "|=":
		return hay == needle || strings.HasPrefix(hay, needle+"-")
	case "^=":
		return needle != "" && strings.HasPrefix(hay, needle)
	case "$=":
		return needle != "" && strings.HasSuffix(hay, needle)
	case "*=":
		return needle != "" && strings.Contains(hay, needle)
	}
	return false
}

func cssMatchesCompound(node *cssDomNode, c cssCompound) bool {
	if c.never {
		return false
	}
	el := node.el
	if c.tag != "" && c.tag != "*" && el.Tag != c.tag {
		return false
	}
	if c.id != "" && el.Attrs["id"] != c.id {
		return false
	}
	if len(c.classes) > 0 {
		cls := cssTrim(el.Attrs["class"])
		if cls == "" {
			return false
		}
		parts := cssFields(cls)
		for _, want := range c.classes {
			if !slices.Contains(parts, want) {
				return false
			}
		}
	}
	for _, a := range c.attrs {
		if !cssMatchesAttr(el, a) {
			return false
		}
	}
	for _, p := range c.pseudos {
		switch p.kind {
		case "root":
			if node.parent != nil {
				return false
			}
		case "first-child":
			if node.index != 0 {
				return false
			}
		case "last-child":
			if node.index != len(node.siblings)-1 {
				return false
			}
		case "only-child":
			if len(node.siblings) != 1 {
				return false
			}
		case "empty":
			for _, ch := range el.Children {
				if s, ok := ch.(string); !ok || s != "" {
					return false
				}
			}
		case "not":
			if p.arg != nil && cssMatchesCompound(node, *p.arg) {
				return false
			}
		}
	}
	return true
}

func cssMatchesAt(node *cssDomNode, sel cssSelector, idx int) bool {
	if !cssMatchesCompound(node, sel.parts[idx]) {
		return false
	}
	if idx == 0 {
		return true
	}
	switch sel.combinators[idx-1] {
	case '>':
		return node.parent != nil && cssMatchesAt(node.parent, sel, idx-1)
	case ' ':
		for cur := node.parent; cur != nil; cur = cur.parent {
			if cssMatchesAt(cur, sel, idx-1) {
				return true
			}
		}
		return false
	case '+':
		return node.index > 0 && cssMatchesAt(node.siblings[node.index-1], sel, idx-1)
	case '~':
		for j := node.index - 1; j >= 0; j-- {
			if cssMatchesAt(node.siblings[j], sel, idx-1) {
				return true
			}
		}
		return false
	}
	return false
}

func cssWinsOver(cand cssWinner, cur cssWinner, hasCur bool) bool {
	if !hasCur {
		return true
	}
	if cand.important != cur.important {
		return cand.important
	}
	if cand.inline != cur.inline {
		return cand.inline
	}
	if cand.a != cur.a {
		return cand.a > cur.a
	}
	if cand.b != cur.b {
		return cand.b > cur.b
	}
	if cand.c != cur.c {
		return cand.c > cur.c
	}
	return cand.order >= cur.order
}

func cssResolveVars(val string, vars map[string]string, depth int) string {
	if depth >= cssMaxVarDepth || !strings.Contains(val, "var(") {
		return val
	}
	var out strings.Builder
	i := 0
	for i < len(val) {
		idx := indexFrom(val, "var(", i)
		if idx < 0 {
			out.WriteString(val[i:])
			break
		}
		out.WriteString(val[i:idx])
		cl := cssFindMatching(val, idx+3, '(', ')')
		if cl >= len(val) {
			out.WriteString(val[idx:])
			break
		}
		inner := val[idx+4 : cl]
		comma, paren := -1, 0
		for k := 0; k < len(inner); k++ {
			ch := inner[k]
			if ch == '"' || ch == '\'' {
				k = cssSkipString(inner, k) - 1
				continue
			}
			if ch == '(' {
				paren++
			} else if ch == ')' && paren > 0 {
				paren--
			} else if ch == ',' && paren == 0 {
				comma = k
				break
			}
		}
		name := cssTrim(inner)
		fallback := ""
		if comma >= 0 {
			name = cssTrim(inner[:comma])
			fallback = cssTrim(inner[comma+1:])
		}
		rep := ""
		if strings.HasPrefix(name, "--") {
			if raw, ok := vars[name]; ok {
				rep = cssResolveVars(raw, vars, depth+1)
			} else if fallback != "" {
				rep = cssResolveVars(fallback, vars, depth+1)
			}
		} else if fallback != "" {
			rep = cssResolveVars(fallback, vars, depth+1)
		}
		if out.Len()+len(rep) > cssMaxValLen {
			if len(val) > cssMaxValLen {
				return val[:cssMaxValLen]
			}
			return val
		}
		out.WriteString(rep)
		i = cl + 1
	}
	return cssTrim(out.String())
}

func cssFmtPx(n float64) string {
	r := Round4(n)
	if r == 0 {
		r = 0
	}
	return strconv.FormatFloat(r, 'f', -1, 64) + "px"
}

func cssResolveUnitToken(tok string, emBase, remBase float64) string {
	lower := asciiLower(tok)
	if strings.HasSuffix(lower, "rem") {
		raw := lower[:len(lower)-3]
		if cssNumRe.MatchString(raw) {
			if num, err := strconv.ParseFloat(raw, 64); err == nil && !math.IsNaN(num) && !math.IsInf(num, 0) {
				return cssFmtPx(num * remBase)
			}
		}
	} else if strings.HasSuffix(lower, "em") {
		raw := lower[:len(lower)-2]
		if cssNumRe.MatchString(raw) {
			if num, err := strconv.ParseFloat(raw, 64); err == nil && !math.IsNaN(num) && !math.IsInf(num, 0) {
				return cssFmtPx(num * emBase)
			}
		}
	}
	return tok
}

func cssNormalizeLengths(prop, val string, emBase, remBase float64) string {
	if !cssLengthPr[prop] {
		return val
	}
	parts := cssFields(val)
	changed := false
	for i, p := range parts {
		next := cssResolveUnitToken(p, emBase, remBase)
		if next != p {
			parts[i] = next
			changed = true
		}
	}
	if !changed {
		return val
	}
	return strings.Join(parts, " ")
}

func cssParsePxNum(val string) (float64, bool) {
	s := asciiLower(cssTrim(val))
	if !strings.HasSuffix(s, "px") {
		return 0, false
	}
	raw := s[:len(s)-2]
	if !cssNumRe.MatchString(raw) {
		return 0, false
	}
	n, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
		return 0, false
	}
	return n, true
}

func cssParseBox4(val string) ([4]string, bool) {
	p := cssFields(val)
	switch len(p) {
	case 1:
		return [4]string{p[0], p[0], p[0], p[0]}, true
	case 2:
		return [4]string{p[0], p[1], p[0], p[1]}, true
	case 3:
		return [4]string{p[0], p[1], p[2], p[1]}, true
	case 4:
		return [4]string{p[0], p[1], p[2], p[3]}, true
	}
	return [4]string{}, false
}

func cssSynthesizeShorthands(props map[string]string) {
	pt, hasT := props["padding-top"]
	pr, hasR := props["padding-right"]
	pb, hasB := props["padding-bottom"]
	pl, hasL := props["padding-left"]
	if hasT || hasR || hasB || hasL {
		base, ok := cssParseBox4(props["padding"])
		if !ok {
			base = [4]string{"0px", "0px", "0px", "0px"}
		}
		if hasT {
			base[0] = pt
		}
		if hasR {
			base[1] = pr
		}
		if hasB {
			base[2] = pb
		}
		if hasL {
			base[3] = pl
		}
		props["padding"] = base[0] + " " + base[1] + " " + base[2] + " " + base[3]
	}
	if _, hasBorder := props["border"]; !hasBorder {
		bw, bs, bc := props["border-width"], props["border-style"], props["border-color"]
		if bw != "" && bs != "" && bs != "none" && bc != "" {
			props["border"] = bw + " " + bs + " " + bc
		}
	}
	if _, hasGap := props["gap"]; !hasGap {
		dir := props["flex-direction"]
		isCol := strings.HasPrefix(dir, "column")
		primary, fallback := props["column-gap"], props["row-gap"]
		if isCol {
			primary, fallback = props["row-gap"], props["column-gap"]
		}
		if primary != "" {
			props["gap"] = primary
		} else if fallback != "" {
			props["gap"] = fallback
		}
	}
}

func cssBuildDom(el *MarkupElement, parent *cssDomNode) []*cssDomNode {
	kids := el.Elements()
	out := make([]*cssDomNode, len(kids))
	for i, k := range kids {
		out[i] = &cssDomNode{el: k, parent: parent, siblings: out, index: i}
	}
	for _, node := range out {
		node.children = cssBuildDom(node.el, node)
	}
	return out
}

func inlineStyles(root *MarkupElement, warn func(string)) {
	cssTotal := 0
	var sheets []string
	var collect func(*MarkupElement)
	collect = func(el *MarkupElement) {
		for _, c := range el.Elements() {
			if c.Tag == "style" {
				for _, ch := range c.Children {
					s, ok := ch.(string)
					if !ok || s == "" {
						continue
					}
					room := cssMaxChars - cssTotal
					if room <= 0 {
						warn("stylesheets exceeded size limit and were truncated")
						break
					}
					if len(s) > room {
						sheets = append(sheets, s[:room])
						cssTotal += room
					} else {
						sheets = append(sheets, s)
						cssTotal += len(s)
					}
				}
				continue
			}
			if c.Tag == "link" && asciiLower(c.Attrs["rel"]) == "stylesheet" {
				warn("external stylesheets (<link>) are not fetched")
				continue
			}
			collect(c)
		}
	}
	collect(root)

	var rules []cssRule
	for _, s := range sheets {
		cssParseBlock(cssStripComments(s), &rules, warn)
	}

	tops := cssBuildDom(root, nil)
	var walk func(node *cssDomNode, parentVars map[string]string, parentFont, rootFont float64)
	walk = func(node *cssDomNode, parentVars map[string]string, parentFont, rootFont float64) {
		winners := map[string]cssWinner{}
		for _, r := range rules {
			if !cssMatchesAt(node, r.selector, len(r.selector.parts)-1) {
				continue
			}
			for _, d := range r.decls {
				cand := cssWinner{
					value:     d.value,
					important: d.important,
					inline:    false,
					a:         r.selector.a,
					b:         r.selector.b,
					c:         r.selector.c,
					order:     r.order,
				}
				cur, has := winners[d.name]
				if cssWinsOver(cand, cur, has) {
					winners[d.name] = cand
				}
			}
		}
		if inlineRaw := node.el.Attrs["style"]; inlineRaw != "" {
			for idx, d := range cssParseDeclarations(inlineRaw) {
				cand := cssWinner{
					value:     d.value,
					important: d.important,
					inline:    true,
					order:     len(rules) + idx,
				}
				cur, has := winners[d.name]
				if cssWinsOver(cand, cur, has) {
					winners[d.name] = cand
				}
			}
		}

		vars := make(map[string]string, len(parentVars))
		maps.Copy(vars, parentVars)
		for k, w := range winners {
			if strings.HasPrefix(k, "--") {
				vars[k] = w.value
			}
		}
		for k, w := range winners {
			if strings.HasPrefix(k, "--") && strings.Contains(w.value, "var(") {
				if res := cssResolveVars(w.value, vars, 0); res != "" {
					vars[k] = res
				}
			}
		}

		resolved := make(map[string]string, len(winners))
		for k, w := range winners {
			if strings.HasPrefix(k, "--") {
				continue
			}
			if v := cssResolveVars(w.value, vars, 0); v != "" {
				resolved[k] = v
			}
		}

		myFont := parentFont
		nextRootFont := rootFont
		if rawFS, ok := resolved["font-size"]; ok {
			normFS := cssNormalizeLengths("font-size", rawFS, parentFont, rootFont)
			resolved["font-size"] = normFS
			if pxFS, ok := cssParsePxNum(normFS); ok && pxFS >= 1 {
				myFont = math.Min(1000, pxFS)
				if node.parent == nil {
					nextRootFont = myFont
				}
			}
		}
		for k, v := range resolved {
			if k == "font-size" {
				continue
			}
			if norm := cssNormalizeLengths(k, v, myFont, nextRootFont); norm != v {
				resolved[k] = norm
			}
		}
		cssSynthesizeShorthands(resolved)

		if len(resolved) > 0 {
			keys := make([]string, 0, len(resolved))
			for k := range resolved {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			parts := make([]string, 0, len(keys))
			for _, k := range keys {
				v := resolved[k]
				if v == "" || strings.ContainsRune(v, ';') {
					continue
				}
				parts = append(parts, k+":"+v)
			}
			if len(parts) > 0 {
				node.el.Attrs["style"] = strings.Join(parts, ";")
			}
		}

		for _, child := range node.children {
			walk(child, vars, myFont, nextRootFont)
		}
	}

	for _, top := range tops {
		walk(top, map[string]string{}, 16, 16)
	}
}
