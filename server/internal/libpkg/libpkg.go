// Package libpkg reads and writes paprika-lib/1, the signed package of one published library version (ADR 0020,
// section 1): a deterministic zip with manifest.json, its ed25519 signature and the parts the manifest hashes.
package libpkg

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"time"

	"lukechampine.com/blake3"
)

const (
	Format       = "paprika-lib/1"
	Ext          = ".paprika-lib"
	MaxPackage   = 64 << 20
	MaxPart      = 128 << 20
	MaxManifest  = 64 << 10
	ManifestName = "manifest.json"
	SigName      = "signature"
	SnapshotName = "snapshot.json"
	SummaryName  = "summary.json"
	keyPrefix    = "ed25519:"
	hashPrefix   = "blake3:"
)

var (
	ErrNotPackage   = errors.New("not a " + Format + " package")
	ErrTooLarge     = fmt.Errorf("package is larger than %d MiB", MaxPackage>>20)
	ErrBadSignature = errors.New("package signature does not verify: it was changed after it was signed, or it is not from this publisher")
	ErrHash         = errors.New("a part of the package does not match its hash in the manifest")

	zipEpoch  = time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC)
	parts     = []string{SnapshotName, SummaryName}
	spdxRe    = regexp.MustCompile(`^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$`)
	libraryRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
)

type Library struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

type Manifest struct {
	Format      string            `json:"format"`
	Library     Library           `json:"library"`
	Version     int64             `json:"version"`
	Notes       string            `json:"notes"`
	CreatedAt   int64             `json:"createdAt"`
	Fingerprint string            `json:"fingerprint"`
	License     string            `json:"license,omitempty"`
	Author      string            `json:"author,omitempty"`
	Publisher   string            `json:"publisher"`
	Parts       map[string]string `json:"parts"`
}

type Package struct {
	Manifest  Manifest
	Snapshot  []byte
	Summary   []byte
	Publisher ed25519.PublicKey
}

func PublisherID(pub ed25519.PublicKey) string {
	return keyPrefix + base64.RawURLEncoding.EncodeToString(pub)
}

func KeyFingerprint(pub ed25519.PublicKey) string {
	sum := blake3.Sum256(pub)
	return hex.EncodeToString(sum[:8])
}

func parsePublisher(s string) (ed25519.PublicKey, error) {
	raw, ok := strings.CutPrefix(s, keyPrefix)
	if !ok {
		return nil, fmt.Errorf("publisher %q is not an %s key", s, strings.TrimSuffix(keyPrefix, ":"))
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || len(b) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("publisher key is not a valid ed25519 public key")
	}
	return ed25519.PublicKey(b), nil
}

func encodeSig(sig []byte) string { return base64.StdEncoding.EncodeToString(sig) + "\n" }

func partHash(b []byte) string {
	sum := blake3.Sum256(b)
	return hashPrefix + hex.EncodeToString(sum[:])
}

func (m Manifest) check() error {
	switch {
	case m.Format != Format:
		return fmt.Errorf("format %q, want %q", m.Format, Format)
	case !libraryRe.MatchString(m.Library.ID):
		return fmt.Errorf("library id %q is not valid", m.Library.ID)
	case strings.TrimSpace(m.Library.Name) == "":
		return errors.New("library name is empty")
	case len(m.Library.Name) > 200 || len(m.Library.Description) > 4000 || len(m.Notes) > 20000 || len(m.Author) > 200:
		return errors.New("a text field of the manifest is too long")
	case m.Version <= 0:
		return fmt.Errorf("version %d is not positive", m.Version)
	case m.Fingerprint == "":
		return errors.New("version fingerprint is empty")
	case m.License != "" && !spdxRe.MatchString(m.License):
		return fmt.Errorf("license %q is not an SPDX expression", m.License)
	}
	return nil
}

func Build(m Manifest, snapshot, summary []byte, key ed25519.PrivateKey) ([]byte, error) {
	m.Format = Format
	m.Publisher = PublisherID(key.Public().(ed25519.PublicKey))
	content := map[string][]byte{SnapshotName: snapshot, SummaryName: summary}
	m.Parts = map[string]string{}
	for _, name := range parts {
		m.Parts[name] = partHash(content[name])
	}
	if err := m.check(); err != nil {
		return nil, err
	}
	manifest, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return nil, err
	}
	sig := encodeSig(ed25519.Sign(key, manifest))
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	write := func(name string, b []byte) error {
		w, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: zipEpoch})
		if err != nil {
			return err
		}
		_, err = w.Write(b)
		return err
	}
	if err := write(ManifestName, manifest); err != nil {
		return nil, err
	}
	if err := write(SigName, []byte(sig)); err != nil {
		return nil, err
	}
	for _, name := range parts {
		if err := write(name, content[name]); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	if buf.Len() > MaxPackage {
		return nil, ErrTooLarge
	}
	return buf.Bytes(), nil
}

func Open(raw []byte) (*Package, error) {
	if len(raw) > MaxPackage {
		return nil, ErrTooLarge
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNotPackage, err)
	}
	files := map[string][]byte{}
	allowed := append([]string{ManifestName, SigName}, parts...)
	for _, f := range zr.File {
		if !slices.Contains(allowed, f.Name) {
			return nil, fmt.Errorf("%w: unexpected entry %q", ErrNotPackage, f.Name)
		}
		if _, dup := files[f.Name]; dup {
			return nil, fmt.Errorf("%w: entry %q appears twice", ErrNotPackage, f.Name)
		}
		limit := int64(MaxPart)
		if f.Name == ManifestName || f.Name == SigName {
			limit = MaxManifest
		}
		b, err := readLimited(f, limit)
		if err != nil {
			return nil, err
		}
		files[f.Name] = b
	}
	manifest, ok := files[ManifestName]
	if !ok {
		return nil, fmt.Errorf("%w: no %s", ErrNotPackage, ManifestName)
	}
	var m Manifest
	dec := json.NewDecoder(bytes.NewReader(manifest))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return nil, fmt.Errorf("%w: %s: %v", ErrNotPackage, ManifestName, err)
	}
	if err := m.check(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNotPackage, err)
	}
	pub, err := parsePublisher(m.Publisher)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNotPackage, err)
	}
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(files[SigName])))
	if err != nil || !ed25519.Verify(pub, manifest, sig) {
		return nil, ErrBadSignature
	}
	if len(m.Parts) != len(parts) {
		return nil, fmt.Errorf("%w: manifest lists %d parts, want %d", ErrNotPackage, len(m.Parts), len(parts))
	}
	for _, name := range parts {
		b, ok := files[name]
		want := m.Parts[name]
		if !ok || want == "" {
			return nil, fmt.Errorf("%w: missing %s", ErrNotPackage, name)
		}
		if subtle.ConstantTimeCompare([]byte(partHash(b)), []byte(want)) != 1 {
			return nil, fmt.Errorf("%w (%s)", ErrHash, name)
		}
	}
	return &Package{Manifest: m, Snapshot: files[SnapshotName], Summary: files[SummaryName], Publisher: pub}, nil
}

func readLimited(f *zip.File, limit int64) ([]byte, error) {
	if f.UncompressedSize64 > uint64(limit) {
		return nil, fmt.Errorf("%w: %s is larger than %d bytes", ErrTooLarge, f.Name, limit)
	}
	rc, err := f.Open()
	if err != nil {
		return nil, fmt.Errorf("%w: %s: %v", ErrNotPackage, f.Name, err)
	}
	defer rc.Close()
	b, err := io.ReadAll(io.LimitReader(rc, limit+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %s: %v", ErrNotPackage, f.Name, err)
	}
	if int64(len(b)) > limit {
		return nil, fmt.Errorf("%w: %s is larger than %d bytes", ErrTooLarge, f.Name, limit)
	}
	return b, nil
}
