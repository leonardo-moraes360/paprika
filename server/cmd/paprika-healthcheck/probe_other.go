//go:build !linux

package main

import (
	"io"
	"net"
	"time"
)

func probe(port int) bool {
	for _, host := range []string{"127.0.0.1", "::1"} {
		if probeHost(net.JoinHostPort(host, itoa(port)), port) {
			return true
		}
	}
	return false
}

func probeHost(addr string, port int) bool {
	conn, err := net.DialTimeout("tcp", addr, 4*time.Second)
	if err != nil {
		return false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(4 * time.Second))
	if _, err := io.WriteString(conn, buildRequest(port)); err != nil {
		return false
	}
	var buf [12]byte
	n, _ := io.ReadFull(conn, buf[:])
	return isOKResponse(buf[:n])
}
