package backup

import (
	"archive/tar"
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"

	"filippo.io/age"

	"github.com/paprikaoss/paprika/server/internal/libpkg"
	"github.com/paprikaoss/paprika/server/internal/sqlitedriver"
)

const (
	Format        = "paprika-backup/1"
	Ext           = ".paprika-backup"
	KeySuffix     = ".backup-key"
	PubSuffix     = ".backup-pub"
	VaultKey      = "backup"
	manifestName  = "manifest.json"
	dbName        = "paprika.db"
	keysName      = "paprika.db.keys"
	publisherName = "paprika.db" + libpkg.KeySuffix
	teamPrefix    = "team/"
	nameLayout    = "20060102T150405Z"
	maxHeader     = 64 * 1024
	privateMode   = 0o600
)

var (
	ErrOpenMode  = errors.New("a chave de backup pode ser lida por outros usuários: rode chmod 600 nela")
	ErrNotBackup = errors.New("o arquivo não é um backup do Paprika")
	ErrExists    = errors.New("o destino já existe")
	archiveName  = regexp.MustCompile(`^paprika-(\d{8}T\d{6}Z)` + regexp.QuoteMeta(Ext) + `$`)
)

type Entry struct {
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	Mode   uint32 `json:"mode"`
	SHA256 string `json:"sha256"`
}

type Manifest struct {
	Format    string    `json:"format"`
	CreatedAt time.Time `json:"createdAt"`
	Version   string    `json:"version"`
	Files     []Entry   `json:"files"`
}

type Header struct {
	Format    string    `json:"format"`
	CreatedAt time.Time `json:"createdAt"`
	Recipient string    `json:"recipient"`
	Keystore  []byte    `json:"keystore,omitempty"`
}

type Source struct {
	DB        string
	Key       []byte
	Keys      string
	Publisher string
	TeamDir   string
	Version   string
}

var publisherSuffixes = []string{"", libpkg.RotationsSuffix, libpkg.PrevSuffix}

type Result struct {
	Path     string
	Size     int64
	Manifest Manifest
}

func KeyPath(db string) string { return db + KeySuffix }

func PubPath(db string) string { return db + PubSuffix }

type KeyVault interface {
	Key(name string) []byte
	SetKeys(set map[string][]byte, drop ...string) error
}

type VaultResult struct {
	Identity *age.HybridIdentity
	Created  bool
	Imported bool
}

func EnsureVaultIdentity(v KeyVault, legacy, pub string) (VaultResult, error) {
	var res VaultResult
	if raw := v.Key(VaultKey); len(raw) > 0 {
		id, err := ParseIdentity(raw)
		clear(raw)
		if err != nil {
			return res, fmt.Errorf("chave de backup no chaveiro: %w", err)
		}
		res.Identity = id
	} else {
		id, err := LoadIdentity(legacy)
		switch {
		case err == nil:
			res.Identity, res.Imported = id, true
		case errors.Is(err, fs.ErrNotExist):
			if id, err = age.GenerateHybridIdentity(); err != nil {
				return res, err
			}
			res.Identity, res.Created = id, true
		default:
			return res, fmt.Errorf("chave de backup %s: %w", legacy, err)
		}
		rawID := []byte(res.Identity.String())
		err = v.SetKeys(map[string][]byte{VaultKey: rawID})
		clear(rawID)
		if err != nil {
			return res, err
		}
	}
	return res, WriteRecipient(pub, res.Identity.Recipient())
}

func WriteRecipient(p string, r *age.HybridRecipient) error {
	want := r.String() + "\n"
	if got, err := os.ReadFile(p); err == nil && string(got) == want {
		return nil
	}
	tmp := p + ".partial"
	os.Remove(tmp)
	if err := writeNew(tmp, 0o644, func(w io.Writer) error {
		_, err := io.WriteString(w, want)
		return err
	}); err != nil {
		return err
	}
	if err := os.Rename(tmp, p); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

func LoadRecipient(p string) (*age.HybridRecipient, error) {
	raw, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	return age.ParseHybridRecipient(strings.TrimSpace(string(raw)))
}

func Inspect(archive string) (Header, error) {
	in, err := os.Open(archive)
	if err != nil {
		return Header{}, err
	}
	defer in.Close()
	return ReadHeader(bufio.NewReader(in))
}

func TeamDir(db string) string { return strings.TrimSuffix(db, filepath.Ext(db)) + ".team" }

func ArchiveName(at time.Time) string { return "paprika-" + at.UTC().Format(nameLayout) + Ext }

func LoadIdentity(p string) (*age.HybridIdentity, error) {
	f, err := os.Open(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s: não é um arquivo regular", p)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return nil, ErrOpenMode
	}
	raw, err := io.ReadAll(io.LimitReader(f, maxHeader))
	if err != nil {
		return nil, err
	}
	defer clear(raw)
	id, err := ParseIdentity(raw)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", p, err)
	}
	return id, nil
}

func ParseIdentity(raw []byte) (*age.HybridIdentity, error) {
	for line := range strings.SplitSeq(string(raw), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		return age.ParseHybridIdentity(line)
	}
	return nil, errors.New("nenhuma chave age encontrada")
}

func LoadOrCreateIdentity(p string) (*age.HybridIdentity, bool, error) {
	id, err := LoadIdentity(p)
	if err == nil {
		return id, false, nil
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return nil, false, err
	}
	id, err = age.GenerateHybridIdentity()
	if err != nil {
		return nil, false, err
	}
	body := fmt.Sprintf("# Chave de backup do Paprika (%s). Sem ela os backups não abrem: guarde uma cópia fora deste computador.\n# public key: %s\n%s\n", Format, id.Recipient(), id)
	if err := writeNew(p, privateMode, func(w io.Writer) error {
		_, err := io.WriteString(w, body)
		return err
	}); err != nil {
		return nil, false, err
	}
	return id, true, nil
}

func Create(ctx context.Context, src Source, recipient *age.HybridRecipient, dir string, now time.Time) (Result, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Result{}, err
	}
	stage, err := os.MkdirTemp(filepath.Dir(src.DB), ".paprika-backup-")
	if err != nil {
		return Result{}, err
	}
	defer os.RemoveAll(stage)
	files, err := snapshot(ctx, src, stage)
	if err != nil {
		return Result{}, err
	}
	m := Manifest{Format: Format, CreatedAt: now.UTC().Truncate(time.Second), Version: src.Version}
	for _, f := range files {
		e, err := describe(f.name, f.path)
		if err != nil {
			return Result{}, err
		}
		m.Files = append(m.Files, e)
	}
	final, err := freeName(dir, now)
	if err != nil {
		return Result{}, err
	}
	partial := final + ".partial"
	out, err := os.OpenFile(partial, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, privateMode)
	if err != nil {
		return Result{}, err
	}
	var sealed []byte
	if src.Keys != "" {
		if raw, err := os.ReadFile(src.Keys); err == nil {
			sealed = raw
		}
	}
	werr := write(out, m, files, recipient, sealed)
	if werr == nil {
		werr = out.Sync()
	}
	if cerr := out.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		os.Remove(partial)
		return Result{}, werr
	}
	if err := os.Rename(partial, final); err != nil {
		os.Remove(partial)
		return Result{}, err
	}
	info, err := os.Stat(final)
	if err != nil {
		return Result{}, err
	}
	return Result{Path: final, Size: info.Size(), Manifest: m}, nil
}

func freeName(dir string, now time.Time) (string, error) {
	for i := range 60 {
		p := filepath.Join(dir, ArchiveName(now.Add(time.Duration(i)*time.Second)))
		if _, err := os.Lstat(p); errors.Is(err, fs.ErrNotExist) {
			return p, nil
		}
	}
	return "", fmt.Errorf("%w: %s", ErrExists, filepath.Join(dir, ArchiveName(now)))
}

type staged struct{ name, path string }

func snapshot(ctx context.Context, src Source, stage string) ([]staged, error) {
	if _, err := os.Stat(src.DB); err != nil {
		return nil, fmt.Errorf("banco %s: %w", src.DB, err)
	}
	dbCopy := filepath.Join(stage, dbName)
	if err := vacuumInto(ctx, src.DB, dbCopy, src.Key); err != nil {
		return nil, err
	}
	files := []staged{{dbName, dbCopy}}
	if src.Keys != "" {
		if _, err := os.Stat(src.Keys); err == nil {
			dst := filepath.Join(stage, keysName)
			if err := copyFile(src.Keys, dst, privateMode); err != nil {
				return nil, err
			}
			files = append(files, staged{keysName, dst})
		}
	}
	for _, suffix := range publisherSuffixes {
		if src.Publisher == "" {
			break
		}
		if _, err := os.Stat(src.Publisher + suffix); err != nil {
			continue
		}
		dst := filepath.Join(stage, publisherName+suffix)
		if err := copyFile(src.Publisher+suffix, dst, privateMode); err != nil {
			return nil, err
		}
		files = append(files, staged{publisherName + suffix, dst})
	}
	if src.TeamDir == "" {
		return files, nil
	}
	if info, err := os.Stat(src.TeamDir); err != nil || !info.IsDir() {
		return files, nil //nolint:nilerr // team dir is optional
	}
	var team []staged
	err := filepath.WalkDir(src.TeamDir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(src.TeamDir, p)
		if err != nil {
			return err
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		dst := filepath.Join(stage, "team", rel)
		if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
			return err
		}
		if err := copyFile(p, dst, info.Mode().Perm()); err != nil {
			return err
		}
		team = append(team, staged{teamPrefix + filepath.ToSlash(rel), dst})
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("pasta do time %s: %w", src.TeamDir, err)
	}
	sort.Slice(team, func(i, j int) bool { return team[i].name < team[j].name })
	return append(files, team...), nil
}

func vacuumInto(ctx context.Context, db, dst string, key []byte) error {
	conn, err := sql.Open("sqlite3", sqlitedriver.URI(db, key, "mode=ro", "_pragma=busy_timeout(5000)"))
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetMaxOpenConns(1)
	if _, err := conn.ExecContext(ctx, `VACUUM INTO ?`, sqlitedriver.URI(dst, key)); err != nil {
		return fmt.Errorf("cópia do banco (VACUUM INTO): %w", err)
	}
	return nil
}

func copyFile(src, dst string, mode fs.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	return writeNew(dst, mode, func(w io.Writer) error {
		_, err := io.Copy(w, in)
		return err
	})
}

func writeNew(p string, mode fs.FileMode, fill func(io.Writer) error) error {
	f, err := os.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	err = fill(f)
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(p)
	}
	return err
}

func describe(name, p string) (Entry, error) {
	f, err := os.Open(p)
	if err != nil {
		return Entry{}, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return Entry{}, err
	}
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return Entry{}, err
	}
	return Entry{Name: name, Size: n, Mode: uint32(info.Mode().Perm()), SHA256: hex.EncodeToString(h.Sum(nil))}, nil
}

func write(out io.Writer, m Manifest, files []staged, recipient *age.HybridRecipient, sealed []byte) error {
	h, err := json.Marshal(Header{Format: Format, CreatedAt: m.CreatedAt, Recipient: recipient.String(), Keystore: sealed})
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(out, "%s\n%s\n", Format, h); err != nil {
		return err
	}
	enc, err := age.Encrypt(out, recipient)
	if err != nil {
		return err
	}
	gz := gzip.NewWriter(enc)
	tw := tar.NewWriter(gz)
	manifest, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	if err := tw.WriteHeader(&tar.Header{Name: manifestName, Mode: privateMode, Size: int64(len(manifest)), ModTime: m.CreatedAt, Typeflag: tar.TypeReg}); err != nil {
		return err
	}
	if _, err := tw.Write(manifest); err != nil {
		return err
	}
	for i, f := range files {
		e := m.Files[i]
		if err := tw.WriteHeader(&tar.Header{Name: e.Name, Mode: int64(e.Mode), Size: e.Size, ModTime: m.CreatedAt, Typeflag: tar.TypeReg}); err != nil {
			return err
		}
		in, err := os.Open(f.path)
		if err != nil {
			return err
		}
		_, err = io.CopyN(tw, in, e.Size)
		in.Close()
		if err != nil {
			return err
		}
	}
	if err := tw.Close(); err != nil {
		return err
	}
	if err := gz.Close(); err != nil {
		return err
	}
	return enc.Close()
}

func ReadHeader(r *bufio.Reader) (Header, error) {
	line, err := readLine(r)
	if err != nil || line != Format {
		if err == nil && strings.HasPrefix(line, "paprika-backup/") {
			return Header{}, fmt.Errorf("formato %q ainda não é suportado por esta versão", line)
		}
		return Header{}, ErrNotBackup
	}
	raw, err := readLine(r)
	if err != nil {
		return Header{}, ErrNotBackup
	}
	var h Header
	if err := json.Unmarshal([]byte(raw), &h); err != nil || h.Format != Format {
		return Header{}, ErrNotBackup
	}
	return h, nil
}

func readLine(r *bufio.Reader) (string, error) {
	var b bytes.Buffer
	for b.Len() <= maxHeader {
		c, err := r.ReadByte()
		if err != nil {
			return "", err
		}
		if c == '\n' {
			return b.String(), nil
		}
		b.WriteByte(c)
	}
	return "", ErrNotBackup
}

type Target struct {
	DB        string
	Key       []byte
	Keys      string
	Publisher string
	TeamDir   string
}

func Restore(archive string, id *age.HybridIdentity, dst Target) (Manifest, error) {
	targets := []string{dst.DB, dst.DB + "-wal", dst.Keys, dst.TeamDir}
	if dst.Publisher != "" {
		for _, suffix := range publisherSuffixes {
			targets = append(targets, dst.Publisher+suffix)
		}
	}
	for _, p := range targets {
		if p == "" {
			continue
		}
		if _, err := os.Lstat(p); err == nil {
			return Manifest{}, fmt.Errorf("%w: %s (mova ou apague antes de restaurar)", ErrExists, p)
		}
	}
	in, err := os.Open(archive)
	if err != nil {
		return Manifest{}, err
	}
	defer in.Close()
	r := bufio.NewReader(in)
	if _, err := ReadHeader(r); err != nil {
		return Manifest{}, err
	}
	dec, err := age.Decrypt(r, id)
	if err != nil {
		return Manifest{}, fmt.Errorf("a chave não abre este backup: %w", err)
	}
	gz, err := gzip.NewReader(dec)
	if err != nil {
		return Manifest{}, fmt.Errorf("backup corrompido: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(dst.DB), 0o750); err != nil {
		return Manifest{}, err
	}
	stage, err := os.MkdirTemp(filepath.Dir(dst.DB), ".paprika-restore-")
	if err != nil {
		return Manifest{}, err
	}
	defer os.RemoveAll(stage)
	m, err := extract(tar.NewReader(gz), stage)
	if err != nil {
		return Manifest{}, err
	}
	if err := checkDB(filepath.Join(stage, dbName), dst.Key); err != nil {
		return Manifest{}, err
	}
	return m, place(stage, m, dst)
}

func extract(tr *tar.Reader, stage string) (Manifest, error) {
	hdr, err := tr.Next()
	if err != nil || hdr.Name != manifestName || hdr.Size > maxHeader*16 {
		return Manifest{}, fmt.Errorf("backup corrompido: falta o %s", manifestName)
	}
	var m Manifest
	if err := json.NewDecoder(io.LimitReader(tr, hdr.Size)).Decode(&m); err != nil || m.Format != Format {
		return Manifest{}, fmt.Errorf("backup corrompido: %s inválido", manifestName)
	}
	want := map[string]Entry{}
	for _, e := range m.Files {
		if !validName(e.Name) {
			return Manifest{}, fmt.Errorf("backup corrompido: caminho inválido %q", e.Name)
		}
		want[e.Name] = e
	}
	if _, ok := want[dbName]; !ok {
		return Manifest{}, errors.New("backup corrompido: falta o banco")
	}
	seen := map[string]bool{}
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return Manifest{}, fmt.Errorf("backup corrompido: %w", err)
		}
		e, ok := want[hdr.Name]
		if !ok || seen[hdr.Name] || hdr.Typeflag != tar.TypeReg || hdr.Size != e.Size {
			return Manifest{}, fmt.Errorf("backup corrompido: entrada inesperada %q", hdr.Name)
		}
		seen[hdr.Name] = true
		p, err := inside(stage, e.Name)
		if err != nil {
			return Manifest{}, err
		}
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			return Manifest{}, err
		}
		out, err := os.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, fs.FileMode(e.Mode&0o700)|0o600)
		if err != nil {
			return Manifest{}, err
		}
		h := sha256.New()
		_, err = io.CopyN(io.MultiWriter(out, h), tr, e.Size)
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return Manifest{}, fmt.Errorf("backup corrompido: %s: %w", hdr.Name, err)
		}
		if hex.EncodeToString(h.Sum(nil)) != e.SHA256 {
			return Manifest{}, fmt.Errorf("backup corrompido: %s não confere com o manifesto", hdr.Name)
		}
	}
	for name := range want {
		if !seen[name] {
			return Manifest{}, fmt.Errorf("backup corrompido: falta %s", name)
		}
	}
	return m, nil
}

func inside(root, name string) (string, error) {
	rel := filepath.FromSlash(name)
	if !filepath.IsLocal(rel) {
		return "", fmt.Errorf("backup corrompido: caminho inválido %q", name)
	}
	p := filepath.Join(root, rel)
	if !strings.HasPrefix(p, filepath.Clean(root)+string(filepath.Separator)) {
		return "", fmt.Errorf("backup corrompido: caminho inválido %q", name)
	}
	return p, nil
}

func validName(name string) bool {
	if name == dbName || name == keysName {
		return true
	}
	for _, suffix := range publisherSuffixes {
		if name == publisherName+suffix {
			return true
		}
	}
	rest, ok := strings.CutPrefix(name, teamPrefix)
	if !ok || rest == "" || strings.Contains(name, "\\") {
		return false
	}
	return path.Clean(name) == name && !strings.HasPrefix(path.Clean(rest), "..") && !path.IsAbs(rest)
}

func checkDB(p string, key []byte) error {
	encrypted, err := sqlitedriver.Encrypted(p)
	if err != nil {
		return err
	}
	if !encrypted {
		key = nil
	} else if key == nil {
		return nil
	}
	conn, err := sql.Open("sqlite3", sqlitedriver.URI(p, key, "mode=ro"))
	if err != nil {
		return err
	}
	defer conn.Close()
	var res string
	if err := conn.QueryRow(`PRAGMA integrity_check`).Scan(&res); err != nil {
		return fmt.Errorf("banco do backup: %w", err)
	}
	if res != "ok" {
		return fmt.Errorf("banco do backup falhou no integrity_check: %s", res)
	}
	return nil
}

func place(stage string, m Manifest, dst Target) error {
	hasKeys, hasTeam := false, false
	for _, e := range m.Files {
		hasKeys = hasKeys || e.Name == keysName
		hasTeam = hasTeam || strings.HasPrefix(e.Name, teamPrefix)
	}
	if hasTeam && dst.TeamDir != "" {
		if err := os.Rename(filepath.Join(stage, "team"), dst.TeamDir); err != nil {
			return err
		}
	}
	if hasKeys && dst.Keys != "" {
		if err := os.Rename(filepath.Join(stage, keysName), dst.Keys); err != nil {
			return err
		}
	}
	for _, e := range m.Files {
		suffix, ok := strings.CutPrefix(e.Name, publisherName)
		if !ok || dst.Publisher == "" {
			continue
		}
		if err := os.Rename(filepath.Join(stage, e.Name), dst.Publisher+suffix); err != nil {
			return err
		}
	}
	return os.Rename(filepath.Join(stage, dbName), dst.DB)
}

type Archive struct {
	Path string
	At   time.Time
	Size int64
}

func List(dir string) ([]Archive, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var out []Archive
	for _, e := range entries {
		if !e.Type().IsRegular() {
			continue
		}
		sub := archiveName.FindStringSubmatch(e.Name())
		if sub == nil {
			continue
		}
		at, err := time.Parse(nameLayout, sub[1])
		if err != nil {
			continue
		}
		var size int64
		if info, err := e.Info(); err == nil {
			size = info.Size()
		}
		out = append(out, Archive{Path: filepath.Join(dir, e.Name()), At: at, Size: size})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].At.After(out[j].At) })
	return out, nil
}

type Retention struct {
	Daily  int `json:"daily"`
	Weekly int `json:"weekly"`
}

var DefaultRetention = Retention{Daily: 7, Weekly: 4}

func Keep(archives []Archive, r Retention) (keep, drop []Archive) {
	kept := map[string]bool{}
	days, weeks := map[string]bool{}, map[string]bool{}
	for i, a := range archives {
		day := a.At.UTC().Format("2006-01-02")
		y, w := a.At.UTC().ISOWeek()
		week := fmt.Sprintf("%d-%02d", y, w)
		switch {
		case i == 0:
			kept[a.Path] = true
		case !days[day] && len(days) < r.Daily:
			kept[a.Path] = true
		case !weeks[week] && len(weeks) < r.Weekly:
			kept[a.Path] = true
		}
		if len(days) < r.Daily || days[day] {
			days[day] = true
		}
		if len(weeks) < r.Weekly || weeks[week] {
			weeks[week] = true
		}
	}
	for _, a := range archives {
		if kept[a.Path] {
			keep = append(keep, a)
		} else {
			drop = append(drop, a)
		}
	}
	return keep, drop
}

func Prune(dir string, r Retention) ([]Archive, error) {
	archives, err := List(dir)
	if err != nil {
		return nil, err
	}
	_, drop := Keep(archives, r)
	var removed []Archive
	for _, a := range drop {
		if err := os.Remove(a.Path); err != nil {
			return removed, err
		}
		removed = append(removed, a)
	}
	return removed, nil
}
