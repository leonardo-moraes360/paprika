package main

import (
	"bufio"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestStopOnEOFStopsWhenStdinCloses(t *testing.T) {
	r, w := io.Pipe()
	stopped := make(chan struct{})
	go stopOnEOF(r, func() { close(stopped) })
	if _, err := w.Write([]byte("ignored\n")); err != nil {
		t.Fatal(err)
	}
	select {
	case <-stopped:
		t.Fatal("stopped before stdin closed")
	case <-time.After(20 * time.Millisecond):
	}
	_ = w.Close()
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("did not stop after stdin closed")
	}
}

func TestExitOnStdinCloseFlag(t *testing.T) {
	var got serveOptions
	root := newRootCmd(handlers{serve: func(o serveOptions) error { got = o; return nil }})
	root.SetArgs([]string{"serve", "--exit-on-stdin-close"})
	if err := root.Execute(); err != nil {
		t.Fatal(err)
	}
	if !got.ExitOnStdin {
		t.Errorf("--exit-on-stdin-close not set: %+v", got)
	}
}

func TestServeExitsCleanlyWhenParentPipesClose(t *testing.T) {
	if os.Getenv("PAPRIKA_HELPER_SERVE") == "1" {
		os.Exit(execute([]string{"serve", "--exit-on-stdin-close", "--port", "0", "--db", os.Getenv("PAPRIKA_HELPER_DB")}, os.Stdout, os.Stderr))
	}
	db := filepath.Join(t.TempDir(), "p.db")
	cmd := exec.Command(os.Args[0], "-test.run=^TestServeExitsCleanlyWhenParentPipesClose$")
	cmd.Env = append(os.Environ(), "PAPRIKA_HELPER_SERVE=1", "PAPRIKA_HELPER_DB="+db)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	lines := bufio.NewScanner(stderr)
	for lines.Scan() {
		if strings.Contains(lines.Text(), "canvas: ") {
			break
		}
	}
	_ = stderr.Close()
	_ = stdin.Close()
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("server did not exit cleanly: %v", err)
		}
	case <-time.After(10 * time.Second):
		_ = cmd.Process.Kill()
		t.Fatal("server still running 10 s after its stdin closed")
	}
	if _, err := os.Stat(db + "-wal"); err == nil {
		t.Error("WAL file left behind: the database was not closed")
	}
}
