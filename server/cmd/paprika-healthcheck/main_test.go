package main

import (
	"net"
	"net/http"
	"testing"
)

func TestParsePort(t *testing.T) {
	cases := []struct {
		in   string
		want int
		ok   bool
	}{
		{"", 4777, true},
		{"4777", 4777, true},
		{"1", 1, true},
		{"65535", 65535, true},
		{"0", 0, false},
		{"65536", 0, false},
		{"-1", 0, false},
		{"abc", 0, false},
		{"4777x", 0, false},
	}
	for _, tc := range cases {
		got, ok := parsePort(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("parsePort(%q) = (%d, %v), want (%d, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestIsOKResponse(t *testing.T) {
	if !isOKResponse([]byte("HTTP/1.1 200 OK")) {
		t.Fatal("expected HTTP/1.1 200 to pass")
	}
	if !isOKResponse([]byte("HTTP/1.0 200")) {
		t.Fatal("expected HTTP/1.0 200 to pass")
	}
	for _, bad := range []string{"", "HTTP/1.1 500", "HTTP/1.1 20", "HTTP/2.0 200", "HTTP/1.x 200"} {
		if isOKResponse([]byte(bad)) {
			t.Errorf("expected %q to fail", bad)
		}
	}
}

func TestProbeLoopback(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	status := http.StatusOK
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/health" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(status)
	})}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	port := ln.Addr().(*net.TCPAddr).Port
	if !probe(port) {
		t.Fatalf("expected probe(%d) to succeed on 200", port)
	}
	status = http.StatusServiceUnavailable
	if probe(port) {
		t.Fatalf("expected probe(%d) to fail on 503", port)
	}
}
