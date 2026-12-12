package server

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"time"

	"github.com/paprikaoss/paprika/server/internal/sqlitedriver"
)

const plainCopyGlob = ".plain-*.bak"

func PlainCopies(path string) []string {
	matches, _ := filepath.Glob(path + plainCopyGlob)
	sort.Strings(matches)
	return matches
}

func RemovePlainCopies(path string) ([]string, error) {
	var removed []string
	for _, p := range PlainCopies(path) {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			return removed, err
		}
		removed = append(removed, filepath.Base(p))
	}
	return removed, nil
}

func countDocuments(db *sql.DB) (int, error) {
	var n int
	err := db.QueryRow(`SELECT count(*) FROM documents`).Scan(&n)
	return n, err
}

func EncryptDatabase(ctx context.Context, path string, key []byte, now time.Time) (string, error) {
	if err := sqlitedriver.CheckKey(key); err != nil || key == nil {
		return "", sqlitedriver.ErrKeySize
	}
	if enc, err := sqlitedriver.Encrypted(path); err != nil || enc {
		if err == nil {
			err = errors.New("o banco já é cifrado")
		}
		return "", err
	}
	tmp := path + ".encrypting"
	for _, p := range []string{tmp, tmp + "-journal", tmp + "-wal", tmp + "-shm"} {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
	}
	docs, err := copyEncrypted(ctx, path, tmp, key)
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	if err := verifyEncrypted(tmp, key, docs); err != nil {
		os.Remove(tmp)
		return "", err
	}
	plain := fmt.Sprintf("%s.plain-%s.bak", path, now.UTC().Format("20060102T150405Z"))
	if err := keepPlain(path, plain); err != nil {
		os.Remove(tmp)
		return "", fmt.Errorf("cópia em texto claro: %w", err)
	}
	for _, p := range []string{path + "-wal", path + "-shm"} {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			os.Remove(tmp)
			return "", err
		}
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return "", err
	}
	return plain, nil
}

func copyEncrypted(ctx context.Context, path, tmp string, key []byte) (int, error) {
	db, err := sql.Open("sqlite3", sqlitedriver.URI(path, nil, "_pragma=busy_timeout(5000)"))
	if err != nil {
		return 0, err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`); err != nil {
		return 0, fmt.Errorf("checkpoint: %w", err)
	}
	docs, err := countDocuments(db)
	if err != nil {
		return 0, err
	}
	if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, sqlitedriver.URI(tmp, key)); err != nil {
		return 0, fmt.Errorf("cópia cifrada (VACUUM INTO): %w", err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(tmp, 0o600); err != nil {
			return 0, fmt.Errorf("permissões do banco cifrado: %w", err)
		}
	}
	return docs, nil
}

func verifyEncrypted(tmp string, key []byte, docs int) error {
	db, err := sql.Open("sqlite3", sqlitedriver.URI(tmp, key, "_pragma=temp_store(memory)"))
	if err != nil {
		return err
	}
	defer db.Close()
	var check string
	if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&check); err != nil {
		return fmt.Errorf("conferindo o banco cifrado: %w", err)
	}
	if check != "ok" {
		return fmt.Errorf("conferindo o banco cifrado: %s", check)
	}
	got, err := countDocuments(db)
	if err != nil {
		return err
	}
	if got != docs {
		return fmt.Errorf("conferindo o banco cifrado: %d documentos, esperava %d", got, docs)
	}
	return nil
}

func keepPlain(path, plain string) error {
	if err := os.Link(path, plain); err == nil {
		if runtime.GOOS != "windows" {
			if cerr := os.Chmod(plain, 0o600); cerr != nil {
				_ = os.Remove(plain)
				return cerr
			}
		}
		return nil
	}
	in, err := os.Open(path)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(plain, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if err == nil {
		err = out.Sync()
	}
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(plain)
	}
	return err
}
