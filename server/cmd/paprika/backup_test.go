package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"filippo.io/age"

	"github.com/leonardo-moraes360/paprika/server/internal/backup"
	"github.com/leonardo-moraes360/paprika/server/internal/keystore"
)

func run(t *testing.T, args ...string) string {
	t.Helper()
	var out, errOut bytes.Buffer
	if code := execute(args, &out, &errOut); code != 0 {
		t.Fatalf("%v: exit code %d: %s", args, code, errOut.String())
	}
	return out.String()
}

func TestBackupThenRestoreOnANewComputer(t *testing.T) {
	fixedEnv(t)
	home, other := t.TempDir(), t.TempDir()
	db := filepath.Join(home, "paprika.db")
	backups := filepath.Join(home, "backups")
	run(t, "import", "../../../packages/e2e/fixtures/demo.paprika.json", "--db", db)
	before := filepath.Join(home, "before.paprika.json")
	run(t, "export", "--db", db, "-o", before)
	if err := os.MkdirAll(filepath.Join(home, "paprika.team"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "paprika.team", "key"), []byte("member"), 0o600); err != nil {
		t.Fatal(err)
	}

	run(t, "backup", "--db", db, "--to", backups)
	archives, _ := filepath.Glob(filepath.Join(backups, "*.paprika-backup"))
	if len(archives) != 1 {
		t.Fatalf("archives = %v", archives)
	}
	if _, err := os.Stat(db + ".backup-key"); err != nil {
		t.Fatalf("first backup should create the key: %v", err)
	}
	var printed bytes.Buffer
	if err := runExportKey(exportKeyOptions{DB: db}, strings.NewReader(""), &printed, io.Discard); err != nil {
		t.Fatal(err)
	}
	key := printed.String()
	if !strings.Contains(key, "AGE-SECRET-KEY-PQ-1") || !strings.Contains(key, "# public key: age1") {
		t.Fatalf("export-key printed %q", key)
	}
	copied := filepath.Join(other, "saved.key")
	if err := os.WriteFile(copied, []byte(key), 0o600); err != nil {
		t.Fatal(err)
	}

	restored := filepath.Join(other, "paprika.db")
	var out, errOut bytes.Buffer
	if code := execute([]string{"restore", archives[0], "--db", restored}, &out, &errOut); code == 0 {
		t.Fatal("restore without the key should fail")
	}
	run(t, "restore", archives[0], "--db", restored, "--key", copied)
	after := filepath.Join(other, "after.paprika.json")
	run(t, "export", "--db", restored, "-o", after)
	a, _ := os.ReadFile(before)
	b, _ := os.ReadFile(after)
	if len(a) == 0 || !bytes.Equal(a, b) {
		t.Fatal("the restored document differs from the original")
	}
	if got, _ := os.ReadFile(filepath.Join(other, "paprika.team", "key")); string(got) != "member" {
		t.Errorf("team key = %q", got)
	}
	if code := execute([]string{"restore", archives[0], "--db", restored, "--key", copied}, &out, &errOut); code == 0 {
		t.Fatal("restore over an existing database should fail")
	}
}

func TestRestoreKeyFromStdin(t *testing.T) {
	want, err := age.GenerateHybridIdentity()
	if err != nil {
		t.Fatal(err)
	}
	saved := "# public key: " + want.Recipient().String() + "\n" + want.String() + "\n"
	keys, err := restoreIdentity(restoreOptions{Key: "-"}, "/does/not/exist", backup.Header{}, strings.NewReader(saved), io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if keys.id.String() != want.String() || keys.db != nil {
		t.Error("stdin key differs")
	}
	if _, err := restoreIdentity(restoreOptions{Key: "-"}, "", backup.Header{}, strings.NewReader("nothing here"), io.Discard); err == nil {
		t.Error("stdin without a key was accepted")
	}
}

type keystoreVault struct {
	ks   *keystore.Keystore
	path string
}

func (v keystoreVault) Key(name string) []byte { return v.ks.Key(name) }

func (v keystoreVault) SetKeys(set map[string][]byte, drop ...string) error {
	for k, val := range set {
		v.ks.SetKey(k, val)
	}
	for _, k := range drop {
		v.ks.DropKey(k)
	}
	return v.ks.Save(v.path)
}

func TestBackupWithLoginOpensWithThePasswordOrACode(t *testing.T) {
	fixedEnv(t)
	home := t.TempDir()
	db := filepath.Join(home, "paprika.db")
	backups := filepath.Join(home, "backups")
	run(t, "import", "../../../packages/e2e/fixtures/demo.paprika.json", "--db", db)
	before := filepath.Join(home, "before.paprika.json")
	run(t, "export", "--db", db, "-o", before)

	const password = "correct horse battery"
	ks, codes, err := keystore.New(password, keystore.KDF{Alg: "argon2id", Time: 1, MemoryKiB: 64, Threads: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := ks.Save(db + ".keys"); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if code := execute([]string{"backup", "--db", db, "--to", backups}, &out, &errOut); code == 0 || !strings.Contains(errOut.String(), "destrave") {
		t.Fatalf("backup before the first unlock: code %d, %s", code, errOut.String())
	}
	legacy, _, err := backup.LoadOrCreateIdentity(db + ".backup-key")
	if err != nil {
		t.Fatal(err)
	}
	res, err := backup.EnsureVaultIdentity(keystoreVault{ks, db + ".keys"}, db+".backup-key", db+".backup-pub")
	if err != nil {
		t.Fatal(err)
	}
	if !res.Imported || res.Identity.String() != legacy.String() {
		t.Fatalf("the old key should move into the keystore: %+v", res)
	}
	again, err := backup.EnsureVaultIdentity(keystoreVault{ks, db + ".keys"}, db+".backup-key", db+".backup-pub")
	if err != nil || again.Imported || again.Created || again.Identity.String() != legacy.String() {
		t.Fatalf("second unlock: %+v %v", again, err)
	}
	if err := os.Remove(db + ".backup-key"); err != nil {
		t.Fatal(err)
	}

	run(t, "backup", "--db", db, "--to", backups)
	found, _ := filepath.Glob(filepath.Join(backups, "*.paprika-backup"))
	if len(found) != 1 {
		t.Fatalf("archives = %v", found)
	}
	archive := found[0]
	if _, err := os.Stat(db + ".backup-key"); !os.IsNotExist(err) {
		t.Fatal("a backup with login must not write a key file")
	}
	h, err := backup.Inspect(archive)
	if err != nil || len(h.Keystore) == 0 {
		t.Fatalf("header without the keystore: %v", err)
	}

	check := func(name, secret string) {
		t.Helper()
		other := t.TempDir()
		restored := filepath.Join(other, "paprika.db")
		err := runRestore(restoreOptions{DB: restored, File: archive}, strings.NewReader(secret+"\n"), io.Discard)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		after := filepath.Join(other, "after.paprika.json")
		run(t, "export", "--db", restored, "-o", after)
		a, _ := os.ReadFile(before)
		b, _ := os.ReadFile(after)
		if !bytes.Equal(a, b) {
			t.Fatalf("%s: restored document differs", name)
		}
		if _, err := keystore.Load(restored + ".keys"); err != nil {
			t.Fatalf("%s: keystore not restored: %v", name, err)
		}
	}
	check("password", password)
	check("recovery code", strings.ToLower(codes[2]))

	other := t.TempDir()
	err = runRestore(restoreOptions{DB: filepath.Join(other, "paprika.db"), File: archive}, strings.NewReader("wrong password here\n"), io.Discard)
	if err == nil {
		t.Fatal("a wrong password restored the backup")
	}
	if entries, _ := os.ReadDir(other); len(entries) != 0 {
		t.Errorf("a refused restore left %d entries", len(entries))
	}

	var printed bytes.Buffer
	if err := runExportKey(exportKeyOptions{DB: db}, strings.NewReader(password+"\n"), &printed, io.Discard); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(printed.String(), legacy.String()) {
		t.Error("export-key with login should print the keystore's backup key")
	}
}
