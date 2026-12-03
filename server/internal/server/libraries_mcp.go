package server

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	z "github.com/leonardo-moraes360/paprika/server/internal/zod"
)

func libraryMCPError(id string, err error) error {
	switch {
	case errors.Is(err, ErrNoWorkspace):
		return fmt.Errorf(`library "%s" does not exist (see list_libraries)`, id)
	case errors.Is(err, ErrNotLibrary):
		return fmt.Errorf(`"%s" is a workspace, not a library (see list_libraries)`, id)
	case errors.Is(err, ErrNoSharedComponent):
		return fmt.Errorf(`library "%s" has no shared component yet: draw a frame in it and mark it with create_component (workspaceId: "%s"); frames with libraryHidden: true stay private`, id, id)
	case errors.Is(err, ErrNothingToPublish):
		return fmt.Errorf(`library "%s": %v; publish_library with dryRun: true shows what would go out`, id, err)
	}
	return err
}

func (m *MCP) addLibraryTools(add func(name string, schema *z.ObjectSchema, h func(ctx context.Context, args *jsonv.Object) (ToolResult, error))) {
	store := m.store
	add("create_library", z.Object(
		z.Field{Name: "name", Schema: z.String().Max(120)},
		z.Field{Name: "description", Schema: z.Optional(z.String().Max(2000))},
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		info, err := store.CreateLibrary(a.Str("name"), a.Str("description"), m.actorName())
		if err != nil {
			return nil, err
		}
		head, err := store.ReadWorkspace(info.ID)
		if err != nil {
			return nil, err
		}
		out := jsonv.NewObject("library", jsonv.FromGo(info))
		if pages := head.Doc.Strings("rootIds"); len(pages) > 0 {
			out.Set("pageId", pages[0])
		}
		return jsonResult(out), nil
	})
	add("list_libraries", z.Object(
		z.Field{Name: "query", Schema: z.Optional(z.String().Max(200))},
		z.Field{Name: "includeArchived", Schema: z.Optional(z.Bool())},
		workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		ws := a.Str("workspaceId")
		if ws == "" {
			ws = store.DocID()
		}
		libs, err := store.ListLibraries(ws, a.Bool("includeArchived"))
		if err != nil {
			return nil, err
		}
		if q := searchText(a.Str("query")); q != "" {
			kept := libs[:0]
			for _, l := range libs {
				if containsAll(searchText(l.Name+" "+l.Description), q) {
					kept = append(kept, l)
				}
			}
			libs = kept
		}
		return jsonResult(jsonv.NewObject("workspaceId", ws, "libraries", jsonv.FromGo(libs))), nil
	})
	add("publish_library", z.Object(
		z.Field{Name: "libraryId", Schema: z.String().Min(1)},
		z.Field{Name: "notes", Schema: z.Optional(z.String().Max(4000))},
		z.Field{Name: "dryRun", Schema: z.Optional(z.Bool())},
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		id := a.Str("libraryId")
		res, err := store.PublishLibrary(id, a.Str("notes"), m.actorName(), a.Bool("dryRun"))
		if err != nil {
			return nil, libraryMCPError(id, err)
		}
		return jsonResult(jsonv.FromGo(res)), nil
	})
	add("search_components", z.Object(
		z.Field{Name: "query", Schema: z.Optional(z.String().Max(200))},
		z.Field{Name: "libraryIds", Schema: z.Optional(z.Array(z.String().Min(1)).Max(20))},
		z.Field{Name: "includeLocal", Schema: z.Default(z.Bool(), true)},
		z.Field{Name: "limit", Schema: z.Default(z.Int().Min(1).Max(100), 20.0)},
		workspaceID(),
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		hits, err := store.SearchComponents(ComponentSearch{
			Query: a.Str("query"), LibraryIDs: a.Strings("libraryIds"), IncludeLocal: a.Bool("includeLocal"),
			WorkspaceID: a.Str("workspaceId"), Limit: int(a.Num("limit")),
		})
		if err != nil {
			if errors.Is(err, ErrNoWorkspace) {
				return nil, store.WorkspaceChoiceError(a.Str("workspaceId"))
			}
			return nil, err
		}
		return jsonResult(jsonv.NewObject("components", jsonv.FromGo(hits))), nil
	})
	add("get_component", z.Object(
		z.Field{Name: "libraryId", Schema: z.String().Min(1)},
		z.Field{Name: "key", Schema: z.String().Min(1)},
		z.Field{Name: "version", Schema: z.Optional(z.Int().Min(1))},
	), func(_ context.Context, a *jsonv.Object) (ToolResult, error) {
		id, key := a.Str("libraryId"), a.Str("key")
		d, err := store.GetComponent(id, key, int64(a.Num("version")))
		if errors.Is(err, ErrNoComponent) {
			return nil, fmt.Errorf(`component "%s" is not in library "%s": search_components lists the keys`, key, id)
		}
		if err != nil {
			return nil, libraryMCPError(id, err)
		}
		return jsonResult(jsonv.FromGo(d)), nil
	})
}

func containsAll(hay, words string) bool {
	for w := range strings.FieldsSeq(words) {
		if !strings.Contains(hay, w) {
			return false
		}
	}
	return true
}
