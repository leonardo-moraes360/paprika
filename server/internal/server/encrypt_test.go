package server

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/sqlitedriver"
)

func TestEncryptDatabaseKeepsDataAndAPlainCopy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db")
	s, err := OpenStore(path, OpenOptions{Poll: -1})
	if err != nil {
		t.Fatal(err)
	}
	createRect(t, s, "segredo-alfa")
	s.Close()

	key := bytes.Repeat([]byte{9}, sqlitedriver.KeySize)
	now := time.Date(2026, 12, 5, 14, 2, 0, 0, time.UTC)
	plain, err := EncryptDatabase(context.Background(), path, key, now)
	if err != nil {
		t.Fatal(err)
	}
	if want := path + ".plain-20261205T140200Z.bak"; plain != want {
		t.Fatalf("plain copy = %s", plain)
	}
	if enc, _ := sqlitedriver.Encrypted(path); !enc {
		t.Fatal("the database is still plain")
	}
	if enc, _ := sqlitedriver.Encrypted(plain); enc {
		t.Fatal("the plain copy is encrypted")
	}
	if raw, _ := os.ReadFile(path); bytes.Contains(raw, []byte("segredo-alfa")) {
		t.Fatal("plain text in the encrypted database")
	}
	if _, err := os.Stat(path + ".encrypting"); !os.IsNotExist(err) {
		t.Fatalf("temporary file left: %v", err)
	}
	if got := PlainCopies(path); len(got) != 1 || got[0] != plain {
		t.Fatalf("plain copies = %v", got)
	}

	e, err := OpenStore(path, OpenOptions{Poll: -1, Key: key})
	if err != nil {
		t.Fatal(err)
	}
	if raw, _ := json.Marshal(e.Doc()); !bytes.Contains(raw, []byte("segredo-alfa")) {
		e.Close()
		t.Fatal("the node did not survive")
	}
	e.Close()

	if _, err := EncryptDatabase(context.Background(), path, key, now); err == nil || !strings.Contains(err.Error(), "já é cifrado") {
		t.Fatalf("second run: %v", err)
	}
	removed, err := RemovePlainCopies(path)
	if err != nil || len(removed) != 1 || len(PlainCopies(path)) != 0 {
		t.Fatalf("remove: %v %v", removed, err)
	}
}

func TestEncryptDatabaseRefusesABadKey(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db")
	s, err := OpenStore(path, OpenOptions{Poll: -1})
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if _, err := EncryptDatabase(context.Background(), path, []byte("short"), time.Now()); err == nil {
		t.Fatal("a short key was accepted")
	}
	if _, err := EncryptDatabase(context.Background(), path, nil, time.Now()); err == nil {
		t.Fatal("a nil key was accepted")
	}
	if enc, _ := sqlitedriver.Encrypted(path); enc || len(PlainCopies(path)) != 0 {
		t.Fatal("a refused run changed the files")
	}
}
