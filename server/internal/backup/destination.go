package backup

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

type Destination interface {
	String() string
	Put(ctx context.Context, local string) (string, error)
	List(ctx context.Context) ([]Archive, error)
	Remove(ctx context.Context, a Archive) error
}

type S3Config struct {
	Endpoint  string
	Region    string
	AccessKey string
	SecretKey string
	Token     string
}

func S3ConfigFromEnv() S3Config {
	first := func(keys ...string) string {
		for _, k := range keys {
			if v := strings.TrimSpace(os.Getenv(k)); v != "" {
				return v
			}
		}
		return ""
	}
	return S3Config{
		Endpoint:  first("PAPRIKA_BACKUP_S3_ENDPOINT", "AWS_ENDPOINT_URL_S3", "AWS_ENDPOINT_URL"),
		Region:    first("PAPRIKA_BACKUP_S3_REGION", "AWS_REGION", "AWS_DEFAULT_REGION"),
		AccessKey: first("PAPRIKA_BACKUP_S3_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID"),
		SecretKey: first("PAPRIKA_BACKUP_S3_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY"),
		Token:     first("AWS_SESSION_TOKEN"),
	}
}

func ParseDestination(spec string, s3 S3Config) (Destination, error) {
	spec = strings.TrimSpace(spec)
	if spec == "" {
		return nil, errors.New("nenhum destino de backup")
	}
	if rest, ok := strings.CutPrefix(spec, "s3://"); ok {
		bucket, prefix, _ := strings.Cut(rest, "/")
		if bucket == "" {
			return nil, fmt.Errorf("destino %q sem bucket (use s3://bucket/pasta)", spec)
		}
		return newS3Dest(bucket, strings.Trim(prefix, "/"), s3)
	}
	if strings.Contains(spec, "://") {
		return nil, fmt.Errorf("destino %q não suportado: use uma pasta ou s3://bucket/pasta", spec)
	}
	abs, err := filepath.Abs(spec)
	if err != nil {
		return nil, err
	}
	return Dir(abs), nil
}

type Dir string

func (d Dir) String() string { return string(d) }

func (d Dir) Put(_ context.Context, local string) (string, error) {
	if err := os.MkdirAll(string(d), 0o700); err != nil {
		return "", err
	}
	dst := filepath.Join(string(d), filepath.Base(local))
	if filepath.Clean(filepath.Dir(local)) == filepath.Clean(string(d)) {
		return dst, nil
	}
	if _, err := os.Lstat(dst); err == nil {
		return "", fmt.Errorf("%w: %s", ErrExists, dst)
	}
	if err := os.Rename(local, dst); err == nil {
		return dst, nil
	}
	tmp := dst + ".partial"
	os.Remove(tmp)
	if err := copyFile(local, tmp, privateMode); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, dst); err != nil {
		os.Remove(tmp)
		return "", err
	}
	os.Remove(local)
	return dst, nil
}

func (d Dir) List(context.Context) ([]Archive, error) {
	as, err := List(string(d))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return as, err
}

func (d Dir) Remove(_ context.Context, a Archive) error { return os.Remove(a.Path) }

type s3Dest struct {
	client *minio.Client
	bucket string
	prefix string
	host   string
}

func newS3Dest(bucket, prefix string, cfg S3Config) (*s3Dest, error) {
	endpoint := cfg.Endpoint
	if endpoint == "" {
		endpoint = "https://s3.amazonaws.com"
	}
	if !strings.Contains(endpoint, "://") {
		endpoint = "https://" + endpoint
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, fmt.Errorf("endpoint S3 inválido %q", cfg.Endpoint)
	}
	if u.Scheme == "http" && !loopbackHost(u.Hostname()) {
		return nil, fmt.Errorf("endpoint S3 %q sem https: só é aceito em localhost", cfg.Endpoint)
	}
	if cfg.AccessKey == "" || cfg.SecretKey == "" {
		return nil, errors.New("destino S3 sem credenciais: defina AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY (ou PAPRIKA_BACKUP_S3_ACCESS_KEY_ID e PAPRIKA_BACKUP_S3_SECRET_ACCESS_KEY)")
	}
	client, err := minio.New(u.Host, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, cfg.Token),
		Secure: u.Scheme == "https",
		Region: cfg.Region,
	})
	if err != nil {
		return nil, err
	}
	return &s3Dest{client: client, bucket: bucket, prefix: prefix, host: u.Host}, nil
}

func loopbackHost(h string) bool {
	return h == "localhost" || h == "127.0.0.1" || h == "::1" || strings.HasSuffix(h, ".localhost")
}

func (s *s3Dest) String() string {
	if s.prefix == "" {
		return "s3://" + s.bucket + " (" + s.host + ")"
	}
	return "s3://" + s.bucket + "/" + s.prefix + " (" + s.host + ")"
}

func (s *s3Dest) key(name string) string {
	if s.prefix == "" {
		return name
	}
	return s.prefix + "/" + name
}

func (s *s3Dest) Put(ctx context.Context, local string) (string, error) {
	key := s.key(filepath.Base(local))
	if _, err := s.client.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{}); err == nil {
		return "", fmt.Errorf("%w: s3://%s/%s", ErrExists, s.bucket, key)
	}
	if _, err := s.client.FPutObject(ctx, s.bucket, key, local, minio.PutObjectOptions{ContentType: "application/octet-stream"}); err != nil {
		return "", fmt.Errorf("envio para s3://%s/%s: %w", s.bucket, key, err)
	}
	os.Remove(local)
	return "s3://" + s.bucket + "/" + key, nil
}

func (s *s3Dest) List(ctx context.Context) ([]Archive, error) {
	prefix := ""
	if s.prefix != "" {
		prefix = s.prefix + "/"
	}
	var out []Archive
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: prefix}) {
		if obj.Err != nil {
			return nil, fmt.Errorf("listando s3://%s/%s: %w", s.bucket, prefix, obj.Err)
		}
		at, ok := archiveTime(path.Base(obj.Key))
		if !ok {
			continue
		}
		out = append(out, Archive{Path: obj.Key, At: at, Size: obj.Size})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].At.After(out[j].At) })
	return out, nil
}

func (s *s3Dest) Remove(ctx context.Context, a Archive) error {
	return s.client.RemoveObject(ctx, s.bucket, a.Path, minio.RemoveObjectOptions{})
}

func archiveTime(name string) (time.Time, bool) {
	sub := archiveName.FindStringSubmatch(name)
	if sub == nil {
		return time.Time{}, false
	}
	at, err := time.Parse(nameLayout, sub[1])
	return at, err == nil
}

func PruneDestination(ctx context.Context, t Destination, r Retention) ([]Archive, error) {
	archives, err := t.List(ctx)
	if err != nil {
		return nil, err
	}
	_, drop := Keep(archives, r)
	var removed []Archive
	for _, a := range drop {
		if err := t.Remove(ctx, a); err != nil {
			return removed, err
		}
		removed = append(removed, a)
	}
	return removed, nil
}
