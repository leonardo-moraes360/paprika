package libpkg

import (
	"bytes"
	"crypto/ed25519"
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

func TestRotateVaultKeyUpdatesVaultAndWritesRotationsChain(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db"+KeySuffix)
	v := memVault{}
	if _, _, err := RotateVaultKey(v, path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("rotate without a key: %v", err)
	}

	first, err := EnsureVaultKey(v, path)
	if err != nil {
		t.Fatal(err)
	}
	old1, k2, err := RotateVaultKey(v, path)
	if err != nil {
		t.Fatal(err)
	}
	if !old1.Equal(first.Key) || k2.Equal(first.Key) {
		t.Fatal("first rotation did not replace the key")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("vault rotation wrote a key file: %v", err)
	}
	if _, err := os.Stat(path + PrevSuffix); !os.IsNotExist(err) {
		t.Errorf("vault rotation wrote a prev file: %v", err)
	}
	gotCur, err := ParseKey(v[VaultKey])
	if err != nil || !gotCur.Equal(k2) {
		t.Fatalf("vault current key mismatch: %v", err)
	}
	gotPrev, err := ParseKey(v[VaultPrevKey])
	if err != nil || !gotPrev.Equal(first.Key) {
		t.Fatalf("vault prev key mismatch: %v", err)
	}

	old2, k3, err := RotateVaultKey(v, path)
	if err != nil {
		t.Fatal(err)
	}
	if !old2.Equal(k2) || k3.Equal(k2) {
		t.Fatal("second rotation did not chain from k2")
	}
	rs, err := LoadRotations(path)
	if err != nil || len(rs) != 2 {
		t.Fatalf("rotations = %d, %v", len(rs), err)
	}
	if err := checkChain(rs, PublisherID(k3.Public().(ed25519.PublicKey))); err != nil {
		t.Fatalf("rotation chain invalid: %v", err)
	}
}

func TestRotateVaultKeyFailsCleanlyWhenLocked(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db"+KeySuffix)
	if _, _, err := LoadOrCreateKey(path); err != nil {
		t.Fatal(err)
	}
	if _, _, err := RotateVaultKey(lockedVault{}, path); err == nil {
		t.Fatal("locked vault rotated")
	}
	if rs, err := LoadRotations(path); err != nil || len(rs) != 0 {
		t.Fatalf("failed rotation wrote rotations: %v %v", rs, err)
	}
}
