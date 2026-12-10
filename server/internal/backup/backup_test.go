package backup

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"filippo.io/age"
)

type fixture struct {
	dir, db, keys, team string
	id                  *age.HybridIdentity
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	dir := t.TempDir()
	f := fixture{dir: dir, db: filepath.Join(dir, "paprika.db"), keys: filepath.Join(dir, "paprika.db.keys"), team: filepath.Join(dir, "paprika.team")}
	conn, err := sql.Open("sqlite3", "file:"+f.db+"?_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.Exec(`CREATE TABLE documents (id TEXT PRIMARY KEY, body TEXT)`); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"a", "b", "c"} {
		if _, err := conn.Exec(`INSERT INTO documents VALUES (?, ?)`, id, strings.Repeat(id, 5000)); err != nil {
			t.Fatal(err)
		}
	}
	must(t, os.WriteFile(f.keys, []byte(`{"format":"paprika-keystore/1"}`), 0o600))
	must(t, os.MkdirAll(filepath.Join(f.team, "ops"), 0o700))
	must(t, os.WriteFile(filepath.Join(f.team, "key"), []byte("member-secret"), 0o600))
	must(t, os.WriteFile(filepath.Join(f.team, "team.json"), []byte(`{"members":[]}`), 0o644))
	must(t, os.WriteFile(filepath.Join(f.team, "ops", "0001.log"), []byte("op"), 0o600))
	f.id, err = age.GenerateHybridIdentity()
	must(t, err)
	return f
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func (f fixture) source() Source {
	return Source{DB: f.db, Keys: f.keys, TeamDir: f.team, Version: "9.9.9"}
}

func (f fixture) backup(t *testing.T, at time.Time) Result {
	t.Helper()
	res, err := Create(context.Background(), f.source(), f.id.Recipient(), filepath.Join(f.dir, "backups"), at)
	must(t, err)
	return res
}

func target(dir string) Target {
	return Target{DB: filepath.Join(dir, "restored.db"), Keys: filepath.Join(dir, "restored.db.keys"), TeamDir: filepath.Join(dir, "restored.team")}
}

func readFile(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	must(t, err)
	return string(b)
}

func TestBackupAndRestoreRoundTrip(t *testing.T) {
	f := newFixture(t)
	writer, err := sql.Open("sqlite3", "file:"+f.db+"?_pragma=journal_mode(WAL)")
	must(t, err)
	defer writer.Close()
	if _, err := writer.Exec(`INSERT INTO documents VALUES ('d', 'only in the WAL')`); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 5, 10, 30, 0, 0, time.UTC)
	res := f.backup(t, at)
	if filepath.Base(res.Path) != "paprika-20261205T103000Z.paprika-backup" {
		t.Errorf("name = %s", filepath.Base(res.Path))
	}
	info, err := os.Stat(res.Path)
	must(t, err)
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Errorf("archive mode = %v", info.Mode().Perm())
	}
	raw := readFile(t, res.Path)
	if !strings.HasPrefix(raw, Format+"\n{") || strings.Contains(raw, "member-secret") || strings.Contains(raw, "only in the WAL") {
		t.Fatal("archive is not an encrypted paprika-backup/1 file")
	}
	names := []string{}
	for _, e := range res.Manifest.Files {
		names = append(names, e.Name)
	}
	if got := strings.Join(names, ","); got != "paprika.db,paprika.db.keys,team/key,team/ops/0001.log,team/team.json" {
		t.Errorf("files = %s", got)
	}

	dst := target(t.TempDir())
	m, err := Restore(res.Path, f.id, dst)
	must(t, err)
	if m.Version != "9.9.9" || !m.CreatedAt.Equal(at) {
		t.Errorf("manifest = %+v", m)
	}
	conn, err := sql.Open("sqlite3", "file:"+dst.DB)
	must(t, err)
	defer conn.Close()
	var n int
	must(t, conn.QueryRow(`SELECT count(*) FROM documents`).Scan(&n))
	if n != 4 {
		t.Errorf("restored rows = %d, want 4 (the WAL row included)", n)
	}
	if readFile(t, filepath.Join(dst.TeamDir, "ops", "0001.log")) != "op" || readFile(t, filepath.Join(dst.TeamDir, "key")) != "member-secret" {
		t.Error("team dir not restored")
	}
	if readFile(t, dst.Keys) != `{"format":"paprika-keystore/1"}` {
		t.Error("keystore not restored")
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(dst.TeamDir, "key"))
		must(t, err)
		if info.Mode().Perm() != 0o600 {
			t.Errorf("team key mode = %v", info.Mode().Perm())
		}
	}
	left, _ := filepath.Glob(filepath.Join(filepath.Dir(dst.DB), ".paprika-restore-*"))
	staged, _ := filepath.Glob(filepath.Join(f.dir, ".paprika-backup-*"))
	if len(left)+len(staged) != 0 {
		t.Errorf("staging dirs left behind: %v %v", left, staged)
	}
}

func TestBackupWithoutTeamOrKeystore(t *testing.T) {
	f := newFixture(t)
	must(t, os.RemoveAll(f.team))
	must(t, os.Remove(f.keys))
	res := f.backup(t, time.Now())
	if len(res.Manifest.Files) != 1 {
		t.Fatalf("files = %+v", res.Manifest.Files)
	}
	dst := target(t.TempDir())
	_, err := Restore(res.Path, f.id, dst)
	must(t, err)
	for _, p := range []string{dst.Keys, dst.TeamDir} {
		if _, err := os.Stat(p); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s should not exist", p)
		}
	}
}

func TestRestoreRefusesWrongKeyAndLeavesNothing(t *testing.T) {
	f := newFixture(t)
	res := f.backup(t, time.Now())
	other, err := age.GenerateHybridIdentity()
	must(t, err)
	dir := t.TempDir()
	if _, err := Restore(res.Path, other, target(dir)); err == nil || !strings.Contains(err.Error(), "chave") {
		t.Fatalf("err = %v", err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 0 {
		t.Errorf("restore left %d entries behind", len(entries))
	}
}

func TestRestoreRefusesAnExistingTarget(t *testing.T) {
	f := newFixture(t)
	res := f.backup(t, time.Now())
	for _, pick := range []func(Target) string{
		func(d Target) string { return d.DB },
		func(d Target) string { return d.Keys },
		func(d Target) string { return d.TeamDir },
	} {
		dst := target(t.TempDir())
		must(t, os.WriteFile(pick(dst), []byte("mine"), 0o600))
		if _, err := Restore(res.Path, f.id, dst); !errors.Is(err, ErrExists) {
			t.Errorf("err = %v, want ErrExists", err)
		}
		if readFile(t, pick(dst)) != "mine" {
			t.Error("existing file was touched")
		}
	}
}

func TestRestoreRefusesATamperedArchive(t *testing.T) {
	f := newFixture(t)
	res := f.backup(t, time.Now())
	raw, err := os.ReadFile(res.Path)
	must(t, err)
	raw[len(raw)-40] ^= 0xff
	bad := filepath.Join(t.TempDir(), "bad"+Ext)
	must(t, os.WriteFile(bad, raw, 0o600))
	dst := target(t.TempDir())
	if _, err := Restore(bad, f.id, dst); err == nil {
		t.Fatal("a tampered archive was restored")
	}
	if _, err := os.Stat(dst.DB); !errors.Is(err, os.ErrNotExist) {
		t.Error("database placed from a tampered archive")
	}
}

func TestRestoreRefusesOtherFiles(t *testing.T) {
	dir := t.TempDir()
	id, err := age.GenerateHybridIdentity()
	must(t, err)
	cases := map[string]string{
		"empty":  "",
		"json":   `{"format":"paprika-backup/1"}`,
		"future": "paprika-backup/2\n{}\n",
	}
	for name, body := range cases {
		p := filepath.Join(dir, name)
		must(t, os.WriteFile(p, []byte(body), 0o600))
		_, err := Restore(p, id, target(t.TempDir()))
		if err == nil {
			t.Errorf("%s: restored", name)
		}
		if name == "future" && !strings.Contains(err.Error(), "paprika-backup/2") {
			t.Errorf("future: err = %v", err)
		}
	}
}

func TestValidName(t *testing.T) {
	for name, want := range map[string]bool{
		"paprika.db":                         true,
		"paprika.db.keys":                    true,
		"paprika.db.publisher-key":           true,
		"paprika.db.publisher-key.rotations": true,
		"paprika.db.publisher-key.prev":      true,
		"paprika.db.publisher-key.next":      false,
		"team/key":                           true,
		"team/ops/1.log":                     true,
		"team/":                              false,
		"team/../x":                          false,
		"team/a/../../x":                     false,
		"team//x":                            false,
		"team/./x":                           false,
		"/etc/passwd":                        false,
		"other.db":                           false,
		"team/a\\..\\..\\x":                  false,
	} {
		if got := validName(name); got != want {
			t.Errorf("validName(%q) = %v, want %v", name, got, want)
		}
	}
}

func TestIdentityFile(t *testing.T) {
	p := filepath.Join(t.TempDir(), "paprika.db.backup-key")
	id, created, err := LoadOrCreateIdentity(p)
	must(t, err)
	if !created {
		t.Fatal("first call should create the key")
	}
	again, created, err := LoadOrCreateIdentity(p)
	must(t, err)
	if created || again.String() != id.String() {
		t.Fatal("second call should load the same key")
	}
	if !strings.Contains(readFile(t, p), id.Recipient().String()) {
		t.Error("the key file should name its public key")
	}
	if runtime.GOOS == "windows" {
		return
	}
	info, err := os.Stat(p)
	must(t, err)
	if info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v", info.Mode().Perm())
	}
	must(t, os.Chmod(p, 0o644))
	if _, err := LoadIdentity(p); !errors.Is(err, ErrOpenMode) {
		t.Errorf("err = %v, want ErrOpenMode", err)
	}
}

func TestCreateDoesNotOverwrite(t *testing.T) {
	f := newFixture(t)
	at := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	first := f.backup(t, at)
	second := f.backup(t, at)
	if first.Path == second.Path || filepath.Base(second.Path) != "paprika-20261205T100001Z.paprika-backup" {
		t.Errorf("second backup in the same second: %s", second.Path)
	}
}

func archivesAt(times ...string) []Archive {
	var out []Archive
	for _, s := range times {
		at, err := time.Parse(time.RFC3339, s)
		if err != nil {
			panic(err)
		}
		out = append(out, Archive{Path: s, At: at})
	}
	return out
}

func paths(as []Archive) string {
	var out []string
	for _, a := range as {
		out = append(out, a.Path)
	}
	return strings.Join(out, " ")
}

func TestKeep(t *testing.T) {
	all := archivesAt(
		"2026-12-05T18:00:00Z",
		"2026-12-05T09:00:00Z",
		"2026-12-04T18:00:00Z",
		"2026-12-03T18:00:00Z",
		"2026-11-29T18:00:00Z",
		"2026-11-22T18:00:00Z",
		"2026-11-15T18:00:00Z",
	)
	cases := []struct {
		r    Retention
		keep string
	}{
		{Retention{0, 0}, "2026-12-05T18:00:00Z"},
		{Retention{2, 0}, "2026-12-05T18:00:00Z 2026-12-04T18:00:00Z"},
		{Retention{3, 0}, "2026-12-05T18:00:00Z 2026-12-04T18:00:00Z 2026-12-03T18:00:00Z"},
		{Retention{1, 3}, "2026-12-05T18:00:00Z 2026-11-29T18:00:00Z 2026-11-22T18:00:00Z"},
		{Retention{7, 4}, "2026-12-05T18:00:00Z 2026-12-04T18:00:00Z 2026-12-03T18:00:00Z 2026-11-29T18:00:00Z 2026-11-22T18:00:00Z 2026-11-15T18:00:00Z"},
	}
	for _, c := range cases {
		keep, drop := Keep(all, c.r)
		if got := paths(keep); got != c.keep {
			t.Errorf("%+v: keep %s, want %s", c.r, got, c.keep)
		}
		if len(keep)+len(drop) != len(all) {
			t.Errorf("%+v: lost archives", c.r)
		}
	}
}

func TestPruneOnlyTouchesArchives(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{
		ArchiveName(time.Date(2026, 12, 5, 1, 0, 0, 0, time.UTC)),
		ArchiveName(time.Date(2026, 12, 4, 1, 0, 0, 0, time.UTC)),
		ArchiveName(time.Date(2026, 12, 3, 1, 0, 0, 0, time.UTC)),
		"notes.txt",
		"paprika-20261201T010000Z.paprika-backup.partial",
	} {
		must(t, os.WriteFile(filepath.Join(dir, n), nil, 0o600))
	}
	removed, err := Prune(dir, Retention{Daily: 2})
	must(t, err)
	if len(removed) != 1 || !strings.Contains(removed[0].Path, "20261203") {
		t.Fatalf("removed = %+v", removed)
	}
	entries, _ := os.ReadDir(dir)
	var names bytes.Buffer
	for _, e := range entries {
		names.WriteString(e.Name() + " ")
	}
	if !strings.Contains(names.String(), "notes.txt") || !strings.Contains(names.String(), ".partial") {
		t.Errorf("prune touched other files: %s", names.String())
	}
}

func TestInsideRefusesEscapes(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"../x", "team/../../x", "/etc/passwd", ""} {
		if _, err := inside(root, name); err == nil {
			t.Errorf("inside(%q) accepted", name)
		}
	}
	p, err := inside(root, "team/ops/1.log")
	if err != nil || p != filepath.Join(root, "team", "ops", "1.log") {
		t.Errorf("inside = %q, %v", p, err)
	}
}

type memVault map[string][]byte

func (m memVault) Key(name string) []byte { return bytes.Clone(m[name]) }

func (m memVault) SetKeys(set map[string][]byte, drop ...string) error {
	for k, v := range set {
		m[k] = bytes.Clone(v)
	}
	for _, k := range drop {
		delete(m, k)
	}
	return nil
}

func TestEnsureVaultIdentityCreatesOnceAndPublishesTheRecipient(t *testing.T) {
	dir := t.TempDir()
	v := memVault{}
	pub := filepath.Join(dir, "p.db.backup-pub")
	first, err := EnsureVaultIdentity(v, filepath.Join(dir, "missing"), pub)
	must(t, err)
	if !first.Created || first.Imported || len(v[VaultKey]) == 0 {
		t.Fatalf("first = %+v", first)
	}
	r, err := LoadRecipient(pub)
	must(t, err)
	if r.String() != first.Identity.Recipient().String() {
		t.Error("published recipient differs from the vault key")
	}
	second, err := EnsureVaultIdentity(v, filepath.Join(dir, "missing"), pub)
	must(t, err)
	if second.Created || second.Identity.String() != first.Identity.String() {
		t.Fatalf("second = %+v", second)
	}
	must(t, os.WriteFile(pub, []byte("stale\n"), 0o644))
	_, err = EnsureVaultIdentity(v, filepath.Join(dir, "missing"), pub)
	must(t, err)
	if r, err := LoadRecipient(pub); err != nil || r.String() != first.Identity.Recipient().String() {
		t.Error("a stale public key file was not rewritten")
	}
	v[VaultKey] = []byte("garbage")
	if _, err := EnsureVaultIdentity(v, filepath.Join(dir, "missing"), pub); err == nil {
		t.Error("a broken vault key was accepted")
	}
}

func TestBackupCarriesThePublisherKey(t *testing.T) {
	f := newFixture(t)
	pub := f.db + ".publisher-key"
	must(t, os.WriteFile(pub, []byte("publisher-secret"), 0o600))
	must(t, os.WriteFile(pub+".rotations", []byte("[]"), 0o600))
	src := f.source()
	src.Publisher = pub
	res, err := Create(context.Background(), src, f.id.Recipient(), filepath.Join(f.dir, "backups"), time.Date(2026, 12, 10, 21, 0, 0, 0, time.UTC))
	must(t, err)
	names := []string{}
	for _, e := range res.Manifest.Files {
		names = append(names, e.Name)
	}
	if got := strings.Join(names, ","); got != "paprika.db,paprika.db.keys,paprika.db.publisher-key,paprika.db.publisher-key.rotations,team/key,team/ops/0001.log,team/team.json" {
		t.Errorf("files = %s", got)
	}
	if strings.Contains(readFile(t, res.Path), "publisher-secret") {
		t.Fatal("the publisher key is in the clear in the archive")
	}

	dir := t.TempDir()
	dst := target(dir)
	dst.Publisher = filepath.Join(dir, "restored.db.publisher-key")
	must(t, os.WriteFile(dst.Publisher, []byte("someone else"), 0o600))
	if _, err := Restore(res.Path, f.id, dst); !errors.Is(err, ErrExists) {
		t.Fatalf("restore over an existing publisher key: %v", err)
	}
	must(t, os.Remove(dst.Publisher))
	_, err = Restore(res.Path, f.id, dst)
	must(t, err)
	if readFile(t, dst.Publisher) != "publisher-secret" || readFile(t, dst.Publisher+".rotations") != "[]" {
		t.Error("publisher key not restored")
	}
	if _, err := os.Stat(dst.Publisher + ".prev"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a .prev that was never there was restored: %v", err)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(dst.Publisher)
		must(t, err)
		if info.Mode().Perm() != 0o600 {
			t.Errorf("publisher key mode = %v", info.Mode().Perm())
		}
	}

	plain := target(t.TempDir())
	_, err = Restore(res.Path, f.id, plain)
	must(t, err)
}
