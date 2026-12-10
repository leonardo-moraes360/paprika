package libpkg

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

type memVault map[string][]byte

func (m memVault) Key(name string) []byte { return bytes.Clone(m[name]) }

func (m memVault) SetKeys(set map[string][]byte, drop ...string) error {
	for k, v := range set {
		m[k] = bytes.Clone(v)
	}
	for _, k := range drop {
		delete(m, k)
	}
	return nil
}

type lockedVault struct{}

func (lockedVault) Key(string) []byte { return nil }

func (lockedVault) SetKeys(map[string][]byte, ...string) error { return errors.New("locked") }

func TestEnsureVaultKeyImportsTheFileAndItsPredecessor(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db"+KeySuffix)
	if _, _, err := LoadOrCreateKey(path); err != nil {
		t.Fatal(err)
	}
	old, next, err := RotateKey(path)
	if err != nil {
		t.Fatal(err)
	}
	v := memVault{}
	res, err := EnsureVaultKey(v, path)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Imported || res.Created || !res.Key.Equal(next) {
		t.Fatalf("res = %+v", res)
	}
	prev, err := ParseKey(v[VaultPrevKey])
	if err != nil || !prev.Equal(old) {
		t.Fatalf("the replaced key did not follow: %v", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Errorf("the file was removed: %v", err)
	}
	pemFile, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(pemFile, v[VaultKey]) {
		t.Error("the keystore does not hold the same PEM as the file")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	again, err := EnsureVaultKey(v, path)
	if err != nil || again.Imported || again.Created || !again.Key.Equal(next) {
		t.Fatalf("again = %+v, %v", again, err)
	}
}

func TestEnsureVaultKeyCreatesOneWithoutAFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db"+KeySuffix)
	v := memVault{}
	res, err := EnsureVaultKey(v, path)
	if err != nil || !res.Created || res.Imported {
		t.Fatalf("res = %+v, %v", res, err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("a file was written next to the database: %v", err)
	}
	if _, ok := v[VaultPrevKey]; ok {
		t.Error("a new key has no predecessor")
	}
}

func TestEnsureVaultKeyRefusesBrokenOrLocked(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db"+KeySuffix)
	if _, err := EnsureVaultKey(memVault{VaultKey: []byte("garbage")}, path); err == nil {
		t.Error("a broken keystore entry was accepted")
	}
	if _, err := EnsureVaultKey(lockedVault{}, path); err == nil {
		t.Error("a locked keystore gave a key")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("a locked keystore left a file: %v", err)
	}
}
