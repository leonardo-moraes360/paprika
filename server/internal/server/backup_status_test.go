package server

import (
	"strings"
	"testing"
)

type fakeBackupStatus map[string]any

func (f fakeBackupStatus) BackupStatus() any { return map[string]any(f) }

func TestBackupStatusHTTP(t *testing.T) {
	for _, c := range []struct {
		name   string
		status BackupStatus
		want   string
	}{
		{"off", nil, `{"configured":false}`},
		{"on", fakeBackupStatus{"configured": true, "destination": "s3://b/p (s3.example.com)"}, `"destination":"s3://b/p (s3.example.com)"`},
	} {
		s, _ := openTemp(t)
		h, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0, Backup: c.status})
		if err != nil {
			t.Fatal(err)
		}
		status, body, _ := httpDo(t, h, "GET", "/api/backup/status", nil, "")
		if status != 200 || !strings.Contains(body, c.want) {
			t.Errorf("%s: %d %s", c.name, status, body)
		}
		if status, _, _ := httpDo(t, h, "POST", "/api/backup/status", nil, ""); status != 405 {
			t.Errorf("%s: POST answered %d", c.name, status)
		}
		h.Close()
	}
}
