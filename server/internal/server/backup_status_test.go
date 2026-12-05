package server

import (
	"errors"
	"strings"
	"testing"
)

type fakeBackupStatus map[string]any

func (f fakeBackupStatus) BackupStatus() any { return map[string]any(f) }

func (f fakeBackupStatus) BackupNow() (any, error) {
	if f["running"] == true {
		return nil, errors.New("um backup já está em andamento")
	}
	f["running"] = true
	return map[string]any(f), nil
}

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

func TestBackupRunHTTP(t *testing.T) {
	s, _ := openTemp(t)
	off, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer off.Close()
	if status, body, _ := httpDo(t, off, "POST", "/api/backup/run", nil, ""); status != 409 || !strings.Contains(body, "--backup-to") {
		t.Errorf("without a schedule: %d %s", status, body)
	}
	s2, _ := openTemp(t)
	on, err := StartHTTP(s2, HTTPOptions{Host: "127.0.0.1", Port: 0, Backup: fakeBackupStatus{"configured": true}})
	if err != nil {
		t.Fatal(err)
	}
	defer on.Close()
	for _, c := range []struct {
		method string
		status int
		sub    string
	}{
		{"GET", 405, "method not allowed"},
		{"POST", 202, `"running":true`},
		{"POST", 409, "em andamento"},
	} {
		if status, body, _ := httpDo(t, on, c.method, "/api/backup/run", nil, ""); status != c.status || !strings.Contains(body, c.sub) {
			t.Errorf("%s: %d %s", c.method, status, body)
		}
	}
}
