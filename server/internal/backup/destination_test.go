package backup

import (
	"context"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/johannesboyne/gofakes3"
	"github.com/johannesboyne/gofakes3/backend/s3mem"
	"github.com/minio/minio-go/v7"
)

func fakeS3(t *testing.T, bucket string) S3Config {
	t.Helper()
	mem := s3mem.New()
	must(t, mem.CreateBucket(bucket))
	srv := httptest.NewServer(gofakes3.New(mem).Server())
	t.Cleanup(srv.Close)
	return S3Config{Endpoint: srv.URL, Region: "us-east-1", AccessKey: "test-access", SecretKey: "test-secret"}
}

func TestParseDestination(t *testing.T) {
	creds := S3Config{AccessKey: "a", SecretKey: "b"}
	for _, tc := range []struct {
		spec string
		cfg  S3Config
		err  string
	}{
		{spec: "", err: "nenhum destino"},
		{spec: "s3://", cfg: creds, err: "sem bucket"},
		{spec: "ftp://host/x", err: "não suportado"},
		{spec: "s3://bucket/x", err: "sem credenciais"},
		{spec: "s3://bucket/x", cfg: S3Config{Endpoint: "http://minio.example.com", AccessKey: "a", SecretKey: "b"}, err: "sem https"},
		{spec: "s3://bucket/x", cfg: S3Config{Endpoint: "://", AccessKey: "a", SecretKey: "b"}, err: "inválido"},
	} {
		if _, err := ParseDestination(tc.spec, tc.cfg); err == nil || !strings.Contains(err.Error(), tc.err) {
			t.Errorf("%q: err = %v, want %q", tc.spec, err, tc.err)
		}
	}
	d, err := ParseDestination("s3://bucket/a/b/", S3Config{Endpoint: "http://127.0.0.1:9000", AccessKey: "a", SecretKey: "b"})
	must(t, err)
	if got := d.String(); got != "s3://bucket/a/b (127.0.0.1:9000)" || strings.Contains(got, "a:b") {
		t.Errorf("String = %q", got)
	}
	d, err = ParseDestination("s3://bucket", S3Config{Endpoint: "s3.example.com", AccessKey: "secret-id", SecretKey: "secret-key"})
	must(t, err)
	if got := d.String(); got != "s3://bucket (s3.example.com)" {
		t.Errorf("String = %q", got)
	}
	d, err = ParseDestination("rel/dir", S3Config{})
	must(t, err)
	if dir, ok := d.(Dir); !ok || !filepath.IsAbs(string(dir)) {
		t.Errorf("folder = %#v", d)
	}
}

func TestSendToS3AndRestoreFromIt(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	dest, err := ParseDestination("s3://backups/paprika", fakeS3(t, "backups"))
	must(t, err)
	day := time.Date(2026, 12, 1, 3, 0, 0, 0, time.UTC)
	var first Sent
	for i := range 10 {
		sent, err := Send(ctx, f.source(), f.id.Recipient(), dest, Retention{Daily: 3, Weekly: 0}, day.Add(time.Duration(i)*24*time.Hour))
		must(t, err)
		if i == 0 {
			first = sent
		}
		if _, err := os.Stat(sent.Path); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("local copy left behind: %v", err)
		}
	}
	if first.Location != "s3://backups/paprika/paprika-20261201T030000Z.paprika-backup" {
		t.Errorf("Location = %q", first.Location)
	}
	archives, err := dest.List(ctx)
	must(t, err)
	if len(archives) != 3 || archives[0].At != day.Add(9*24*time.Hour) || archives[0].Size == 0 {
		t.Fatalf("archives = %+v", archives)
	}
	if left, _ := filepath.Glob(filepath.Join(f.dir, ".paprika-backup*")); len(left) != 0 {
		t.Errorf("staging left behind: %v", left)
	}

	local := filepath.Join(t.TempDir(), "copy"+Ext)
	must(t, dest.(*s3Dest).client.FGetObject(ctx, "backups", archives[0].Path, local, minio.GetObjectOptions{}))
	restored := t.TempDir()
	if _, err := Restore(local, f.id, target(restored)); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, filepath.Join(restored, "restored.team", "key")); got != "member-secret" {
		t.Errorf("team key = %q", got)
	}

	again := filepath.Join(t.TempDir(), filepath.Base(archives[0].Path))
	must(t, os.WriteFile(again, []byte("x"), 0o600))
	if _, err := dest.Put(ctx, again); !errors.Is(err, ErrExists) {
		t.Errorf("Put over an existing key: err = %v", err)
	}
	if _, err := os.Stat(again); err != nil {
		t.Errorf("refused upload deleted the local file: %v", err)
	}
}

func TestS3ListIgnoresOtherKeys(t *testing.T) {
	cfg := fakeS3(t, "bkp")
	ctx := context.Background()
	dest, err := ParseDestination("s3://bkp/p", cfg)
	must(t, err)
	client := dest.(*s3Dest).client
	for _, key := range []string{"p/notes.txt", "p/deeper/paprika-20261201T030000Z.paprika-backup", "other/paprika-20261201T030000Z.paprika-backup", "p/paprika-20261202T030000Z.paprika-backup"} {
		_, err := client.PutObject(ctx, "bkp", key, strings.NewReader("x"), 1, minio.PutObjectOptions{})
		must(t, err)
	}
	archives, err := dest.List(ctx)
	must(t, err)
	if len(archives) != 1 || archives[0].Path != "p/paprika-20261202T030000Z.paprika-backup" {
		t.Errorf("archives = %+v", archives)
	}
}

func TestSendToAFolder(t *testing.T) {
	f := newFixture(t)
	dir := filepath.Join(f.dir, "out")
	day := time.Date(2026, 12, 1, 3, 0, 0, 0, time.UTC)
	for i := range 4 {
		sent, err := Send(context.Background(), f.source(), f.id.Recipient(), Dir(dir), Retention{Daily: 2}, day.Add(time.Duration(i)*24*time.Hour))
		must(t, err)
		if filepath.Dir(sent.Location) != dir {
			t.Errorf("Location = %q", sent.Location)
		}
	}
	archives, err := List(dir)
	must(t, err)
	if len(archives) != 2 {
		t.Errorf("archives = %+v", archives)
	}
}

func TestDirPutMovesAcrossFolders(t *testing.T) {
	src := filepath.Join(t.TempDir(), ArchiveName(time.Now()))
	must(t, os.WriteFile(src, []byte("archive"), 0o600))
	dest := Dir(filepath.Join(t.TempDir(), "nested"))
	loc, err := dest.Put(context.Background(), src)
	must(t, err)
	if readFile(t, loc) != "archive" {
		t.Error("content changed")
	}
	if _, err := os.Stat(src); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("source kept: %v", err)
	}
	must(t, os.WriteFile(src, []byte("again"), 0o600))
	if _, err := dest.Put(context.Background(), src); !errors.Is(err, ErrExists) {
		t.Errorf("err = %v, want ErrExists", err)
	}
}
