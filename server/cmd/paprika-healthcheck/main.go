// paprika-healthcheck exits 0 when the Paprika server answers GET /api/health with 200.
package main

import (
	"os"
)

func main() {
	arg := os.Getenv("PAPRIKA_HEALTH_PORT")
	if len(os.Args) > 1 {
		arg = os.Args[1]
	}
	port, ok := parsePort(arg)
	if !ok {
		os.Exit(2)
	}
	if !probe(port) {
		os.Exit(1)
	}
}

func parsePort(arg string) (int, bool) {
	if arg == "" {
		return 4777, true
	}
	port := 0
	for i := 0; i < len(arg); i++ {
		c := arg[i]
		if c < '0' || c > '9' {
			return 0, false
		}
		port = port*10 + int(c-'0')
		if port > 65535 {
			return 0, false
		}
	}
	if port < 1 {
		return 0, false
	}
	return port, true
}

func buildRequest(port int) string {
	// The server accepts only Host: localhost:<its port> (DNS-rebinding protection).
	return "GET /api/health HTTP/1.0\r\nHost: localhost:" + itoa(port) + "\r\nConnection: close\r\n\r\n"
}

func isOKResponse(buf []byte) bool {
	// "HTTP/1.x 200"
	return len(buf) >= 12 &&
		string(buf[:7]) == "HTTP/1." &&
		(buf[7] == '0' || buf[7] == '1') &&
		string(buf[8:12]) == " 200"
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [8]byte
	i := len(b)
	for ; n > 0; n /= 10 {
		i--
		b[i] = byte('0' + n%10)
	}
	return string(b[i:])
}
