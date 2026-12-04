package server

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	z "github.com/leonardo-moraes360/paprika/server/internal/zod"
)

var newLibraryBody = z.Object(
	z.Field{Name: "name", Schema: z.Optional(z.String().Max(120))},
	z.Field{Name: "description", Schema: z.Optional(z.String().Max(2000))},
)

var publishLibraryBody = z.Object(
	z.Field{Name: "notes", Schema: z.Optional(z.String().Max(500))},
)

func libraryHTTPError(c *gin.Context, id string, err error) {
	switch {
	case errors.Is(err, ErrNoWorkspace):
		send(c.Writer, 404, errBody(`library "`+id+`" does not exist`), "")
	case errors.Is(err, ErrNotLibrary):
		send(c.Writer, 400, errBody(`"`+id+`" is a workspace, not a library`), "")
	case errors.Is(err, ErrNoSharedComponent), errors.Is(err, ErrNothingToPublish):
		send(c.Writer, 409, errBody(err.Error()), "")
	default:
		send(c.Writer, 500, errBody(err.Error()), "")
	}
}

func registerLibraryRoutes(engine *gin.Engine, store *Store) {
	engine.Any("/api/libraries", func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet:
			q := c.Request.URL.Query()
			include := q.Get("includeArchived") == "1" || q.Get("includeArchived") == "true"
			ws := q.Get("workspaceId")
			var err error
			if ws != "" {
				_, err = store.docKind(ws)
			}
			var libs []LibraryInfo
			if err == nil {
				libs, err = store.ListLibraries(ws, include)
			}
			if errors.Is(err, ErrNoWorkspace) {
				send(c.Writer, 404, errBody(`workspace "`+ws+`" does not exist`), "")
				return
			}
			if err != nil {
				send(c.Writer, 500, errBody(err.Error()), "")
				return
			}
			if libs == nil {
				libs = []LibraryInfo{}
			}
			send(c.Writer, 200, jsonv.NewObject("libraries", jsonv.FromGo(libs)), "")
		case http.MethodPost:
			parsed, ok := parseJSON(c, newLibraryBody)
			if !ok {
				return
			}
			info, err := store.CreateLibrary(parsed.Str("name"), parsed.Str("description"), "user")
			if err != nil {
				send(c.Writer, 500, errBody(err.Error()), "")
				return
			}
			send(c.Writer, 201, jsonv.NewObject("library", jsonv.FromGo(info)), "")
		default:
			send(c.Writer, 405, errBody("method not allowed"), "")
		}
	})
	engine.GET("/api/libraries/:id/publish", func(c *gin.Context) {
		id := c.Param("id")
		out, err := store.PublishLibrary(id, "", "user", true)
		if errors.Is(err, ErrNoSharedComponent) {
			send(c.Writer, 200, jsonv.NewObject("publish", jsonv.FromGo(LibraryPublish{LibraryID: id, DryRun: true, Summary: emptySummary()}), "ready", false), "")
			return
		}
		if err != nil {
			libraryHTTPError(c, id, err)
			return
		}
		send(c.Writer, 200, jsonv.NewObject("publish", jsonv.FromGo(out), "ready", true), "")
	})
	engine.POST("/api/libraries/:id/publish", func(c *gin.Context) {
		id := c.Param("id")
		parsed, ok := parseJSON(c, publishLibraryBody)
		if !ok {
			return
		}
		out, err := store.PublishLibrary(id, parsed.Str("notes"), "user", false)
		if err != nil {
			libraryHTTPError(c, id, err)
			return
		}
		send(c.Writer, 200, jsonv.NewObject("publish", jsonv.FromGo(out)), "")
	})
}

func emptySummary() LibrarySummary {
	return LibrarySummary{Added: []ComponentChange{}, Changed: []ComponentChange{}, Removed: []ComponentChange{}, TokensChanged: []string{}}
}
