package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"filippo.io/age"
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
	if err := runExportKey(exportKeyOptions{DB: db}, &printed); err != nil {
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
	id, err := restoreIdentity("-", "/does/not/exist", strings.NewReader(saved))
	if err != nil {
		t.Fatal(err)
	}
	if id.String() != want.String() {
		t.Error("stdin key differs")
	}
	if _, err := restoreIdentity("-", "", strings.NewReader("nothing here")); err == nil {
		t.Error("stdin without a key was accepted")
	}
}
