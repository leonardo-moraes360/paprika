package core

import (
	"testing"

	"github.com/paprikaoss/paprika/server/internal/jsonv"
)

func FuzzImportSVG(f *testing.F) {
	f.Add(`<svg viewBox="0 0 100 100"><rect x="0" y="0" width="50" height="50" fill="#ff0000"/></svg>`)
	f.Add(`<svg><defs><g id="a"><rect width="10" height="10"/></g></defs><use href="#a"/></svg>`)
	f.Add(`<svg><path d="M0 0 L10 10 Z"/><text>hello</text></svg>`)
	f.Add(`not svg at all`)
	f.Fuzz(func(t *testing.T, svg string) {
		if len(svg) > 64*1024 {
			return
		}
		_, _ = ImportSVG(svg, ImportOptions{})
	})
}

func FuzzImportHTML(f *testing.F) {
	f.Add(`<div style="display:flex;padding:12px;background:#fff"><h1>Title</h1><a href="https://example.com">Link</a></div>`)
	f.Add(`<style>.a{color:red}</style><div class="a"><script>alert(1)</script></div>`)
	f.Add(`<a href="\x01javascript:alert(1)">bad</a>`)
	f.Fuzz(func(t *testing.T, html string) {
		if len(html) > 64*1024 {
			return
		}
		_, _ = ImportHTML(html, ImportOptions{})
	})
}

func FuzzParseDocument(f *testing.F) {
	f.Add([]byte(`{"format":"paprika/1","id":"d1","name":"Test","tokens":{},"rootIds":["p1"],"nodes":{"p1":{"id":"p1","type":"page","name":"P1","visible":true,"children":[]}}}`))
	f.Add([]byte(`{"format":"paprika/1","id":"d1","name":"Test","tokens":{"c":"</style><script>alert(1)</script>"},"rootIds":[],"nodes":{}}`))
	f.Add([]byte(`{}`))
	f.Fuzz(func(t *testing.T, raw []byte) {
		if len(raw) > 64*1024 {
			return
		}
		v, err := jsonv.Parse(raw)
		if err != nil {
			return
		}
		_, _ = ParseDocument(v)
	})
}
