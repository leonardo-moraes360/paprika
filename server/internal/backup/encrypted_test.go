package backup

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"filippo.io/age"

	"github.com/leonardo-moraes360/paprika/server/internal/sqlitedriver"
)

func encryptedFixture(t *testing.T, key []byte) fixture {
	t.Helper()
	dir := t.TempDir()
	f := fixture{dir: dir, db: filepath.Join(dir, "paprika.db"), keys: filepath.Join(dir, "paprika.db.keys"), team: filepath.Join(dir, "paprika.team")}
	conn, err := sql.Open("sqlite3", sqlitedriver.URI(f.db, key, "_pragma=journal_mode(WAL)"))
	must(t, err)
	defer conn.Close()
	_, err = conn.Exec(`CREATE TABLE documents (id TEXT PRIMARY KEY, body TEXT); INSERT INTO documents VALUES ('a', 'segredo do canvas')`)
	must(t, err)
	must(t, os.WriteFile(f.keys, []byte(`{"format":"paprika-keystore/1"}`), 0o600))
	f.id, err = age.GenerateHybridIdentity()
	must(t, err)
	return f
}

func TestBackupOfAnEncryptedDatabase(t *testing.T) {
	key := bytes.Repeat([]byte{7}, sqlitedriver.KeySize)
	f := encryptedFixture(t, key)
	src := Source{DB: f.db, Key: key, Keys: f.keys, Version: "9.9.9"}
	res, err := Create(t.Context(), src, f.id.Recipient(), filepath.Join(f.dir, "out"), time.Date(2026, 12, 5, 3, 0, 0, 0, time.UTC))
	must(t, err)

	dst := target(t.TempDir())
	dst.Key = key
	_, err = Restore(res.Path, f.id, dst)
	must(t, err)
	if enc, err := sqlitedriver.Encrypted(dst.DB); err != nil || !enc {
		t.Fatalf("restored copy is not encrypted: %v %v", enc, err)
	}
	if raw := readFile(t, dst.DB); strings.Contains(raw, "segredo") {
		t.Error("plain text in the restored file")
	}
	conn, err := sql.Open("sqlite3", sqlitedriver.URI(dst.DB, key, "mode=ro"))
	must(t, err)
	defer conn.Close()
	var body string
	must(t, conn.QueryRow(`SELECT body FROM documents WHERE id = 'a'`).Scan(&body))
	if body != "segredo do canvas" {
		t.Errorf("body = %q", body)
	}

	blind := target(t.TempDir())
	if _, err := Restore(res.Path, f.id, blind); err != nil {
		t.Errorf("restore without the database key: %v", err)
	}
	wrong := target(t.TempDir())
	wrong.Key = bytes.Repeat([]byte{8}, sqlitedriver.KeySize)
	if _, err := Restore(res.Path, f.id, wrong); err == nil || !strings.Contains(err.Error(), "banco do backup") {
		t.Errorf("wrong key: %v", err)
	}
	if _, err := os.Stat(wrong.DB); !os.IsNotExist(err) {
		t.Errorf("a failed check left the database: %v", err)
	}
}

func TestBackupOfAnEncryptedDatabaseNeedsTheKey(t *testing.T) {
	f := encryptedFixture(t, bytes.Repeat([]byte{7}, sqlitedriver.KeySize))
	_, err := Create(t.Context(), Source{DB: f.db, Keys: f.keys}, f.id.Recipient(), filepath.Join(f.dir, "out"), time.Now())
	if err == nil || !strings.Contains(err.Error(), "VACUUM INTO") {
		t.Errorf("err = %v", err)
	}
}
