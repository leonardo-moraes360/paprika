package keystore

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestKeyFileOpensTheKeystoreAndSurvivesAPasswordChange(t *testing.T) {
	ks, _, path := newStore(t)
	ks.SetKey("db", bytes.Repeat([]byte{7}, 32))
	if err := ks.Save(path); err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(t.TempDir(), "paprika.key")
	if err := ks.WriteKeyFile(keyPath); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" {
		st, _ := os.Stat(keyPath)
		if st.Mode().Perm() != 0o600 {
			t.Fatalf("mode = %v", st.Mode().Perm())
		}
	}
	if err := ks.WriteKeyFile(keyPath); err == nil {
		t.Fatal("an existing key file was overwritten")
	}
	if err := ks.SetPassword("a brand new password"); err != nil {
		t.Fatal(err)
	}
	if err := ks.Save(path); err != nil {
		t.Fatal(err)
	}
	key, err := ReadKeyFile(keyPath)
	if err != nil {
		t.Fatal(err)
	}
	sealed, _ := Load(path)
	opened, err := sealed.UnlockKeyFile(key)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(opened.Key("db"), bytes.Repeat([]byte{7}, 32)) {
		t.Fatal("the key file opened a different vault")
	}
	opened.Wipe()
	if _, err := sealed.UnlockKeyFile(key); err != nil {
		t.Fatal("wiping an opened keystore cleared the caller's key")
	}
}

func TestKeyFileForAnotherKeystoreIsRefused(t *testing.T) {
	ks, _, _ := newStore(t)
	other, _, path := newStore(t)
	if err := other.Save(path); err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(t.TempDir(), "paprika.key")
	if err := ks.WriteKeyFile(keyPath); err != nil {
		t.Fatal(err)
	}
	key, err := ReadKeyFile(keyPath)
	if err != nil {
		t.Fatal(err)
	}
	sealed, _ := Load(path)
	if _, err := sealed.UnlockKeyFile(key); !errors.Is(err, ErrWrongKeyFile) {
		t.Fatalf("err = %v", err)
	}
	if _, err := sealed.UnlockKeyFile(key[:16]); !errors.Is(err, ErrWrongKeyFile) {
		t.Fatalf("short key err = %v", err)
	}
}

func TestReadKeyFileRejectsLooseModeAndJunk(t *testing.T) {
	dir := t.TempDir()
	ks, _, _ := newStore(t)
	good := filepath.Join(dir, "good.key")
	if err := ks.WriteKeyFile(good); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" {
		loose := filepath.Join(dir, "loose.key")
		data, _ := os.ReadFile(good)
		if err := os.WriteFile(loose, data, 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := ReadKeyFile(loose); !errors.Is(err, ErrKeyFileMode) {
			t.Fatalf("loose err = %v", err)
		}
	}
	cases := map[string]string{
		"format": "something-else/1\nAAAA\n",
		"short":  KeyFileFormat + "\nAAAA\n",
		"base64": KeyFileFormat + "\n" + strings.Repeat("!", 43) + "\n",
		"extra":  KeyFileFormat + "\nAAAA\nAAAA\n",
		"big":    strings.Repeat("A", maxKeyFileSize+1),
	}
	for name, body := range cases {
		path := filepath.Join(dir, name+".key")
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := ReadKeyFile(path); err == nil {
			t.Fatalf("%s: accepted", name)
		}
	}
	if _, err := ReadKeyFile(dir); err == nil {
		t.Fatal("a directory was accepted")
	}
}
