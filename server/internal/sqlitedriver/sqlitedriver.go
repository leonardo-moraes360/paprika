package sqlitedriver

import (
	"bytes"
	"encoding/hex"
	"errors"
	"io"
	"os"

	"github.com/ncruces/go-sqlite3"
	_ "github.com/ncruces/go-sqlite3/driver"
	"github.com/ncruces/go-sqlite3/ext/fts5"
	_ "github.com/ncruces/go-sqlite3/vfs/adiantum"
)

const KeySize = 32

var plainHeader = []byte("SQLite format 3\x00")

var ErrKeySize = errors.New("chave do banco com tamanho errado")

func init() { sqlite3.AutoExtension(fts5.Register) }

func URI(path string, key []byte, params ...string) string {
	q := ""
	if key != nil {
		q = "vfs=adiantum&hexkey=" + hex.EncodeToString(key)
	}
	for _, p := range params {
		if q != "" {
			q += "&"
		}
		q += p
	}
	if q == "" {
		return "file:" + path
	}
	return "file:" + path + "?" + q
}

func CheckKey(key []byte) error {
	if key != nil && len(key) != KeySize {
		return ErrKeySize
	}
	return nil
}

func Encrypted(path string) (bool, error) {
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	defer f.Close()
	head := make([]byte, len(plainHeader))
	n, err := io.ReadFull(f, head)
	if n == 0 && (errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)) {
		return false, nil
	}
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return false, err
	}
	return !bytes.Equal(head[:n], plainHeader), nil
}
