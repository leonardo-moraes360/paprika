package sqlitedriver

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func key(b byte) []byte { return bytes.Repeat([]byte{b}, KeySize) }

func TestEncryptedDatabase(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "a.db")
	if enc, err := Encrypted(path); err != nil || enc {
		t.Fatalf("missing file: %v %v", enc, err)
	}
	db, err := sql.Open("sqlite3", URI(path, key(1), "_pragma=journal_mode(WAL)"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE VIRTUAL TABLE t USING fts5(x); INSERT INTO t VALUES ('segredo do canvas')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("segredo")) || bytes.HasPrefix(raw, plainHeader) {
		t.Error("plain text on disk")
	}
	if enc, err := Encrypted(path); err != nil || !enc {
		t.Errorf("Encrypted = %v %v", enc, err)
	}
	var x string
	ro, _ := sql.Open("sqlite3", URI(path, key(1), "mode=ro"))
	defer ro.Close()
	if err := ro.QueryRow(`SELECT x FROM t WHERE t MATCH 'canvas'`).Scan(&x); err != nil || x != "segredo do canvas" {
		t.Errorf("read back %q: %v", x, err)
	}
	wrong, _ := sql.Open("sqlite3", URI(path, key(2), "mode=ro"))
	defer wrong.Close()
	if err := wrong.QueryRow(`SELECT x FROM t`).Scan(&x); err == nil || !strings.Contains(err.Error(), "not a database") {
		t.Errorf("wrong key: %v", err)
	}
}

func TestPlainDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.db")
	db, err := sql.Open("sqlite3", URI(path, nil))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE t(x)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if enc, err := Encrypted(path); err != nil || enc {
		t.Errorf("Encrypted = %v %v", enc, err)
	}
	empty := filepath.Join(t.TempDir(), "e.db")
	if err := os.WriteFile(empty, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if enc, err := Encrypted(empty); err != nil || enc {
		t.Errorf("empty: %v %v", enc, err)
	}
}

func TestURIAndKey(t *testing.T) {
	if got := URI("/x.db", nil); got != "file:/x.db" {
		t.Errorf("plain = %q", got)
	}
	if got := URI("/x.db", nil, "mode=ro"); got != "file:/x.db?mode=ro" {
		t.Errorf("ro = %q", got)
	}
	if got := URI("/x.db", key(0xab), "mode=ro"); !strings.HasPrefix(got, "file:/x.db?vfs=adiantum&hexkey=abab") || !strings.HasSuffix(got, "&mode=ro") {
		t.Errorf("enc = %q", got)
	}
	if CheckKey(nil) != nil || CheckKey(key(1)) != nil || CheckKey([]byte{1}) == nil {
		t.Error("CheckKey")
	}
}
