package server

import (
	"fmt"
	"slices"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

// LoadedLibrary is a library a workspace loaded, at the version it loaded (ADR 0007), with the
// design system that version published (ADR 0019, amendment).
type LoadedLibrary struct {
	ID           string
	Name         string
	Version      int
	DesignSystem *jsonv.Object
}

type libraryLoader interface {
	LoadedLibraries(docID string) ([]LoadedLibrary, error)
}

func (s *Store) inheritedDesignSystems(docID string) ([]LoadedLibrary, error) {
	if l, ok := any(s).(libraryLoader); ok {
		return l.LoadedLibraries(docID)
	}
	return nil, nil
}

var designSystemParts = []string{"tokens", "components", "rules"}

func designSystemResult(head WorkspaceHead, libs []LoadedLibrary, include []string) *jsonv.Object {
	inherited := inheritedOf(libs)
	libList := make([]any, len(libs))
	for i, l := range libs {
		libList[i] = jsonv.NewObject("id", l.ID, "name", l.Name, "version", float64(l.Version))
	}
	view := core.DescribeDesignSystem(head.Doc, inherited)
	version := tokenHex(hashString(jsonv.Stringify(view, ""), jsonv.Stringify(libList, "")))
	out := jsonv.NewObject("workspaceId", head.ID, "workspaceName", head.Name, "version", version, "libraries", libList)
	for _, k := range view.Keys() {
		if slices.Contains(designSystemParts, k) && len(include) > 0 && !slices.Contains(include, k) {
			continue
		}
		v, _ := view.Get(k)
		out.Set(k, v)
	}
	return out
}

func localDesignSystem(doc *core.Document) *jsonv.Object {
	if ds := core.DesignSystemOf(doc); ds != nil {
		return jsonv.Clone(ds).(*jsonv.Object)
	}
	return jsonv.NewObject()
}

func mergeDesignRules(doc *core.Document, libs []LoadedLibrary, a *jsonv.Object) (any, error) {
	ds := localDesignSystem(doc)
	if !a.Has("rules") && !a.Has("groups") && !a.Has("pages") {
		return nil, fmt.Errorf("nothing to change: pass rules, groups or pages")
	}
	inheritedFrom := map[string]string{}
	for _, l := range libs {
		if l.DesignSystem == nil {
			continue
		}
		for _, raw := range l.DesignSystem.Arr("rules") {
			if r, ok := raw.(*jsonv.Object); ok {
				inheritedFrom[r.Str("id")] = l.Name
			}
		}
	}
	rules := ds.Arr("rules")
	index := func(id string) int {
		return slices.IndexFunc(rules, func(v any) bool { r, _ := v.(*jsonv.Object); return r != nil && r.Str("id") == id })
	}
	for _, raw := range a.Arr("rules") {
		e := raw.(*jsonv.Object)
		id := e.Str("id")
		if lib, ok := inheritedFrom[id]; ok && index(id) < 0 {
			return nil, fmt.Errorf(`rule "%s" comes from the library "%s": change it in the library`, id, lib)
		}
		at := index(id)
		if v, _ := e.Get("remove"); v == true {
			if at < 0 {
				return nil, fmt.Errorf(`rule "%s" does not exist`, id)
			}
			rules = slices.Delete(rules, at, at+1)
			continue
		}
		var r *jsonv.Object
		if at < 0 {
			if e.Str("text") == "" {
				return nil, fmt.Errorf(`rule "%s" is new: it needs a text`, id)
			}
			r = jsonv.NewObject("id", id, "text", e.Str("text"))
			rules = append(rules, r)
		} else {
			r = jsonv.Clone(rules[at]).(*jsonv.Object)
			rules[at] = r
			if t := e.Str("text"); t != "" {
				r.Set("text", t)
			}
		}
		if e.Has("check") {
			if c, _ := e.Get("check"); c == nil {
				r.Delete("check")
			} else {
				r.Set("check", c)
			}
		}
	}
	if len(rules) > 0 {
		ds.Set("rules", rules)
	} else {
		ds.Delete("rules")
	}
	for _, k := range []string{"groups", "pages"} {
		if !a.Has(k) {
			continue
		}
		if v, _ := a.Get(k); v == nil {
			ds.Delete(k)
		} else {
			ds.Set(k, v)
		}
	}
	if ds.Len() == 0 {
		return nil, nil
	}
	return ds, nil
}

func inheritedOf(libs []LoadedLibrary) []core.InheritedDesignSystem {
	out := make([]core.InheritedDesignSystem, len(libs))
	for i, l := range libs {
		out[i] = core.InheritedDesignSystem{LibraryID: l.ID, Version: float64(l.Version), DesignSystem: l.DesignSystem}
	}
	return out
}
