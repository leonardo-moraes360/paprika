package keystore

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

var fastKDF = KDF{Alg: "argon2id", Time: 1, MemoryKiB: 64, Threads: 1}

const testPassword = "correct horse battery"

func newStore(t *testing.T) (*Keystore, []string, string) {
	t.Helper()
	ks, codes, err := New(testPassword, fastKDF)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "paprika.db.keys")
	return ks, codes, path
}

func TestNewMakesSixDistinctCodesWithEnoughEntropy(t *testing.T) {
	ks, codes, _ := newStore(t)
	if len(codes) != RecoveryCodes || ks.CodesLeft() != RecoveryCodes {
		t.Fatalf("codes = %d, left = %d", len(codes), ks.CodesLeft())
	}
	seen := map[string]bool{}
	for _, c := range codes {
		parts := strings.Split(c, "-")
		if len(parts) != 4 || len(NormalizeCode(c)) != codeChars {
			t.Fatalf("bad code shape %q", c)
		}
		for _, r := range NormalizeCode(c) {
			if !strings.ContainsRune(codeAlphabet, r) {
				t.Fatalf("code %q has %q outside the alphabet", c, r)
			}
		}
		if seen[c] {
			t.Fatalf("repeated code %q", c)
		}
		seen[c] = true
	}
	if codeChars*5 < 100 {
		t.Fatal("codes must carry at least 100 bits")
	}
}

func TestPasswordRules(t *testing.T) {
	if _, _, err := New("short", fastKDF); !errors.Is(err, ErrShortPassword) {
		t.Fatalf("err = %v", err)
	}
	if _, _, err := New(strings.Repeat("a", MaxPassword+1), fastKDF); !errors.Is(err, ErrLongPassword) {
		t.Fatalf("err = %v", err)
	}
	if err := CheckPassword("ááááááááááá"); !errors.Is(err, ErrShortPassword) {
		t.Fatalf("11 runes must be short, err = %v", err)
	}
	if err := CheckPassword("áááááááááááá"); err != nil {
		t.Fatalf("12 runes must pass, err = %v", err)
	}
}

func TestSaveLoadAndUnlockWithPassword(t *testing.T) {
	ks, _, path := newStore(t)
	dek := ks.EnsureKey("dek", 32)
	if err := ks.Save(path); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" {
		st, _ := os.Stat(path)
		if st.Mode().Perm() != 0o600 {
			t.Fatalf("mode = %v", st.Mode().Perm())
		}
	}
	raw, _ := os.ReadFile(path)
	if bytes.Contains(raw, dek) || strings.Contains(string(raw), testPassword) {
		t.Fatal("secrets leaked into the file")
	}
	sealed, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sealed.UnlockPassword("wrong password here"); !errors.Is(err, ErrWrongSecret) {
		t.Fatalf("err = %v", err)
	}
	opened, err := sealed.UnlockPassword(testPassword)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(opened.Key("dek"), dek) {
		t.Fatal("dek changed across save and load")
	}
}

func TestUnicodeNormalizationMatches(t *testing.T) {
	composed := "café au lait 1234"
	decomposed := "café au lait 1234"
	ks, _, err := New(composed, fastKDF)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ks.Sealed().UnlockPassword(decomposed); err != nil {
		t.Fatalf("NFD form must open an NFC password: %v", err)
	}
}

func TestEachRecoveryCodeUnlocksAndIsForgiving(t *testing.T) {
	ks, codes, _ := newStore(t)
	ks.SetKey("member", []byte("secret member key"))
	sealed := ks.Sealed()
	for i, c := range codes {
		typed := strings.ToLower(strings.ReplaceAll(c, "-", " "))
		opened, id, err := sealed.UnlockCode(typed)
		if err != nil {
			t.Fatalf("code %d: %v", i, err)
		}
		if id == "" || string(opened.Key("member")) != "secret member key" {
			t.Fatalf("code %d opened the wrong vault", i)
		}
	}
	if _, _, err := sealed.UnlockCode("AAAAA-AAAAA-AAAAA-AAAAA"); !errors.Is(err, ErrWrongSecret) {
		t.Fatalf("err = %v", err)
	}
	if _, _, err := sealed.UnlockCode("short"); !errors.Is(err, ErrWrongSecret) {
		t.Fatalf("err = %v", err)
	}
}

func TestSpentCodeStopsWorkingAndPasswordChanges(t *testing.T) {
	ks, codes, path := newStore(t)
	if err := ks.Save(path); err != nil {
		t.Fatal(err)
	}
	sealed, _ := Load(path)
	opened, id, err := sealed.UnlockCode(codes[2])
	if err != nil {
		t.Fatal(err)
	}
	opened.DropSlot(id)
	if err := opened.SetPassword("a brand new password"); err != nil {
		t.Fatal(err)
	}
	if err := opened.Save(path); err != nil {
		t.Fatal(err)
	}
	again, _ := Load(path)
	if again.CodesLeft() != RecoveryCodes-1 {
		t.Fatalf("left = %d", again.CodesLeft())
	}
	if _, _, err := again.UnlockCode(codes[2]); !errors.Is(err, ErrWrongSecret) {
		t.Fatal("a spent code still opens the keystore")
	}
	if _, err := again.UnlockPassword(testPassword); !errors.Is(err, ErrWrongSecret) {
		t.Fatal("the old password still opens the keystore")
	}
	if _, err := again.UnlockPassword("a brand new password"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := again.UnlockCode(codes[0]); err != nil {
		t.Fatal(err)
	}
}

func TestRegenerateCodesRevokesOldOnes(t *testing.T) {
	ks, old, _ := newStore(t)
	fresh, err := ks.RegenerateCodes()
	if err != nil {
		t.Fatal(err)
	}
	sealed := ks.Sealed()
	if _, _, err := sealed.UnlockCode(old[0]); !errors.Is(err, ErrWrongSecret) {
		t.Fatal("old code survived regeneration")
	}
	if _, _, err := sealed.UnlockCode(fresh[5]); err != nil {
		t.Fatal(err)
	}
	if _, err := sealed.UnlockPassword(testPassword); err != nil {
		t.Fatal("regeneration dropped the password slot")
	}
	if _, ok := ks.MatchCode(fresh[1]); !ok {
		t.Fatal("MatchCode missed a fresh code")
	}
	if !ks.MatchesPassword(testPassword) || ks.MatchesPassword("not the password") {
		t.Fatal("MatchesPassword is wrong")
	}
}

func TestLoadRejectsTamperingAndLooseMode(t *testing.T) {
	ks, _, path := newStore(t)
	if err := ks.Save(path); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(path)
	tampered := strings.Replace(string(raw), `"id": "password"`, `"id": "code-9"`, 1)
	if err := os.WriteFile(path, []byte(tampered), 0o600); err != nil {
		t.Fatal(err)
	}
	sealed, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sealed.UnlockPassword(testPassword); !errors.Is(err, ErrWrongSecret) {
		t.Fatal("a renamed slot must not open: the slot id is authenticated")
	}
	if _, err := Load(filepath.Join(t.TempDir(), "missing.keys")); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v", err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(path, 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := Load(path); !errors.Is(err, ErrOpenMode) {
			t.Fatalf("err = %v", err)
		}
	}
	bad := filepath.Join(t.TempDir(), "bad.keys")
	_ = os.WriteFile(bad, []byte(`{"format":"other/9"}`), 0o600)
	if _, err := Load(bad); err == nil {
		t.Fatal("unknown format accepted")
	}
}

func TestWipeClearsKeys(t *testing.T) {
	ks, _, _ := newStore(t)
	ks.SetKey("dek", []byte{1, 2, 3})
	ks.SetKey("gone", []byte{4})
	ks.DropKey("gone")
	ks.DropKey("never there")
	if ks.Key("gone") != nil || ks.Key("dek") == nil {
		t.Fatal("DropKey dropped the wrong key")
	}
	ks.Wipe()
	if ks.Key("dek") != nil {
		t.Fatal("key survived Wipe")
	}
}

func TestDefaultKDFCost(t *testing.T) {
	if testing.Short() {
		t.Skip("measures Argon2id")
	}
	start := time.Now()
	passwordKey(testPassword, random(saltLen), DefaultKDF)
	if d := time.Since(start); d > 5*time.Second {
		t.Fatalf("default Argon2id took %v", d)
	}
}

func BenchmarkArgon2id(b *testing.B) {
	for _, k := range []KDF{
		{Alg: "argon2id", Time: 2, MemoryKiB: 19 * 1024, Threads: 1},
		{Alg: "argon2id", Time: 3, MemoryKiB: 64 * 1024, Threads: 1},
		{Alg: "argon2id", Time: 3, MemoryKiB: 64 * 1024, Threads: 4},
		{Alg: "argon2id", Time: 4, MemoryKiB: 128 * 1024, Threads: 4},
	} {
		b.Run(fmt.Sprintf("t-%d-m-%d-p-%d", k.Time, k.MemoryKiB/1024, k.Threads), func(b *testing.B) {
			salt := random(saltLen)
			for b.Loop() {
				passwordKey(testPassword, salt, k)
			}
		})
	}
}
