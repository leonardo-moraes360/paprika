package main

import (
	"bytes"
	"crypto/ed25519"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/keystore"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func signerOf(t *testing.T, pkg string) ed25519.PublicKey {
	t.Helper()
	raw, err := os.ReadFile(pkg)
	if err != nil {
		t.Fatal(err)
	}
	p, err := libpkg.Open(raw)
	if err != nil {
		t.Fatal(err)
	}
	return p.Publisher
}

func TestLibExportWithLoginSignsWithTheKeystoreKey(t *testing.T) {
	fixedEnv(t)
	home := t.TempDir()
	db := filepath.Join(home, "paprika.db")
	lib := publishLibrary(t, db)
	const password = "correct horse battery"
	ks, _, err := keystore.New(password, keystore.KDF{Alg: "argon2id", Time: 1, MemoryKiB: 64, Threads: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := ks.Save(db + ".keys"); err != nil {
		t.Fatal(err)
	}
	pkg := filepath.Join(home, "marca"+libpkg.Ext)
	export := func() error {
		var out, errOut bytes.Buffer
		return runLibExport(libExportOptions{DB: db, Library: lib, Out: pkg}, strings.NewReader(password+"\n"), &out, &errOut)
	}

	if err := export(); !errors.Is(err, errNoVaultPublisher) {
		t.Fatalf("export before the first unlock: %v", err)
	}
	if _, err := os.Stat(db + libpkg.KeySuffix); !os.IsNotExist(err) {
		t.Fatalf("export with login wrote a key file: %v", err)
	}

	legacy, _, err := libpkg.LoadOrCreateKey(db + libpkg.KeySuffix)
	if err != nil {
		t.Fatal(err)
	}
	if err := export(); err != nil {
		t.Fatalf("export with an old key file before the first unlock: %v", err)
	}
	if !signerOf(t, pkg).Equal(legacy.Public()) {
		t.Fatal("the old file did not sign")
	}

	res, err := libpkg.EnsureVaultKey(keystoreVault{ks, db + ".keys"}, db+libpkg.KeySuffix)
	if err != nil || !res.Imported {
		t.Fatalf("unlock copies the key in: %+v %v", res, err)
	}
	if err := os.Remove(db + libpkg.KeySuffix); err != nil {
		t.Fatal(err)
	}
	if err := export(); err != nil {
		t.Fatalf("export from the keystore: %v", err)
	}
	if !signerOf(t, pkg).Equal(legacy.Public()) {
		t.Fatal("the keystore key did not sign")
	}

	var out, errOut bytes.Buffer
	if err := runLibExport(libExportOptions{DB: db, Library: lib, Out: pkg}, strings.NewReader("wrong password!!\n"), &out, &errOut); err == nil {
		t.Fatal("a wrong password exported")
	}
	if err := runLibRotate(libRotateOptions{DB: db}, &out, &errOut); !errors.Is(err, errRotateWithLogin) {
		t.Fatalf("rotate with login: %v", err)
	}
}

func TestBackupCarriesThePublisherKeyFile(t *testing.T) {
	fixedEnv(t)
	home := t.TempDir()
	db := filepath.Join(home, "paprika.db")
	lib := publishLibrary(t, db)
	var out, errOut bytes.Buffer
	if err := runLibExport(libExportOptions{DB: db, Library: lib, Out: filepath.Join(home, "a"+libpkg.Ext)}, strings.NewReader(""), &out, &errOut); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(db + libpkg.KeySuffix)
	if err != nil {
		t.Fatal(err)
	}
	backups := filepath.Join(home, "backups")
	run(t, "backup", "--db", db, "--to", backups)
	archives, _ := filepath.Glob(filepath.Join(backups, "*.paprika-backup"))
	if len(archives) != 1 {
		t.Fatalf("archives = %v", archives)
	}
	other := t.TempDir()
	restored := filepath.Join(other, "paprika.db")
	run(t, "restore", archives[0], "--db", restored, "--key", db+".backup-key")
	after, err := os.ReadFile(restored + libpkg.KeySuffix)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatalf("publisher key after restore: %v", err)
	}
}

func TestServePublisherKeyFollowsLogin(t *testing.T) {
	fixedEnv(t)
	db := filepath.Join(t.TempDir(), "paprika.db")
	plain := &serverRun{dbPath: db}
	key, _, err := plain.publisherKey()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(db + libpkg.KeySuffix); err != nil {
		t.Fatalf("without login the key is a file: %v", err)
	}

	locked := &serverRun{dbPath: db, login: &server.LoginOptions{}}
	if _, _, err := locked.publisherKey(); !errors.Is(err, server.ErrLocked) {
		t.Fatalf("locked: %v", err)
	}
	v := &fakeVault{keys: map[string][]byte{}}
	importPublisherKey(v, db)
	if got, err := libpkg.ParseKey(v.keys[libpkg.VaultKey]); err != nil || !got.Equal(key) {
		t.Fatalf("unlock did not copy the file in: %v", err)
	}
	unlocked := &serverRun{dbPath: db, login: &server.LoginOptions{}, vault: v}
	if got, _, err := unlocked.publisherKey(); err != nil || !got.Equal(key) {
		t.Fatalf("unlocked: %v", err)
	}

	fresh := filepath.Join(t.TempDir(), "paprika.db")
	empty := &fakeVault{keys: map[string][]byte{}}
	importPublisherKey(empty, fresh)
	if len(empty.keys) != 0 {
		t.Fatal("unlock without a file made a key nobody asked for")
	}
	if _, _, err := (&serverRun{dbPath: fresh, login: &server.LoginOptions{}, vault: empty}).publisherKey(); err != nil || len(empty.keys[libpkg.VaultKey]) == 0 {
		t.Fatalf("first use with login creates the key in the keystore: %v", err)
	}
	if _, err := os.Stat(fresh + libpkg.KeySuffix); !os.IsNotExist(err) {
		t.Fatalf("first use with login wrote a file: %v", err)
	}
}
