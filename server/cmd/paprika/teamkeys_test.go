package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

type fakeVault struct {
	keys  map[string][]byte
	saves int
}

func (f *fakeVault) AgentScope(string) string { return "" }

func (f *fakeVault) Key(name string) []byte { return bytes.Clone(f.keys[name]) }

func (f *fakeVault) SetKeys(set map[string][]byte, drop ...string) error {
	for k, v := range set {
		f.keys[k] = bytes.Clone(v)
	}
	for _, k := range drop {
		delete(f.keys, k)
	}
	f.saves++
	return nil
}

func newTeamKeys(t *testing.T) (*teamKeys, string) {
	dir := t.TempDir()
	return &teamKeys{dir: dir, log: func(string) {}}, dir
}

func TestTeamKeysAreLockedUntilAttached(t *testing.T) {
	k, _ := newTeamKeys(t)
	if _, _, err := k.load(); !errors.Is(err, server.ErrLocked) {
		t.Fatalf("load before unlock: %v", err)
	}
	if err := k.rotated(make([]byte, 32)); !errors.Is(err, server.ErrLocked) {
		t.Fatalf("rotated before unlock: %v", err)
	}
}

func TestTeamKeysCreateAKeyWithoutAFile(t *testing.T) {
	k, dir := newTeamKeys(t)
	v := &fakeVault{keys: map[string][]byte{}}
	if err := k.attach(v); err != nil {
		t.Fatal(err)
	}
	if len(v.keys[memberKey]) != 32 {
		t.Fatal("no member key created")
	}
	if _, err := os.Stat(filepath.Join(dir, "key")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("the key reached the disk")
	}
	saves := v.saves
	if err := k.attach(v); err != nil || v.saves != saves {
		t.Fatal("attach must not rewrite an existing key")
	}
}

func TestTeamKeysImportTheOldFilesAndFollowAFileRotation(t *testing.T) {
	k, dir := newTeamKeys(t)
	old, staged := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32)
	_ = os.WriteFile(filepath.Join(dir, "key"), old, 0o600)
	_ = os.WriteFile(filepath.Join(dir, "key.next"), staged, 0o600)
	v := &fakeVault{keys: map[string][]byte{}}
	if err := k.attach(v); err != nil {
		t.Fatal(err)
	}
	key, next, err := k.load()
	if err != nil || !bytes.Equal(key, old) || !bytes.Equal(next, staged) {
		t.Fatalf("import: %v %x %x", err, key, next)
	}
	if err := k.adopted(true); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(v.keys[memberKey], staged) || v.keys[memberNextKey] != nil {
		t.Fatal("adoption did not promote the next key")
	}
	_ = os.WriteFile(filepath.Join(dir, "key"), staged, 0o600)
	if _, next, _ := k.load(); next != nil {
		t.Fatal("a file equal to the keystore must not become a next key")
	}
	rotatedOffline := bytes.Repeat([]byte{4}, 32)
	_ = os.WriteFile(filepath.Join(dir, "key"), rotatedOffline, 0o600)
	if _, next, _ := k.load(); !bytes.Equal(next, rotatedOffline) {
		t.Fatal("a key rotated with login off must be offered as the next key")
	}
	if err := k.adopted(false); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "key"), []byte("short"), 0o600)
	if _, _, err := k.load(); err == nil {
		t.Fatal("a broken key file must be reported")
	}
}

func TestTeamKeysKeepARotatedKey(t *testing.T) {
	k, _ := newTeamKeys(t)
	v := &fakeVault{keys: map[string][]byte{}}
	if err := k.attach(v); err != nil {
		t.Fatal(err)
	}
	next := bytes.Repeat([]byte{8}, 32)
	if err := k.rotated(next); err != nil {
		t.Fatal(err)
	}
	if _, got, _ := k.load(); !bytes.Equal(got, next) {
		t.Fatal("the rotated key was not kept")
	}
	if err := k.adopted(false); err != nil || v.keys[memberNextKey] != nil {
		t.Fatal("a refused next key must be dropped")
	}
}

func TestTeamDataKeyOnlyWhenEncrypted(t *testing.T) {
	plain, _ := newTeamKeys(t)
	if plain.source().Data != nil {
		t.Fatal("a plain instance must not send a data key")
	}
	k, _ := newTeamKeys(t)
	k.encrypt = true
	src := k.source()
	if _, err := src.Data(); !errors.Is(err, server.ErrLocked) {
		t.Fatalf("data key before unlock: %v", err)
	}
	v := &fakeVault{keys: map[string][]byte{}}
	if err := k.attach(v); err != nil {
		t.Fatal(err)
	}
	first, err := src.Data()
	if err != nil || len(first) != 32 || !bytes.Equal(v.keys[teamDataKey], first) {
		t.Fatalf("data key = %x, %v", first, err)
	}
	saves := v.saves
	again, err := src.Data()
	if err != nil || !bytes.Equal(again, first) || v.saves != saves {
		t.Fatal("the data key must be created once and reused")
	}
}
