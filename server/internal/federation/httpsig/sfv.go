package httpsig

import (
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

type sfMember struct {
	name   string
	raw    string
	items  []string
	inner  bool
	bytes  []byte
	params map[string]string
}

type sfParser struct {
	s   string
	pos int
}

func parseDictionary(s string) ([]sfMember, error) {
	p := &sfParser{s: s}
	var out []sfMember
	p.skipSpace()
	for !p.done() {
		m, err := p.member()
		if err != nil {
			return nil, err
		}
		out = append(out, m)
		p.skipSpace()
		if p.done() {
			break
		}
		if p.s[p.pos] != ',' {
			return nil, fmt.Errorf("expected ',' at %d", p.pos)
		}
		p.pos++
		p.skipSpace()
		if p.done() {
			return nil, errors.New("trailing ','")
		}
	}
	return out, nil
}

func (p *sfParser) done() bool { return p.pos >= len(p.s) }

func (p *sfParser) skipSpace() {
	for !p.done() && (p.s[p.pos] == ' ' || p.s[p.pos] == '\t') {
		p.pos++
	}
}

func (p *sfParser) member() (sfMember, error) {
	name, err := p.key()
	if err != nil {
		return sfMember{}, err
	}
	m := sfMember{name: name}
	if p.done() || p.s[p.pos] != '=' {
		m.raw = "?1"
		m.params, err = p.params()
		return m, err
	}
	p.pos++
	start := p.pos
	switch {
	case p.done():
		return m, errors.New("missing value")
	case p.s[p.pos] == '(':
		m.inner = true
		m.items, err = p.innerList()
	case p.s[p.pos] == ':':
		m.bytes, err = p.byteSeq()
	default:
		_, err = p.bareItem()
	}
	if err != nil {
		return m, err
	}
	m.params, err = p.params()
	m.raw = p.s[start:p.pos]
	return m, err
}

func (p *sfParser) key() (string, error) {
	start := p.pos
	for !p.done() {
		c := p.s[p.pos]
		if (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == '*' {
			p.pos++
			continue
		}
		break
	}
	if p.pos == start {
		return "", fmt.Errorf("expected a key at %d", start)
	}
	return p.s[start:p.pos], nil
}

func (p *sfParser) innerList() ([]string, error) {
	p.pos++
	var items []string
	for {
		p.skipSpace()
		if p.done() {
			return nil, errors.New("unterminated inner list")
		}
		if p.s[p.pos] == ')' {
			p.pos++
			return items, nil
		}
		v, err := p.bareItem()
		if err != nil {
			return nil, err
		}
		if _, err := p.params(); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
}

func (p *sfParser) params() (map[string]string, error) {
	out := map[string]string{}
	for !p.done() && p.s[p.pos] == ';' {
		p.pos++
		p.skipSpace()
		k, err := p.key()
		if err != nil {
			return nil, err
		}
		v := "?1"
		if !p.done() && p.s[p.pos] == '=' {
			p.pos++
			if v, err = p.bareItem(); err != nil {
				return nil, err
			}
		}
		out[k] = v
	}
	return out, nil
}

func (p *sfParser) bareItem() (string, error) {
	if p.done() {
		return "", errors.New("missing item")
	}
	c := p.s[p.pos]
	switch {
	case c == '"':
		return p.str()
	case c == ':':
		b, err := p.byteSeq()
		return string(b), err
	case c == '-' || (c >= '0' && c <= '9'):
		start := p.pos
		p.pos++
		for !p.done() && ((p.s[p.pos] >= '0' && p.s[p.pos] <= '9') || p.s[p.pos] == '.') {
			p.pos++
		}
		return p.s[start:p.pos], nil
	case c == '?':
		if p.pos+1 >= len(p.s) {
			return "", errors.New("bad boolean")
		}
		p.pos += 2
		return p.s[p.pos-2 : p.pos], nil
	default:
		start := p.pos
		for !p.done() && !strings.ContainsRune(" \t,;()=\"", rune(p.s[p.pos])) {
			p.pos++
		}
		if p.pos == start {
			return "", fmt.Errorf("unexpected %q at %d", c, start)
		}
		return p.s[start:p.pos], nil
	}
}

func (p *sfParser) str() (string, error) {
	p.pos++
	var b strings.Builder
	for !p.done() {
		c := p.s[p.pos]
		p.pos++
		switch c {
		case '\\':
			if p.done() {
				return "", errors.New("bad escape")
			}
			b.WriteByte(p.s[p.pos])
			p.pos++
		case '"':
			return b.String(), nil
		default:
			b.WriteByte(c)
		}
	}
	return "", errors.New("unterminated string")
}

func (p *sfParser) byteSeq() ([]byte, error) {
	p.pos++
	end := strings.IndexByte(p.s[p.pos:], ':')
	if end < 0 {
		return nil, errors.New("unterminated byte sequence")
	}
	enc := p.s[p.pos : p.pos+end]
	p.pos += end + 1
	return base64.StdEncoding.DecodeString(enc)
}

func paramInt(params map[string]string, k string) (int64, bool) {
	v, ok := params[k]
	if !ok {
		return 0, false
	}
	n, err := strconv.ParseInt(v, 10, 64)
	return n, err == nil
}
