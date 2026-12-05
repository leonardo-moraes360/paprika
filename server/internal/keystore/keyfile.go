package keystore

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"runtime"
)

const (
	KeyFileFormat  = "paprika-key-file/1"
	maxKeyFileSize = 256
)

var (
	ErrKeyFileMode  = errors.New("key file is readable by other users: run chmod 600 on it")
	ErrWrongKeyFile = errors.New("the key file does not open this keystore")
)

func (ks *Keystore) WriteKeyFile(path string) (err error) {
	body := KeyFileFormat + "\n" + base64.RawURLEncoding.EncodeToString(ks.vaultKey) + "\n"
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, privateFileMode)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			os.Remove(path)
		}
	}()
	if cerr := f.Chmod(privateFileMode); cerr != nil && runtime.GOOS != "windows" {
		return cerr
	}
	if _, err = f.WriteString(body); err != nil {
		return err
	}
	return f.Sync()
}

func (ks *Keystore) VaultKey() []byte { return bytes.Clone(ks.vaultKey) }

func ReadKeyFile(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, errors.New("key file is not a regular file")
	}
	if runtime.GOOS != "windows" && st.Mode().Perm()&0o077 != 0 {
		return nil, ErrKeyFileMode
	}
	data, err := io.ReadAll(io.LimitReader(f, maxKeyFileSize+1))
	if err != nil {
		return nil, err
	}
	defer clear(data)
	if len(data) > maxKeyFileSize {
		return nil, errors.New("key file is too large")
	}
	lines := bytes.Fields(data)
	if len(lines) != 2 || string(lines[0]) != KeyFileFormat {
		return nil, fmt.Errorf("not a %s file", KeyFileFormat)
	}
	key := make([]byte, base64.RawURLEncoding.DecodedLen(len(lines[1])))
	n, err := base64.RawURLEncoding.Decode(key, lines[1])
	if err != nil || n != keyLen {
		clear(key)
		return nil, fmt.Errorf("not a %s file", KeyFileFormat)
	}
	return key[:n], nil
}

func (s *Sealed) UnlockKeyFile(key []byte) (*Keystore, error) {
	if len(key) != keyLen {
		return nil, ErrWrongKeyFile
	}
	ks, err := s.withVaultKey(bytes.Clone(key))
	if err != nil {
		return nil, ErrWrongKeyFile
	}
	return ks, nil
}
