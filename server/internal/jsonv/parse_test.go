package jsonv

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"strconv"
	"strings"
	"testing"
)

func stdParse(data []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	v, err := stdValue(dec)
	if err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, fmt.Errorf("%w: conteúdo após o valor", ErrSyntax)
	}
	return v, nil
}

func stdValue(dec *json.Decoder) (any, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrSyntax, err)
	}
	return stdFromToken(dec, tok)
}

func stdFromToken(dec *json.Decoder, tok json.Token) (any, error) {
	switch t := tok.(type) {
	case json.Delim:
		switch t {
		case '{':
			o := NewObject()
			for dec.More() {
				kt, err := dec.Token()
				if err != nil {
					return nil, fmt.Errorf("%w: %v", ErrSyntax, err)
				}
				k, ok := kt.(string)
				if !ok {
					return nil, ErrSyntax
				}
				v, err := stdValue(dec)
				if err != nil {
					return nil, err
				}
				o.Set(k, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, fmt.Errorf("%w: %v", ErrSyntax, err)
			}
			return o, nil
		case '[':
			arr := []any{}
			for dec.More() {
				v, err := stdValue(dec)
				if err != nil {
					return nil, err
				}
				arr = append(arr, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, fmt.Errorf("%w: %v", ErrSyntax, err)
			}
			return arr, nil
		}
		return nil, ErrSyntax
	case json.Number:
		f, err := strconv.ParseFloat(string(t), 64)
		if err != nil && !errors.Is(err, strconv.ErrRange) {
			return nil, fmt.Errorf("%w: número %q", ErrSyntax, string(t))
		}
		return f, nil
	case string, bool, nil:
		return t, nil
	}
	return nil, ErrSyntax
}

func sameParse(t *testing.T, in string) {
	t.Helper()
	got, gerr := Parse([]byte(in))
	want, werr := stdParse([]byte(in))
	if (gerr == nil) != (werr == nil) {
		t.Fatalf("%q: error %v, reference %v", in, gerr, werr)
	}
	if gerr != nil {
		if !errors.Is(gerr, ErrSyntax) {
			t.Fatalf("%q: error %v does not wrap ErrSyntax", in, gerr)
		}
		return
	}
	if g, w := Stringify(got, ""), Stringify(want, ""); g != w {
		t.Fatalf("%q: got %s, reference %s", in, g, w)
	}
}

func TestParseMatchesEncodingJSON(t *testing.T) {
	for _, in := range []string{
		`{}`, `[]`, ` {"a" : [1, -2.5e3, 0, 1E+2, true, false, null, "x"]} `, `"\u00e9\u4e2d\ud83d\ude00"`,
		`"\ud83d"`, `"\ude00x"`, `"\ud83d\u0041"`, `"a\"b\\c\/d\b\f\n\r\t"`, "\"caf\xc3\xa9\"", "\"bad \xff utf8\"",
		`{"2":1,"b":2,"1":3,"a":4}`, `{"a":1,"a":2}`, `1e999`, `-0`, `0.5`,
		``, ` `, `{`, `[1,]`, `{"a":1,}`, `{"a" 1}`, `01`, `1.`, `.5`, `-`, `1e`, `+1`, `tru`, `nul`, `"abc`, "\"a\x01\"", `"\x"`, `"\u12"`,
		`[1] 2`, `{"a":1}}`, `{1:2}`, `NaN`, `[` + strings.Repeat("[", 20) + strings.Repeat("]", 21),
	} {
		sameParse(t, in)
	}
}

func TestParseMatchesEncodingJSONOnRandomInput(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	alphabet := []string{"{", "}", "[", "]", ",", ":", " ", `"a"`, `"\\u00e9"`, `"\\n"`, "1", "-", "0", ".", "e", "2", "true", "null", `"`, "\\", "\xc3\xa9"}
	var gen func(d int) string
	gen = func(d int) string {
		switch r := rng.Intn(8); {
		case d > 4 || r < 3:
			return []string{`1`, `-0.25`, `"s\u00e9"`, `true`, `null`, `"\\t"`, `3e-2`}[rng.Intn(7)]
		case r < 5:
			n := rng.Intn(4)
			parts := make([]string, n)
			for i := range parts {
				parts[i] = gen(d + 1)
			}
			return "[" + strings.Join(parts, ",") + "]"
		default:
			n := rng.Intn(4)
			parts := make([]string, n)
			for i := range parts {
				parts[i] = strconv.Quote(fmt.Sprint(rng.Intn(5))) + ":" + gen(d+1)
			}
			return "{" + strings.Join(parts, ",") + "}"
		}
	}
	for range 3000 {
		sameParse(t, gen(0))
	}
	for range 3000 {
		var b strings.Builder
		for range rng.Intn(12) {
			b.WriteString(alphabet[rng.Intn(len(alphabet))])
		}
		sameParse(t, b.String())
	}
}

func FuzzParseMatchesEncodingJSON(f *testing.F) {
	f.Add(`{"a":[1,"\u00e9",null]}`)
	f.Fuzz(func(t *testing.T, in string) { sameParse(t, in) })
}
