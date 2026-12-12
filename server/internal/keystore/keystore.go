package keystore

import (
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/chacha20poly1305"
	"golang.org/x/text/unicode/norm"
)

const (
	Format          = "paprika-keystore/1"
	RecoveryCodes   = 6
	MinPassword     = 12
	MaxPassword     = 1024
	keyLen          = 32
	saltLen         = 16
	codeChars       = 20
	codeGroup       = 5
	codeAlphabet    = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	kindPassword    = "password"
	kindRecovery    = "recovery"
	passwordSlotID  = "password"
	recoveryInfo    = "paprika-keystore/1 recovery code"
	slotAADPrefix   = Format + "|slot|"
	vaultAAD        = Format + "|vault"
	privateFileMode = 0o600
)

var (
	ErrWrongSecret   = errors.New("wrong password or recovery code")
	ErrShortPassword = fmt.Errorf("the password needs at least %d characters", MinPassword)
	ErrLongPassword  = fmt.Errorf("the password can have at most %d bytes", MaxPassword)
	ErrNotFound      = errors.New("keystore not found")
	ErrOpenMode      = errors.New("keystore file is readable by other users: run chmod 600 on it")
)

type KDF struct {
	Alg       string `json:"alg"`
	Time      uint32 `json:"time"`
	MemoryKiB uint32 `json:"memoryKiB"`
	Threads   uint8  `json:"threads"`
}

var DefaultKDF = KDF{Alg: "argon2id", Time: 3, MemoryKiB: 64 * 1024, Threads: 4}

type Slot struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Salt  []byte `json:"salt"`
	Nonce []byte `json:"nonce"`
	Box   []byte `json:"box"`
}

type sealedVault struct {
	Nonce []byte `json:"nonce"`
	Box   []byte `json:"box"`
}

type file struct {
	Format string      `json:"format"`
	KDF    KDF         `json:"kdf"`
	Slots  []Slot      `json:"slots"`
	Vault  sealedVault `json:"vault"`
}

type Sealed struct{ f file }

type Keystore struct {
	f        file
	vaultKey []byte
	keys     map[string][]byte
}

func CheckPassword(password string) error {
	if len(password) > MaxPassword {
		return ErrLongPassword
	}
	if utf8.RuneCountInString(norm.NFC.String(password)) < MinPassword {
		return ErrShortPassword
	}
	return nil
}

func random(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}

func passwordKey(password string, salt []byte, k KDF) []byte {
	return argon2.IDKey([]byte(norm.NFC.String(password)), salt, k.Time, k.MemoryKiB, k.Threads, keyLen)
}

func NormalizeCode(code string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(code) {
		switch {
		case r == '-' || r == ' ' || r == '\t':
		case r == 'O':
			b.WriteByte('0')
		case r == 'I' || r == 'L':
			b.WriteByte('1')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func codeKey(code string, salt []byte) ([]byte, error) {
	return hkdf.Key(sha256.New, []byte(NormalizeCode(code)), salt, recoveryInfo, keyLen)
}

func newCode() string {
	raw := random(codeChars)
	var b strings.Builder
	for i, v := range raw {
		if i > 0 && i%codeGroup == 0 {
			b.WriteByte('-')
		}
		b.WriteByte(codeAlphabet[int(v)%len(codeAlphabet)])
	}
	return b.String()
}

func seal(key, plain []byte, aad string) (nonce, box []byte) {
	aead, err := chacha20poly1305.NewX(key)
	if err != nil {
		panic(err)
	}
	nonce = random(chacha20poly1305.NonceSizeX)
	return nonce, aead.Seal(nil, nonce, plain, []byte(aad))
}

func open(key, nonce, box []byte, aad string) ([]byte, error) {
	aead, err := chacha20poly1305.NewX(key)
	if err != nil {
		return nil, err
	}
	if len(nonce) != chacha20poly1305.NonceSizeX {
		return nil, ErrWrongSecret
	}
	plain, err := aead.Open(nil, nonce, box, []byte(aad))
	if err != nil {
		return nil, ErrWrongSecret
	}
	return plain, nil
}

func wrapSlot(id, kind string, wrapKey, salt, vaultKey []byte) Slot {
	nonce, box := seal(wrapKey, vaultKey, slotAADPrefix+id)
	return Slot{ID: id, Kind: kind, Salt: salt, Nonce: nonce, Box: box}
}

func New(password string, k KDF) (*Keystore, []string, error) {
	if err := CheckPassword(password); err != nil {
		return nil, nil, err
	}
	ks := &Keystore{f: file{Format: Format, KDF: k}, vaultKey: random(keyLen), keys: map[string][]byte{}}
	ks.setPasswordSlot(password)
	codes, err := ks.newCodeSlots()
	if err != nil {
		return nil, nil, err
	}
	return ks, codes, nil
}

func (ks *Keystore) setPasswordSlot(password string) {
	salt := random(saltLen)
	wk := passwordKey(password, salt, ks.f.KDF)
	defer clear(wk)
	slot := wrapSlot(passwordSlotID, kindPassword, wk, salt, ks.vaultKey)
	for i := range ks.f.Slots {
		if ks.f.Slots[i].ID == passwordSlotID {
			ks.f.Slots[i] = slot
			return
		}
	}
	ks.f.Slots = append([]Slot{slot}, ks.f.Slots...)
}

func (ks *Keystore) newCodeSlots() ([]string, error) {
	kept := ks.f.Slots[:0]
	for _, s := range ks.f.Slots {
		if s.Kind != kindRecovery {
			kept = append(kept, s)
		}
	}
	ks.f.Slots = kept
	codes := make([]string, RecoveryCodes)
	for i := range codes {
		codes[i] = newCode()
		salt := random(saltLen)
		key, err := codeKey(codes[i], salt)
		if err != nil {
			return nil, err
		}
		ks.f.Slots = append(ks.f.Slots, wrapSlot("code-"+strconv.Itoa(i+1), kindRecovery, key, salt, ks.vaultKey))
		clear(key)
	}
	return codes, nil
}

func (ks *Keystore) SetPassword(password string) error {
	if err := CheckPassword(password); err != nil {
		return err
	}
	ks.setPasswordSlot(password)
	return nil
}

func (ks *Keystore) RegenerateCodes() ([]string, error) { return ks.newCodeSlots() }

func (ks *Keystore) CodesLeft() int {
	n := 0
	for _, s := range ks.f.Slots {
		if s.Kind == kindRecovery {
			n++
		}
	}
	return n
}

func (ks *Keystore) DropSlot(id string) {
	kept := ks.f.Slots[:0]
	for _, s := range ks.f.Slots {
		if s.ID != id {
			kept = append(kept, s)
		}
	}
	ks.f.Slots = kept
}

func (ks *Keystore) Key(name string) []byte {
	v, ok := ks.keys[name]
	if !ok {
		return nil
	}
	return append([]byte(nil), v...)
}

func (ks *Keystore) SetKey(name string, value []byte) {
	if old, ok := ks.keys[name]; ok {
		clear(old)
	}
	ks.keys[name] = append([]byte(nil), value...)
}

func (ks *Keystore) DropKey(name string) {
	if v, ok := ks.keys[name]; ok {
		clear(v)
		delete(ks.keys, name)
	}
}

func (ks *Keystore) EnsureKey(name string, size int) []byte {
	if v, ok := ks.keys[name]; ok {
		return append([]byte(nil), v...)
	}
	v := random(size)
	ks.keys[name] = v
	return append([]byte(nil), v...)
}

func (ks *Keystore) MatchesPassword(password string) bool {
	s, ok := ks.slot(passwordSlotID)
	if !ok {
		return false
	}
	wk := passwordKey(password, s.Salt, ks.f.KDF)
	defer clear(wk)
	got, err := open(wk, s.Nonce, s.Box, slotAADPrefix+s.ID)
	defer clear(got)
	return err == nil && subtle.ConstantTimeCompare(got, ks.vaultKey) == 1
}

func (ks *Keystore) slot(id string) (Slot, bool) {
	for _, s := range ks.f.Slots {
		if s.ID == id {
			return s, true
		}
	}
	return Slot{}, false
}

func (ks *Keystore) Wipe() {
	clear(ks.vaultKey)
	for k, v := range ks.keys {
		clear(v)
		delete(ks.keys, k)
	}
}

func (ks *Keystore) sealVault() error {
	plain, err := json.Marshal(ks.keys)
	if err != nil {
		return err
	}
	nonce, box := seal(ks.vaultKey, plain, vaultAAD)
	clear(plain)
	ks.f.Vault = sealedVault{Nonce: nonce, Box: box}
	return nil
}

func (ks *Keystore) marshal() ([]byte, error) {
	if err := ks.sealVault(); err != nil {
		return nil, err
	}
	return json.MarshalIndent(ks.f, "", "  ")
}

func (ks *Keystore) Save(path string) error {
	data, err := ks.marshal()
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name)
	if err := tmp.Chmod(privateFileMode); err != nil && runtime.GOOS != "windows" {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(name, path)
}

func Exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

const maxKeystoreFile = 1 << 20

func Load(path string) (*Sealed, error) {
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, fmt.Errorf("keystore %s: not a regular file", path)
	}
	if runtime.GOOS != "windows" && st.Mode().Perm()&0o077 != 0 {
		return nil, ErrOpenMode
	}
	data, err := io.ReadAll(io.LimitReader(f, maxKeystoreFile+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxKeystoreFile {
		return nil, fmt.Errorf("keystore %s: file too large", path)
	}
	s, err := Parse(data)
	if err != nil {
		return nil, fmt.Errorf("keystore %s: %w", path, err)
	}
	return s, nil
}

const (
	maxKDFTime      = 16
	maxKDFMemoryKiB = 512 * 1024
	maxKDFThreads   = 16
)

func Parse(data []byte) (*Sealed, error) {
	var f file
	if err := json.Unmarshal(data, &f); err != nil {
		return nil, err
	}
	if f.Format != Format {
		return nil, fmt.Errorf("unknown format %q", f.Format)
	}
	k := f.KDF
	if k.Alg != "argon2id" || k.Time == 0 || k.MemoryKiB == 0 || k.Threads == 0 || k.Time > maxKDFTime || k.MemoryKiB > maxKDFMemoryKiB || k.Threads > maxKDFThreads {
		return nil, errors.New("bad kdf")
	}
	return &Sealed{f: f}, nil
}

func (s *Sealed) CodesLeft() int {
	ks := Keystore{f: s.f}
	return ks.CodesLeft()
}

func (s *Sealed) withVaultKey(vaultKey []byte) (*Keystore, error) {
	plain, err := open(vaultKey, s.f.Vault.Nonce, s.f.Vault.Box, vaultAAD)
	if err != nil {
		clear(vaultKey)
		return nil, err
	}
	defer clear(plain)
	keys := map[string][]byte{}
	if err := json.Unmarshal(plain, &keys); err != nil {
		clear(vaultKey)
		return nil, err
	}
	f := s.f
	f.Slots = append([]Slot(nil), s.f.Slots...)
	return &Keystore{f: f, vaultKey: vaultKey, keys: keys}, nil
}

func (s *Sealed) UnlockPassword(password string) (*Keystore, error) {
	if len(password) > MaxPassword {
		return nil, ErrWrongSecret
	}
	for _, slot := range s.f.Slots {
		if slot.Kind != kindPassword {
			continue
		}
		wk := passwordKey(password, slot.Salt, s.f.KDF)
		vk, err := open(wk, slot.Nonce, slot.Box, slotAADPrefix+slot.ID)
		clear(wk)
		if err != nil {
			return nil, err
		}
		return s.withVaultKey(vk)
	}
	return nil, ErrWrongSecret
}

func (s *Sealed) UnlockCode(code string) (*Keystore, string, error) {
	if len(NormalizeCode(code)) != codeChars {
		return nil, "", ErrWrongSecret
	}
	for _, slot := range s.f.Slots {
		if slot.Kind != kindRecovery {
			continue
		}
		key, err := codeKey(code, slot.Salt)
		if err != nil {
			return nil, "", err
		}
		vk, err := open(key, slot.Nonce, slot.Box, slotAADPrefix+slot.ID)
		clear(key)
		if err != nil {
			continue
		}
		ks, err := s.withVaultKey(vk)
		if err != nil {
			return nil, "", err
		}
		return ks, slot.ID, nil
	}
	return nil, "", ErrWrongSecret
}

func (ks *Keystore) Sealed() *Sealed {
	if err := ks.sealVault(); err != nil {
		panic(err)
	}
	f := ks.f
	f.Slots = append([]Slot(nil), ks.f.Slots...)
	return &Sealed{f: f}
}

func (ks *Keystore) MatchCode(code string) (string, bool) {
	if len(NormalizeCode(code)) != codeChars {
		return "", false
	}
	for _, slot := range ks.f.Slots {
		if slot.Kind != kindRecovery {
			continue
		}
		key, err := codeKey(code, slot.Salt)
		if err != nil {
			return "", false
		}
		got, err := open(key, slot.Nonce, slot.Box, slotAADPrefix+slot.ID)
		clear(key)
		matched := err == nil && subtle.ConstantTimeCompare(got, ks.vaultKey) == 1
		clear(got)
		if matched {
			return slot.ID, true
		}
	}
	return "", false
}
