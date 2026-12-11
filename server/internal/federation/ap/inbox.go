package ap

import (
	"context"
	"crypto"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strings"

	"github.com/paprikaoss/paprika/server/internal/federation/httpsig"
)

// Activity is an activity that arrived on an inbox, after its signature was checked.
type Activity struct {
	ID     string
	Type   string
	Actor  string
	Object any // a URI or an embedded object
	Raw    map[string]any
	// Inbox is the handle of the library whose inbox got it; "" for the shared inbox and the instance actor's.
	Inbox string
}

// ObjectID is the id of the activity's object, embedded or not.
func (a Activity) ObjectID() string { return Str(map[string]any{"o": a.Object}, "o") }

// ObjectMap is the embedded object, or nil.
func (a Activity) ObjectMap() map[string]any {
	m, _ := a.Object.(map[string]any)
	return m
}

// ErrRejected marks an activity that is refused for good (the sender should not try again): 403.
var ErrRejected = errors.New("rejected")

// Receiver is what the inbox hands activities to; the server implements it over its database.
type Receiver interface {
	// Blocked says whether the actor, or its domain, is blocked.
	Blocked(ctx context.Context, actor string) (bool, error)
	// Known says whether the actor follows or is followed here. A Delete of an unknown actor is dropped without
	// fetching its key, which is usually gone already.
	Known(ctx context.Context, actor string) (bool, error)
	// ActorKey returns the public key keyID names and the actor that owns it; fresh skips any cache.
	ActorKey(ctx context.Context, keyID string, fresh bool) (crypto.PublicKey, string, error)
	Receive(ctx context.Context, a Activity) error
}

func (h *Handler) inbox(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, MaxBody)
	if h.Inbox == nil {
		writeError(w, http.StatusNotImplemented, "this instance does not take activities")
		return
	}
	ctx := r.Context()
	p := r.URL.Path
	target := ""
	switch {
	case p == "/fed/inbox", p == "/fed/actor/inbox":
	case strings.HasPrefix(p, "/fed/libraries/") && strings.HasSuffix(p, "/inbox"):
		target = strings.TrimSuffix(strings.TrimPrefix(p, "/fed/libraries/"), "/inbox")
		if !HandleRe.MatchString(target) {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		lib, err := h.Source.Library(ctx, target)
		switch {
		case errors.Is(err, ErrGone):
			writeError(w, http.StatusGone, "withdrawn")
			return
		case err != nil:
			h.fail(w, err)
			return
		case lib == nil:
			writeError(w, http.StatusNotFound, "not found")
			return
		}
	default:
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if mt, params, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != ActivityJSON &&
		(mt != "application/ld+json" || !strings.Contains(params["profile"], "activitystreams")) {
		writeError(w, http.StatusUnsupportedMediaType, "send application/activity+json")
		return
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "activity too large")
		return
	}
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		writeError(w, http.StatusBadRequest, "not JSON")
		return
	}
	a := Activity{ID: Str(raw, "id"), Type: Str(raw, "type"), Actor: Str(raw, "actor"), Object: raw["object"], Raw: raw, Inbox: target}
	if a.Type == "" || a.Actor == "" {
		writeError(w, http.StatusBadRequest, "activity without type or actor")
		return
	}
	if _, err := RemoteURL(a.Actor); err != nil {
		writeError(w, http.StatusBadRequest, "actor is not an https URL")
		return
	}
	if blocked, err := h.Inbox.Blocked(ctx, a.Actor); err != nil {
		h.fail(w, err)
		return
	} else if blocked {
		writeError(w, http.StatusForbidden, "blocked")
		return
	}
	if a.Type == "Delete" && a.ObjectID() == a.Actor {
		if known, err := h.Inbox.Known(ctx, a.Actor); err != nil {
			h.fail(w, err)
			return
		} else if !known {
			w.WriteHeader(http.StatusAccepted)
			return
		}
	}
	if err := h.verify(ctx, r, body, a.Actor); err != nil {
		if h.Log != nil {
			h.Log(fmt.Sprintf("federação: %s de %s recusada: %v", a.Type, a.Actor, err))
		}
		writeError(w, http.StatusUnauthorized, "signature does not verify")
		return
	}
	if err := h.Inbox.Receive(ctx, a); err != nil {
		if errors.Is(err, ErrRejected) {
			writeError(w, http.StatusForbidden, err.Error())
			return
		}
		h.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

// verify checks the request signature with the sender's key, fetching it again once when the cached one fails (the
// actor rotated it).
func (h *Handler) verify(ctx context.Context, r *http.Request, body []byte, actor string) error {
	if h.Base != nil && h.Base.Host != "" && r.Host != "" && !strings.EqualFold(r.Host, h.Base.Host) {
		return fmt.Errorf("request host %q does not match instance host %q", r.Host, h.Base.Host)
	}
	scheme := ""
	if h.Base != nil {
		scheme = h.Base.Scheme
	}
	try := func(fresh bool) error {
		v := httpsig.Verifier{
			Scheme: scheme,
			Resolve: func(ctx context.Context, keyID string) (crypto.PublicKey, error) {
				if !SameHost(keyID, actor) {
					return nil, fmt.Errorf("key %s is not on the same host as actor %s", keyID, actor)
				}
				pub, owner, err := h.Inbox.ActorKey(ctx, keyID, fresh)
				if err != nil {
					return nil, err
				}
				if owner != actor {
					return nil, fmt.Errorf("key %s belongs to %s, not to %s", keyID, owner, actor)
				}
				return pub, nil
			},
		}
		_, err := v.Verify(ctx, r, body)
		return err
	}
	err := try(false)
	if errors.Is(err, httpsig.ErrBadSignature) {
		err = try(true)
	}
	return err
}

// ActorURL is the id of the actor of a library.
func (h *Handler) ActorURL(handle string) string { return h.libraryURL(handle) }

// InstanceURL is the id of the instance actor, which follows libraries on other servers.
func (h *Handler) InstanceURL() string { return h.abs("/fed/actor") }

// HandleOf returns the handle of a library actor URL of this server, or "".
func (h *Handler) HandleOf(actorURL string) string {
	rest, ok := strings.CutPrefix(actorURL, h.abs("/fed/libraries/"))
	if !ok || !HandleRe.MatchString(rest) {
		return ""
	}
	return rest
}

// ActorDocument is the actor of lib, as served, with its JSON-LD context.
func (h *Handler) ActorDocument(lib *Library) map[string]any { return h.actorObject(lib) }

// VersionActivity is the Create of version v of lib: with the LibraryVersion for Paprika, or with the preview Note.
func (h *Handler) VersionActivity(lib *Library, v Version, note bool) map[string]any {
	var obj map[string]any
	if note {
		obj = h.noteObject(lib, v)
	} else {
		obj = h.versionObject(lib, v)
	}
	act := h.create(lib, obj, "/activity")
	act["@context"] = []any{asContext, Namespace}
	return act
}

// Accept answers follow, a Follow of the library actor actor.
func Accept(actor string, follow map[string]any) map[string]any {
	return map[string]any{
		"@context": asContext, "id": actor + "#accepts/" + url.PathEscape(Str(follow, "id")), "type": "Accept",
		"actor": actor, "object": follow,
	}
}

// Follow is a Follow of object by actor, with id.
func Follow(id, actor, object string) map[string]any {
	return map[string]any{"@context": asContext, "id": id, "type": "Follow", "actor": actor, "object": object}
}

// Undo undoes activity, sent by actor.
func Undo(actor string, activity map[string]any) map[string]any {
	c := map[string]any{}
	for k, v := range activity {
		if k != "@context" {
			c[k] = v
		}
	}
	return map[string]any{"@context": asContext, "id": Str(activity, "id") + "/undo", "type": "Undo", "actor": actor, "object": c}
}

// Update says actor's document changed.
func Update(doc map[string]any, stamp string) map[string]any {
	id := Str(doc, "id")
	return map[string]any{
		"@context": doc["@context"], "id": id + "#updates/" + stamp, "type": "Update", "actor": id,
		"to": []string{public}, "object": doc,
	}
}

// Delete says actor (a library actor) was withdrawn.
func Delete(actor string) map[string]any {
	return map[string]any{
		"@context": asContext, "id": actor + "#delete", "type": "Delete", "actor": actor,
		"to": []string{public}, "object": actor,
	}
}
