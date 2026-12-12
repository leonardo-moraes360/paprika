//go:build linux

package main

import (
	"errors"
	"syscall"
)

func probe(port int) bool {
	if probeAddr(syscall.AF_INET, &syscall.SockaddrInet4{Port: port, Addr: [4]byte{127, 0, 0, 1}}, port) {
		return true
	}
	var loop6 [16]byte
	loop6[15] = 1
	return probeAddr(syscall.AF_INET6, &syscall.SockaddrInet6{Port: port, Addr: loop6}, port)
}

func probeAddr(domain int, sa syscall.Sockaddr, port int) bool {
	fd, err := syscall.Socket(domain, syscall.SOCK_STREAM|syscall.SOCK_CLOEXEC, 0)
	if err != nil {
		return false
	}
	defer func() { _ = syscall.Close(fd) }()

	tv := syscall.Timeval{Sec: 4}
	_ = syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &tv)
	_ = syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_SNDTIMEO, &tv)

	if err := connectRetry(fd, sa); err != nil {
		return false
	}
	req := []byte(buildRequest(port))
	if !writeAll(fd, req) {
		return false
	}
	var buf [12]byte
	n := readAtMost(fd, buf[:])
	return isOKResponse(buf[:n])
}

func connectRetry(fd int, sa syscall.Sockaddr) error {
	for {
		err := syscall.Connect(fd, sa)
		if errors.Is(err, syscall.EINTR) {
			continue
		}
		return err
	}
}

func writeAll(fd int, data []byte) bool {
	for len(data) > 0 {
		n, err := syscall.Write(fd, data)
		if errors.Is(err, syscall.EINTR) {
			continue
		}
		if err != nil || n <= 0 {
			return false
		}
		data = data[n:]
	}
	return true
}

func readAtMost(fd int, buf []byte) int {
	total := 0
	for total < len(buf) {
		n, err := syscall.Read(fd, buf[total:])
		if errors.Is(err, syscall.EINTR) {
			continue
		}
		if n > 0 {
			total += n
		}
		if err != nil || n <= 0 {
			break
		}
	}
	return total
}
