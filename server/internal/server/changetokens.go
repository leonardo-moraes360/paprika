package server

import (
	"hash/fnv"
	"strconv"
	"sync"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type changeTokens struct {
	Tokens, Nodes, Pages, Assets string
}

func (c changeTokens) object() *jsonv.Object {
	return jsonv.NewObject("tokens", c.Tokens, "nodes", c.Nodes, "pages", c.Pages, "assets", c.Assets)
}

type wsChangeCache struct {
	doc    *core.Document
	parts  [5]*jsonv.Object
	partH  [5]uint64
	nodes  map[*jsonv.Object]uint64
	result changeTokens
}

type changeCache struct {
	mu   sync.Mutex
	byWS map[string]*wsChangeCache
}

var docChanges = &changeCache{byWS: map[string]*wsChangeCache{}}

func hashString(parts ...string) uint64 {
	h := fnv.New64a()
	for _, p := range parts {
		_, _ = h.Write([]byte(p))
		_, _ = h.Write([]byte{0})
	}
	return h.Sum64()
}

func tokenHex(h uint64) string {
	s := strconv.FormatUint(h, 16)
	for len(s) < 16 {
		s = "0" + s
	}
	return s
}

func objectHash(o *jsonv.Object) uint64 {
	if o == nil {
		return hashString("null")
	}
	return hashString(jsonv.Stringify(o, ""))
}

func (c *changeCache) of(wsID string, doc *core.Document) changeTokens {
	c.mu.Lock()
	defer c.mu.Unlock()
	prev := c.byWS[wsID]
	if prev != nil && prev.doc == doc && doc.Frozen() {
		return prev.result
	}
	next := &wsChangeCache{doc: doc, nodes: map[*jsonv.Object]uint64{}}
	parts := [5]*jsonv.Object{core.Tokens(doc), core.Modes(doc), core.TokenMeta(doc), core.Assets(doc), core.DesignSystemOf(doc)}
	for i, p := range parts {
		next.parts[i] = p
		if prev != nil && p != nil && prev.parts[i] == p && p.Frozen() {
			next.partH[i] = prev.partH[i]
		} else {
			next.partH[i] = objectHash(p)
		}
	}
	tokenParts := []string{tokenHex(next.partH[0]), tokenHex(next.partH[1]), tokenHex(next.partH[2])}
	if next.parts[4] != nil {
		tokenParts = append(tokenParts, tokenHex(next.partH[4]))
	}
	next.result.Tokens = tokenHex(hashString(tokenParts...))
	next.result.Assets = tokenHex(next.partH[3])

	nodes := core.Nodes(doc)
	var sum uint64
	if nodes != nil {
		for _, id := range nodes.Keys() {
			n := nodes.Obj(id)
			var h uint64
			if old, ok := prev.cached(n); ok {
				h = old
			} else {
				h = hashString(id, jsonv.Stringify(n, ""))
			}
			if n != nil && n.Frozen() {
				next.nodes[n] = h
			}
			sum += h
		}
	}
	next.result.Nodes = tokenHex(sum ^ hashString("nodes", strconv.Itoa(nodes.Len())))

	pages := fnv.New64a()
	for _, id := range doc.Strings("rootIds") {
		_, _ = pages.Write([]byte(id))
		_, _ = pages.Write([]byte{0})
		n := core.GetNode(doc, id)
		if n == nil || n.Str("type") != "page" {
			continue
		}
		for _, k := range n.Keys() {
			if k == "children" {
				continue
			}
			v, _ := n.Get(k)
			_, _ = pages.Write([]byte(k + "=" + jsonv.Stringify(v, "") + "\x00"))
		}
	}
	next.result.Pages = tokenHex(pages.Sum64())
	c.byWS[wsID] = next
	return next.result
}

func (w *wsChangeCache) cached(n *jsonv.Object) (uint64, bool) {
	if w == nil || n == nil || !n.Frozen() {
		return 0, false
	}
	h, ok := w.nodes[n]
	return h, ok
}
