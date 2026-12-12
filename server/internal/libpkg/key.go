package libpkg

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"runtime"
)

// KeySuffix names the publisher key next to the database: <db>.publisher-key. Without login it is a file only its
// owner reads; with login the key lives in the keystore (VaultKey) and an old file is copied in on the first unlock.
const KeySuffix = ".publisher-key"

// VaultKey and VaultPrevKey name the publisher key and the key it replaced in the keystore.
const (
	VaultKey     = "publisher"
	VaultPrevKey = "publisher.prev"
)

// ErrKeyMode means the publisher key file can be read by other users of the machine.
var ErrKeyMode = errors.New("the publisher key can be read by other users: chmod 600 it")

// ErrMaxRotations means the rotation chain already holds the maximum number of handovers.
var ErrMaxRotations = fmt.Errorf("the key was already rotated %d times", maxRotations)

// LoadOrCreateKey reads the ed25519 publisher key at path (PKCS#8 in PEM), or makes one there with mode 0600 when
// there is none. created says it was made now.
func LoadOrCreateKey(path string) (key ed25519.PrivateKey, created bool, err error) {
	key, err = LoadKey(path)
	if !errors.Is(err, fs.ErrNotExist) {
		return key, false, err
	}
	_, key, err = ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, false, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, false, err
	}
	defer clear(der)
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	defer clear(pemBytes)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return nil, false, err
	}
	_, werr := f.Write(pemBytes)
	if err := errors.Join(werr, f.Close()); err != nil {
		_ = os.Remove(path)
		return nil, false, err
	}
	return key, true, nil
}

// LoadKey reads the ed25519 publisher key at path, refusing a file other users can read.
func LoadKey(path string) (ed25519.PrivateKey, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s: not a regular file", path)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return nil, ErrKeyMode
	}
	raw, err := io.ReadAll(io.LimitReader(f, 64*1024))
	if err != nil {
		return nil, err
	}
	defer clear(raw)
	key, err := ParseKey(raw)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return key, nil
}

// ParseKey reads an ed25519 publisher key in PKCS#8 PEM, as the file and the keystore keep it.
func ParseKey(raw []byte) (ed25519.PrivateKey, error) {
	block, _ := pem.Decode(raw)
	if block == nil || block.Type != "PRIVATE KEY" {
		return nil, errors.New("not a PEM private key")
	}
	defer clear(block.Bytes)
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := parsed.(ed25519.PrivateKey)
	if !ok {
		return nil, errors.New("the publisher key must be ed25519")
	}
	return key, nil
}

// EncodeKey writes key in PKCS#8 PEM.
func EncodeKey(key ed25519.PrivateKey) ([]byte, error) {
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	defer clear(der)
	return pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), nil
}

// RotationsSuffix names the file next to the publisher key with the chain of rotations that led to it.
const RotationsSuffix = ".rotations"

// PrevSuffix names where RotateKey keeps the key it replaced.
const PrevSuffix = ".prev"

// LoadRotations reads the chain of rotations kept next to the key at keyPath; none when the key was never rotated.
func LoadRotations(keyPath string) ([]Rotation, error) {
	raw, err := os.ReadFile(keyPath + RotationsSuffix)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var rs []Rotation
	if err := json.Unmarshal(raw, &rs); err != nil {
		return nil, fmt.Errorf("%s: %w", keyPath+RotationsSuffix, err)
	}
	return rs, nil
}

// RotateKey replaces the publisher key at keyPath with a new one that the old one hands over to. The old key stays in
// <key>.prev and the chain grows in <key>.rotations, which every later export carries.
func RotateKey(keyPath string) (old, next ed25519.PrivateKey, err error) {
	if old, err = LoadKey(keyPath); err != nil {
		return nil, nil, err
	}
	rs, err := LoadRotations(keyPath)
	if err != nil {
		return nil, nil, err
	}
	if len(rs) >= maxRotations {
		return nil, nil, ErrMaxRotations
	}
	if _, err := os.Stat(keyPath + PrevSuffix); err == nil {
		if err := os.Remove(keyPath + PrevSuffix); err != nil {
			return nil, nil, err
		}
	}
	tmp := keyPath + ".next"
	_ = os.Remove(tmp)
	next, _, err = LoadOrCreateKey(tmp)
	if err != nil {
		return nil, nil, err
	}
	rs = append(rs, Rotate(old, next.Public().(ed25519.PublicKey)))
	chain, err := json.MarshalIndent(rs, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	if err := os.WriteFile(keyPath+RotationsSuffix+".tmp", chain, 0o600); err != nil {
		return nil, nil, err
	}
	if err := os.Rename(keyPath, keyPath+PrevSuffix); err != nil {
		return nil, nil, err
	}
	if err := os.Rename(tmp, keyPath); err != nil {
		return nil, nil, err
	}
	if err := os.Rename(keyPath+RotationsSuffix+".tmp", keyPath+RotationsSuffix); err != nil {
		return nil, nil, err
	}
	return old, next, nil
}

// KeyVault is the part of the keystore the publisher key needs.
type KeyVault interface {
	Key(name string) []byte
	SetKeys(set map[string][]byte, drop ...string) error
}

// VaultResult says where EnsureVaultKey found the key.
type VaultResult struct {
	Key      ed25519.PrivateKey
	Imported bool
	Created  bool
}

// EnsureVaultKey returns the publisher key from the keystore. Without one there, it copies the file at legacy (and the
// key it replaced, in <legacy>.prev) into the keystore, or makes a new key there when there is no file. The file is
// left in place: the person deletes it once the keystore is in a backup.
func EnsureVaultKey(v KeyVault, legacy string) (VaultResult, error) {
	var res VaultResult
	if raw := v.Key(VaultKey); len(raw) > 0 {
		key, err := ParseKey(raw)
		clear(raw)
		if err != nil {
			return res, fmt.Errorf("publisher key in the keystore: %w", err)
		}
		res.Key = key
		return res, nil
	}
	set := map[string][]byte{}
	defer func() {
		for _, b := range set {
			clear(b)
		}
	}()
	key, err := LoadKey(legacy)
	switch {
	case err == nil:
		res.Imported = true
		prev, err := LoadKey(legacy + PrevSuffix)
		switch {
		case err == nil:
			if set[VaultPrevKey], err = EncodeKey(prev); err != nil {
				return res, err
			}
		case !errors.Is(err, fs.ErrNotExist):
			return res, fmt.Errorf("%s: %w", legacy+PrevSuffix, err)
		}
	case errors.Is(err, fs.ErrNotExist):
		if _, key, err = ed25519.GenerateKey(rand.Reader); err != nil {
			return res, err
		}
		res.Created = true
	default:
		return res, err
	}
	if set[VaultKey], err = EncodeKey(key); err != nil {
		return res, err
	}
	if err := v.SetKeys(set); err != nil {
		return res, err
	}
	res.Key = key
	return res, nil
}

// RotateVaultKey replaces the publisher key in the keystore with a new one signed over by the previous key.
// The replaced key is stored under VaultPrevKey inside the keystore, and the public rotation chain is written
// atomically to <keyPath>.rotations (mode 0600). Neither <keyPath> nor <keyPath>.prev is written to disk.
func RotateVaultKey(v KeyVault, keyPath string) (old, next ed25519.PrivateKey, err error) {
	if raw := v.Key(VaultKey); len(raw) > 0 {
		old, err = ParseKey(raw)
		clear(raw)
		if err != nil {
			return nil, nil, fmt.Errorf("publisher key in the keystore: %w", err)
		}
	} else {
		if old, err = LoadKey(keyPath); err != nil {
			return nil, nil, err
		}
	}
	rs, err := LoadRotations(keyPath)
	if err != nil {
		return nil, nil, err
	}
	if len(rs) >= maxRotations {
		return nil, nil, ErrMaxRotations
	}
	_, next, err = ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	nextPEM, err := EncodeKey(next)
	if err != nil {
		return nil, nil, err
	}
	defer clear(nextPEM)
	prevPEM, err := EncodeKey(old)
	if err != nil {
		return nil, nil, err
	}
	defer clear(prevPEM)
	rs = append(rs, Rotate(old, next.Public().(ed25519.PublicKey)))
	chain, err := json.MarshalIndent(rs, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	rotPath := keyPath + RotationsSuffix
	tmp := rotPath + ".tmp"
	if err := os.WriteFile(tmp, chain, 0o600); err != nil {
		return nil, nil, err
	}
	priorPrev := v.Key(VaultPrevKey)
	defer clear(priorPrev)
	if err := v.SetKeys(map[string][]byte{VaultKey: nextPEM, VaultPrevKey: prevPEM}); err != nil {
		_ = os.Remove(tmp)
		return nil, nil, err
	}
	if err := os.Rename(tmp, rotPath); err != nil {
		_ = os.Remove(tmp)
		restore := map[string][]byte{VaultKey: prevPEM}
		var drop []string
		if len(priorPrev) > 0 {
			restore[VaultPrevKey] = priorPrev
		} else {
			drop = append(drop, VaultPrevKey)
		}
		_ = v.SetKeys(restore, drop...)
		return nil, nil, err
	}
	return old, next, nil
}
