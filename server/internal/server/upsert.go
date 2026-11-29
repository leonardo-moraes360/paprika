package server

import (
	"fmt"
	"slices"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type upsertPlan struct {
	doc     *core.Document
	prune   bool
	listed  map[string]bool
	ops     []any
	updated []string
	pruned  []string
}

func listedIDs(nodes []any, out map[string]bool) {
	for _, n := range nodes {
		o, ok := n.(*jsonv.Object)
		if !ok {
			continue
		}
		if id := o.Str("id"); id != "" {
			out[id] = true
		}
		listedIDs(o.Arr("children"), out)
	}
}

func anyExisting(doc *core.Document, nodes []any) bool {
	for _, n := range nodes {
		o, ok := n.(*jsonv.Object)
		if !ok {
			continue
		}
		if id := o.Str("id"); id != "" && core.GetNode(doc, id) != nil {
			return true
		}
		if anyExisting(doc, o.Arr("children")) {
			return true
		}
	}
	return false
}

func sameParent(a, b any) bool {
	as, _ := a.(string)
	bs, _ := b.(string)
	return as == bs
}

func (p *upsertPlan) node(n *jsonv.Object, parentID any, index any) error {
	id := n.Str("id")
	existing := core.GetNode(p.doc, id)
	if id == "" || existing == nil {
		return p.create(n, parentID, index)
	}
	if t := n.Str("type"); t != existing.Str("type") {
		return fmt.Errorf(`upsert: "%s" is a %s and the call gives it type %s; use another id or delete it first`, id, existing.Str("type"), t)
	}
	props := jsonv.NewObject()
	for _, k := range n.Keys() {
		if k == "id" || k == "type" || k == "children" {
			continue
		}
		v, _ := n.Get(k)
		props.Set(k, v)
	}
	if props.Len() > 0 {
		p.ops = append(p.ops, jsonv.NewObject("op", "update", "id", id, "props", props))
	}
	cur, _ := existing.Get("parentId")
	if !sameParent(cur, parentID) {
		mv := jsonv.NewObject("op", "move", "id", id, "parentId", parentID)
		if index != nil {
			mv.Set("index", index)
		}
		p.ops = append(p.ops, mv)
	}
	p.updated = append(p.updated, id)
	if !n.Has("children") {
		return nil
	}
	kids := n.Arr("children")
	for _, k := range kids {
		ko, ok := k.(*jsonv.Object)
		if !ok {
			continue
		}
		if err := p.node(ko, id, nil); err != nil {
			return err
		}
	}
	if p.prune {
		for _, cid := range existing.Strings("children") {
			if !p.listed[cid] && !slices.Contains(p.pruned, cid) {
				p.ops = append(p.ops, jsonv.NewObject("op", "delete", "id", cid))
				p.pruned = append(p.pruned, cid)
			}
		}
	}
	return nil
}

func (p *upsertPlan) create(n *jsonv.Object, parentID any, index any) error {
	if !anyExisting(p.doc, n.Arr("children")) {
		op := jsonv.NewObject("op", "create", "node", n, "parentId", parentID)
		if index != nil {
			op.Set("index", index)
		}
		p.ops = append(p.ops, op)
		return nil
	}
	id := n.Str("id")
	if id == "" {
		return fmt.Errorf("upsert: a new %s holds existing nodes, so it needs an id to put them in", n.Str("type"))
	}
	fresh := jsonv.NewObject()
	for _, k := range n.Keys() {
		if k != "children" {
			v, _ := n.Get(k)
			fresh.Set(k, v)
		}
	}
	var keep []any
	type later struct {
		node *jsonv.Object
		at   int
	}
	var deferred []later
	for i, k := range n.Arr("children") {
		ko, ok := k.(*jsonv.Object)
		if !ok {
			continue
		}
		if anyExisting(p.doc, []any{ko}) {
			deferred = append(deferred, later{ko, i})
			continue
		}
		keep = append(keep, ko)
	}
	if keep == nil {
		keep = []any{}
	}
	fresh.Set("children", keep)
	op := jsonv.NewObject("op", "create", "node", fresh, "parentId", parentID)
	if index != nil {
		op.Set("index", index)
	}
	p.ops = append(p.ops, op)
	for _, d := range deferred {
		if err := p.node(d.node, id, float64(d.at)); err != nil {
			return err
		}
	}
	return nil
}
