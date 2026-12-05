package server

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

//go:embed testdata/schema-v0.1.0.sql
var schemaV010 string

func rawDB(t *testing.T, path string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite3", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return db
}

func dbVersion(t *testing.T, db *sql.DB) int64 {
	t.Helper()
	var v int64
	if err := db.QueryRow(`SELECT COALESCE(MAX(version_id), 0) FROM goose_db_version WHERE is_applied = 1`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func migrationCount(t *testing.T) (int64, int) {
	t.Helper()
	latest, err := latestMigration(migrationFiles, goMigrations)
	if err != nil {
		t.Fatal(err)
	}
	files, err := fs.Glob(migrationFiles, "migrations/*.sql")
	if err != nil {
		t.Fatal(err)
	}
	return latest, len(files) + len(goMigrations)
}

func backups(t *testing.T, path string) []string {
	t.Helper()
	m, err := filepath.Glob(path + ".v*-to-v*.bak")
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestMigrateFreshDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "fresh.db")
	db := rawDB(t, path)
	run, err := migrateDB(context.Background(), db, path, nil, migrationFiles, goMigrations)
	if err != nil {
		t.Fatal(err)
	}
	latest, steps := migrationCount(t)
	if run.From != 0 || run.To != latest || run.Applied != steps || run.Backup != "" {
		t.Fatalf("run = %+v", run)
	}
	if got := backups(t, path); len(got) != 0 {
		t.Fatalf("backup on a fresh database: %v", got)
	}
	again, err := migrateDB(context.Background(), db, path, nil, migrationFiles, goMigrations)
	if err != nil || again.Applied != 0 || again.From != latest || again.To != latest {
		t.Fatalf("second run = %+v, %v", again, err)
	}
}

func TestMigrateV010Database(t *testing.T) {
	path := filepath.Join(t.TempDir(), "v010.db")
	db := rawDB(t, path)
	if _, err := db.Exec(schemaV010); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO documents(id, format, name, root_ids, version, created_at, updated_at) VALUES ('d1', 'paprika/1', 'Antigo', '[]', 7, 1, 2)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := OpenStore(path, OpenOptions{Poll: -1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	latest, _ := migrationCount(t)
	if v := dbVersion(t, s.DB()); v != latest {
		t.Fatalf("version = %d", v)
	}
	ws, err := s.ListWorkspaces()
	if err != nil || len(ws) != 1 || ws[0].ID != "d1" || ws[0].Name != "Antigo" {
		t.Fatalf("workspaces = %+v, %v", ws, err)
	}
	if ok, err := tableExists(context.Background(), s.DB(), "doc_changes"); err != nil || !ok {
		t.Fatalf("doc_changes = %v, %v", ok, err)
	}
	got := backups(t, path)
	if len(got) != 1 || !strings.Contains(got[0], fmt.Sprintf(".v0-to-v%d.", latest)) {
		t.Fatalf("backups = %v", got)
	}
	bak := rawDB(t, got[0])
	var name string
	if err := bak.QueryRow(`SELECT name FROM documents WHERE id = 'd1'`).Scan(&name); err != nil || name != "Antigo" {
		t.Fatalf("backup content = %q, %v", name, err)
	}
	if ok, _ := tableExists(context.Background(), bak, "goose_db_version"); ok {
		t.Fatal("backup was taken after migrating")
	}
}

func TestMigrateRefusesNewerDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "newer.db")
	db, err := OpenDB(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO goose_db_version(version_id, is_applied) VALUES (99, 1)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	_, err = OpenDB(path)
	if !errors.Is(err, ErrNewerDatabase) || !strings.Contains(err.Error(), "99") {
		t.Fatalf("err = %v", err)
	}
}

func TestMigrateFailureRollsBackAndRetries(t *testing.T) {
	path := filepath.Join(t.TempDir(), "fail.db")
	db := rawDB(t, path)
	if _, err := migrateDB(context.Background(), db, path, nil, migrationFiles, goMigrations); err != nil {
		t.Fatal(err)
	}
	latest, _ := migrationCount(t)
	broken := append(append([]*goose.Migration{}, goMigrations...), goose.NewGoMigration(latest+1, &goose.GoFunc{RunTx: func(ctx context.Context, tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `ALTER TABLE documents ADD COLUMN extra TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `ALTER TABLE nope ADD COLUMN x TEXT`)
		return err
	}}, nil))
	run, err := migrateDB(context.Background(), db, path, nil, migrationFiles, broken)
	if err == nil || run.Applied != 0 {
		t.Fatalf("run = %+v, %v", run, err)
	}
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('documents') WHERE name = 'extra'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("partial migration kept: %d %v", n, err)
	}
	if v := dbVersion(t, db); v != latest {
		t.Fatalf("version after failure = %d", v)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM paprika_migration_lock`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("lock left behind: %d %v", n, err)
	}
	fixed := append(append([]*goose.Migration{}, goMigrations...), goose.NewGoMigration(latest+1, &goose.GoFunc{RunTx: func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `ALTER TABLE documents ADD COLUMN extra TEXT NOT NULL DEFAULT ''`)
		return err
	}}, nil))
	run, err = migrateDB(context.Background(), db, path, nil, migrationFiles, fixed)
	if err != nil || run.From != latest || run.To != latest+1 || run.Applied != 1 {
		t.Fatalf("retry = %+v, %v", run, err)
	}
}

func TestMigrateConcurrentOpen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "race.db")
	var wg sync.WaitGroup
	errs := make([]error, 6)
	for i := range errs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			db, err := OpenDB(path)
			if err == nil {
				db.Close()
			}
			errs[i] = err
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("open %d: %v", i, err)
		}
	}
	db := rawDB(t, path)
	var n int
	_, steps := migrationCount(t)
	if err := db.QueryRow(`SELECT COUNT(*) FROM goose_db_version WHERE version_id > 0`).Scan(&n); err != nil || n != steps {
		t.Fatalf("version rows = %d, %v", n, err)
	}
}

func TestMigrationLock(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lock.db")
	db := rawDB(t, path)
	ctx := context.Background()
	release, err := lockMigrations(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	prev := migrationLockTimeout
	migrationLockTimeout = 100 * time.Millisecond
	t.Cleanup(func() { migrationLockTimeout = prev })
	if _, err := lockMigrations(ctx, db); err == nil || !strings.Contains(err.Error(), "outro processo") {
		t.Fatalf("second lock = %v", err)
	}
	release()
	again, err := lockMigrations(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	again()
	if _, err := db.Exec(`INSERT INTO paprika_migration_lock(id, owner, expires_at) VALUES (1, 'morto', ?)`, time.Now().Add(-time.Second).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	stale, err := lockMigrations(ctx, db)
	if err != nil {
		t.Fatalf("expired lock not taken over: %v", err)
	}
	stale()
}

func TestMigrateBackupFailureStops(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "ro.db")
	db := rawDB(t, path)
	if _, err := db.Exec(schemaV010); err != nil {
		t.Fatal(err)
	}
	if _, err := migrateDB(context.Background(), db, filepath.Join(dir, "missing", "ro.db"), nil, migrationFiles, goMigrations); err == nil || !strings.Contains(err.Error(), "backup") {
		t.Fatalf("err = %v", err)
	}
	if ok, _ := tableExists(context.Background(), db, "doc_changes"); ok {
		t.Fatal("migrated without a backup")
	}
}
