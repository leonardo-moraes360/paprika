package libpkg

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func testKey(t *testing.T) ed25519.PrivateKey {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return priv
}

func testManifest() Manifest {
	return Manifest{
		Library:     Library{ID: "lib_1", Name: "Marca", Description: "Botões"},
		Version:     3,
		Notes:       "cores novas",
		CreatedAt:   1764979200000,
		Fingerprint: "abc123",
		License:     "MIT OR Apache-2.0",
		Author:      "Leo",
	}
}

func build(t *testing.T, key ed25519.PrivateKey) []byte {
	t.Helper()
	raw, err := Build(testManifest(), []byte(`{"id":"lib_1"}`), []byte(`{"added":[]}`), key)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

// rewrite copies a package entry by entry, letting edit change (or drop, with nil) each entry.
func rewrite(t *testing.T, raw []byte, edit func(name string, b []byte) []byte, extra ...string) []byte {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, f := range zr.File {
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		rc.Close()
		if b = edit(f.Name, b); b == nil {
			continue
		}
		w, _ := zw.Create(f.Name)
		_, _ = w.Write(b)
	}
	for _, name := range extra {
		w, _ := zw.Create(name)
		_, _ = w.Write([]byte("x"))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestRoundTrip(t *testing.T) {
	key := testKey(t)
	raw := build(t, key)
	p, err := Open(raw)
	if err != nil {
		t.Fatal(err)
	}
	if p.Manifest.Library.Name != "Marca" || p.Manifest.Version != 3 || string(p.Snapshot) != `{"id":"lib_1"}` || string(p.Summary) != `{"added":[]}` {
		t.Fatalf("round trip lost data: %+v", p.Manifest)
	}
	if !p.Publisher.Equal(key.Public()) || p.Manifest.Publisher != PublisherID(key.Public().(ed25519.PublicKey)) {
		t.Fatal("publisher is the signing key")
	}
	if !strings.HasPrefix(p.Manifest.Parts[SnapshotName], "blake3:") || len(p.Manifest.Parts) != 2 {
		t.Fatalf("parts: %v", p.Manifest.Parts)
	}
	if again := build(t, key); !bytes.Equal(raw, again) {
		t.Fatal("the same version and key build the same bytes")
	}
	if len(KeyFingerprint(p.Publisher)) != 16 {
		t.Fatal("fingerprint is 8 bytes in hex")
	}
}

func TestOpenRefusesTampering(t *testing.T) {
	key := testKey(t)
	raw := build(t, key)
	cases := map[string]struct {
		pkg  []byte
		want error
	}{
		"manifest changed": {rewrite(t, raw, func(n string, b []byte) []byte {
			if n == ManifestName {
				return bytes.Replace(b, []byte(`"Marca"`), []byte(`"Marka"`), 1)
			}
			return b
		}), ErrBadSignature},
		"snapshot changed": {rewrite(t, raw, func(n string, b []byte) []byte {
			if n == SnapshotName {
				return []byte(`{"id":"lib_2"}`)
			}
			return b
		}), ErrHash},
		"summary dropped": {rewrite(t, raw, func(n string, b []byte) []byte {
			if n == SummaryName {
				return nil
			}
			return b
		}), ErrNotPackage},
		"signature dropped": {rewrite(t, raw, func(n string, b []byte) []byte {
			if n == SigName {
				return nil
			}
			return b
		}), ErrBadSignature},
		"extra entry":   {rewrite(t, raw, func(_ string, b []byte) []byte { return b }, "../evil.sh"), ErrNotPackage},
		"twice":         {rewrite(t, raw, func(_ string, b []byte) []byte { return b }, SnapshotName), ErrNotPackage},
		"not a zip":     {[]byte("hello"), ErrNotPackage},
		"too large":     {make([]byte, MaxPackage+1), ErrTooLarge},
		"other signer":  {resign(t, raw, testKey(t)), ErrBadSignature},
		"unknown field": {rewriteManifest(t, raw, key, `"format"`, `"extra":1,"format"`), ErrNotPackage},
	}
	for name, c := range cases {
		if _, err := Open(c.pkg); !errors.Is(err, c.want) {
			t.Errorf("%s: got %v, want %v", name, err, c.want)
		}
	}
}

// resign swaps the signature for one by another key while the manifest still names the first.
func resign(t *testing.T, raw []byte, other ed25519.PrivateKey) []byte {
	return rewrite(t, raw, func(n string, b []byte) []byte {
		if n != SigName {
			return b
		}
		m := readEntry(t, raw, ManifestName)
		return []byte(encodeSig(ed25519.Sign(other, m)))
	})
}

// rewriteManifest edits the manifest and signs it again with the right key, so only the content check can refuse it.
func rewriteManifest(t *testing.T, raw []byte, key ed25519.PrivateKey, old, repl string) []byte {
	m := bytes.Replace(readEntry(t, raw, ManifestName), []byte(old), []byte(repl), 1)
	return rewrite(t, raw, func(n string, b []byte) []byte {
		switch n {
		case ManifestName:
			return m
		case SigName:
			return []byte(encodeSig(ed25519.Sign(key, m)))
		}
		return b
	})
}

func readEntry(t *testing.T, raw []byte, name string) []byte {
	t.Helper()
	zr, _ := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	for _, f := range zr.File {
		if f.Name == name {
			rc, _ := f.Open()
			defer rc.Close()
			b, _ := io.ReadAll(rc)
			return b
		}
	}
	t.Fatalf("no %s", name)
	return nil
}

func TestManifestChecks(t *testing.T) {
	key := testKey(t)
	for name, edit := range map[string]func(*Manifest){
		"license":     func(m *Manifest) { m.License = "MIT; rm -rf" },
		"library id":  func(m *Manifest) { m.Library.ID = "../x" },
		"empty name":  func(m *Manifest) { m.Library.Name = " " },
		"version":     func(m *Manifest) { m.Version = 0 },
		"fingerprint": func(m *Manifest) { m.Fingerprint = "" },
		"long notes":  func(m *Manifest) { m.Notes = strings.Repeat("a", 20001) },
	} {
		m := testManifest()
		edit(&m)
		if _, err := Build(m, []byte("{}"), []byte("{}"), key); err == nil {
			t.Errorf("%s: Build accepted a bad manifest", name)
		}
	}
	m := testManifest()
	m.License = ""
	if _, err := Build(m, []byte("{}"), []byte("{}"), key); err != nil {
		t.Fatalf("license is optional: %v", err)
	}
}

func TestOpenCapsAPart(t *testing.T) {
	key := testKey(t)
	big := bytes.Repeat([]byte(" "), MaxPart+1)
	raw, err := Build(testManifest(), big, []byte("{}"), key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Open(raw); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("a part over the cap is refused even when it compresses well: %v", err)
	}
}

func TestPublisherKeyFile(t *testing.T) {
	p := filepath.Join(t.TempDir(), "x.db"+KeySuffix)
	key, created, err := LoadOrCreateKey(p)
	if err != nil || !created {
		t.Fatalf("first use makes the key: %v %v", created, err)
	}
	info, _ := os.Stat(p)
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", info.Mode().Perm())
	}
	again, created, err := LoadOrCreateKey(p)
	if err != nil || created || !again.Equal(key) {
		t.Fatalf("second use reads the same key: %v %v", created, err)
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(p, 0o644)
		if _, err := LoadKey(p); !errors.Is(err, ErrKeyMode) {
			t.Fatalf("a key others can read is refused: %v", err)
		}
		_ = os.Chmod(p, 0o600)
	}
	_ = os.WriteFile(p, []byte("nope"), 0o600)
	if _, err := LoadKey(p); err == nil {
		t.Fatal("garbage is not a key")
	}
}
