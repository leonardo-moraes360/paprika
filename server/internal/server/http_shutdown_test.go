package server

import (
	"context"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestRunningServerShutdownReleasesThePort(t *testing.T) {
	s, _ := openTemp(t)
	srv, err := StartHTTP(s, HTTPOptions{Host: "127.0.0.1", Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(srv.URL + "/api/health")
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		t.Fatalf("Shutdown: %v", err)
	}
	if _, err := http.Get(srv.URL + "/api/health"); err == nil {
		t.Fatal("server still answers after Shutdown")
	}
	ln, err := net.Listen("tcp", srv.ln.Addr().String())
	if err != nil {
		t.Fatalf("port not released: %v", err)
	}
	_ = ln.Close()
}
