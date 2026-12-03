package server

import (
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const maxLinkNodes = 64

type NodeLink struct {
	WorkspaceID string
	Page        string
	Nodes       []string
}

func ParseNodeLink(s string) (NodeLink, bool) {
	s = strings.TrimSpace(s)
	if !strings.HasPrefix(s, "http://") && !strings.HasPrefix(s, "https://") {
		return NodeLink{}, false
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return NodeLink{}, false
	}
	parts := strings.FieldsFunc(u.EscapedPath(), func(r rune) bool { return r == '/' })
	if len(parts) != 2 || parts[0] != "w" {
		return NodeLink{}, false
	}
	ws, err := url.PathUnescape(parts[1])
	if err != nil || strings.TrimSpace(ws) == "" {
		return NodeLink{}, false
	}
	q := u.Query()
	link := NodeLink{WorkspaceID: ws, Page: strings.TrimSpace(q.Get("page"))}
	for part := range strings.SplitSeq(q.Get("node"), ",") {
		id := strings.TrimSpace(part)
		if id != "" && !slices.Contains(link.Nodes, id) {
			link.Nodes = append(link.Nodes, id)
		}
		if len(link.Nodes) == maxLinkNodes {
			break
		}
	}
	return link, true
}

func (l NodeLink) targets() []string {
	if len(l.Nodes) > 0 {
		return l.Nodes
	}
	if l.Page != "" {
		return []string{l.Page}
	}
	return nil
}

var linkPattern = regexp.MustCompile(`https?://\S+`)

func LinksInText(text string) []string {
	var out []string
	for _, m := range linkPattern.FindAllString(text, -1) {
		m = strings.TrimRight(m, ".,;:!?)]}'\"")
		if m != "" && !slices.Contains(out, m) {
			out = append(out, m)
		}
	}
	return out
}

var linkListArgs = []string{"ids", "rootIds"}

var linkOneArgs = []string{"rootId", "nodeId", "within", "pageId"}

func expandNodeLinks(args *jsonv.Object, valid []string) (*jsonv.Object, error) {
	var workspace string
	use := func(arg, raw string, l NodeLink) error {
		if workspace != "" && workspace != l.WorkspaceID {
			return fmt.Errorf("%s: links point to different workspaces (%s and %s); pass links from one workspace per call", arg, workspace, l.WorkspaceID)
		}
		workspace = l.WorkspaceID
		if len(l.targets()) == 0 {
			return fmt.Errorf("%s: link %s names no page or node; copy the link of an element or page", arg, raw)
		}
		return nil
	}
	var out *jsonv.Object
	set := func(k string, v any) {
		if out == nil {
			out = args.Spread()
		}
		out.Set(k, v)
	}
	for _, k := range linkListArgs {
		if !slices.Contains(valid, k) {
			continue
		}
		list := args.Arr(k)
		changed := false
		next := make([]any, 0, len(list))
		for _, v := range list {
			s, ok := v.(string)
			l, isLink := ParseNodeLink(s)
			if !ok || !isLink {
				next = append(next, v)
				continue
			}
			if err := use(k, s, l); err != nil {
				return nil, err
			}
			changed = true
			for _, id := range l.targets() {
				if !slices.Contains(next, any(id)) {
					next = append(next, id)
				}
			}
		}
		if changed {
			set(k, next)
		}
	}
	for _, k := range linkOneArgs {
		if !slices.Contains(valid, k) {
			continue
		}
		s := args.Str(k)
		l, ok := ParseNodeLink(s)
		if !ok {
			continue
		}
		if err := use(k, s, l); err != nil {
			return nil, err
		}
		if k == "pageId" {
			if l.Page == "" {
				return nil, fmt.Errorf("pageId: link %s has no page; copy the page's link", s)
			}
			set(k, l.Page)
			continue
		}
		ids := l.targets()
		if len(ids) > 1 {
			return nil, fmt.Errorf("%s: link names %d nodes; pass one node, or the link in ids", k, len(ids))
		}
		set(k, ids[0])
	}
	if workspace == "" {
		return args, nil
	}
	if slices.Contains(valid, "workspaceId") {
		switch have := args.Str("workspaceId"); {
		case have == "":
			set("workspaceId", workspace)
		case have != workspace:
			return nil, fmt.Errorf("the link points to workspace %s but workspaceId is %s; drop workspaceId or pass a link from that workspace", workspace, have)
		}
	}
	if out == nil {
		return args, nil
	}
	return out, nil
}

type pinLinkNode struct {
	ID   string `json:"id"`
	Type string `json:"type"`
	Name string `json:"name,omitempty"`
}

type PinLink struct {
	Href        string        `json:"href"`
	WorkspaceID string        `json:"workspaceId"`
	PageID      string        `json:"pageId,omitempty"`
	PageName    string        `json:"pageName,omitempty"`
	Nodes       []pinLinkNode `json:"nodes"`
	Missing     []string      `json:"missing,omitempty"`
	Error       string        `json:"error,omitempty"`
}

type linkDocs struct {
	store *Store
	docs  map[string]*core.Document
}

func (c *linkDocs) doc(id string) *core.Document {
	if d, ok := c.docs[id]; ok {
		return d
	}
	var d *core.Document
	if head, err := c.store.ReadWorkspace(id); err == nil && head.ID == id {
		d = head.Doc
	}
	c.docs[id] = d
	return d
}

func (c *linkDocs) resolve(text string) []PinLink {
	var out []PinLink
	for _, href := range LinksInText(text) {
		l, ok := ParseNodeLink(href)
		if !ok {
			continue
		}
		pl := PinLink{Href: href, WorkspaceID: l.WorkspaceID, Nodes: []pinLinkNode{}}
		d := c.doc(l.WorkspaceID)
		if d == nil {
			pl.Error = "workspace does not exist"
			out = append(out, pl)
			continue
		}
		if l.Page != "" {
			if p := core.GetNode(d, l.Page); p != nil && p.Str("type") == "page" {
				pl.PageID, pl.PageName = l.Page, p.Str("name")
			} else {
				pl.Missing = append(pl.Missing, l.Page)
			}
		}
		for _, id := range l.Nodes {
			n := core.GetNode(d, id)
			if n == nil {
				pl.Missing = append(pl.Missing, id)
				continue
			}
			pl.Nodes = append(pl.Nodes, pinLinkNode{ID: id, Type: n.Str("type"), Name: n.Str("name")})
			if pl.PageID == "" {
				if pid := core.PageOf(d, id); pid != "" && pid != id {
					if p := core.GetNode(d, pid); p != nil && p.Str("type") == "page" {
						pl.PageID, pl.PageName = pid, p.Str("name")
					}
				}
			}
		}
		out = append(out, pl)
	}
	return out
}

type pinWithLinks struct {
	Pin
	Links []PinLink `json:"links,omitempty"`
}

func (s *Store) pinsWithLinks(pins []Pin) []pinWithLinks {
	c := &linkDocs{store: s, docs: map[string]*core.Document{}}
	out := make([]pinWithLinks, len(pins))
	for i, p := range pins {
		out[i] = pinWithLinks{Pin: p, Links: c.resolve(p.Text)}
	}
	return out
}
