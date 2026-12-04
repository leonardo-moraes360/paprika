package team

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

type memKeys struct {
	mu      sync.Mutex
	key     []byte
	next    []byte
	adopted []bool
}

func (m *memKeys) source() *KeySource {
	return &KeySource{
		Load: func() ([]byte, []byte, error) {
			m.mu.Lock()
			defer m.mu.Unlock()
			return bytes.Clone(m.key), bytes.Clone(m.next), nil
		},
		Rotated: func(next []byte) error {
			m.mu.Lock()
			defer m.mu.Unlock()
			m.next = bytes.Clone(next)
			return nil
		},
		Adopted: func(ok bool) error {
			m.mu.Lock()
			defer m.mu.Unlock()
			m.adopted = append(m.adopted, ok)
			if ok {
				m.key = m.next
			}
			m.next = nil
			return nil
		},
	}
}

func newKeyedInstance(t *testing.T, name string, keys *memKeys, deferred bool) (*instance, string) {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "p.db")
	db, err := server.OpenDB(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := server.ImportDocument(db, []byte(`{"format":"paprika/1","id":"shared","name":"Shared"}`), false); err != nil {
		t.Fatal(err)
	}
	db.Close()
	store, err := server.OpenStore(dbPath, server.OpenOptions{DocID: "shared", Poll: -1})
	if err != nil {
		t.Fatal(err)
	}
	logs := &logBuf{}
	teamDir := filepath.Join(dir, "team")
	svc := NewDeferred(store, Options{
		Bin: sidecarBin(t), DataDir: teamDir, Name: name,
		NoRelay: true, Bind: "127.0.0.1:0", Keys: keys.source(),
	}, func(m string) { t.Log(name + ": " + m); logs.add(m) })
	t.Cleanup(func() { svc.Close(); store.Close() })
	if !deferred {
		if err := svc.Begin(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	return &instance{store, svc, logs}, teamDir
}

func TestADeferredTeamAnswersUntilItBegins(t *testing.T) {
	keys := &memKeys{key: bytes.Repeat([]byte{3}, 32)}
	i, dir := newKeyedInstance(t, "Ana", keys, true)
	if i.team.Sidecar() != nil {
		t.Fatal("a deferred team started its sidecar")
	}
	if _, err := i.team.Status(t.Context()); !errors.Is(err, ErrNotStarted) {
		t.Fatalf("status before Begin: %v", err)
	}
	if err := i.team.Begin(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := i.team.Begin(t.Context()); err != nil {
		t.Fatal("Begin must be idempotent: ", err)
	}
	if _, err := i.team.Status(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "key")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a keyed sidecar wrote its key to disk: %v", err)
	}
}

func TestRotationWithKeysFromTheKeystore(t *testing.T) {
	a := newInstance(t, "Ana")
	keys := &memKeys{key: bytes.Repeat([]byte{5}, 32)}
	c, dir := newKeyedInstance(t, "Carla", keys, false)
	call(t, a, map[string]any{"t": "team.create", "name": "T"})
	var inv struct {
		Link string `json:"link"`
	}
	_ = json.Unmarshal(call(t, a, map[string]any{"t": "invite.create", "ttlSecs": 600}), &inv)
	call(t, c, map[string]any{"t": "join", "link": inv.Link})
	old := c.team.Sidecar().ID
	var res json.RawMessage
	eventually(t, "Carla rotates once a member is online", func() bool {
		var err error
		res, err = c.team.RotateKey(t.Context())
		return err == nil
	})
	if strings.Contains(string(res), "nextSecret") {
		t.Fatalf("the new secret leaked into the reply: %s", res)
	}
	if c.team.Sidecar().ID == old || !strings.Contains(string(res), c.team.Sidecar().ID) {
		t.Fatalf("rotation: %s, id %s → %s", res, old, c.team.Sidecar().ID)
	}
	keys.mu.Lock()
	adopted, next := keys.adopted, keys.next
	keys.mu.Unlock()
	if len(adopted) != 1 || !adopted[0] || next != nil {
		t.Fatalf("adoption was not reported back: %v", adopted)
	}
	for _, f := range []string{"key", "key.next"} {
		if _, err := os.Stat(filepath.Join(dir, f)); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("%s reached the disk", f)
		}
	}
}
