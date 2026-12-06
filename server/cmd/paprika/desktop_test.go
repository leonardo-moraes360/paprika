package main

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"
)

const testWindow = "0123456789abcdef0123456789abcdef"

func hello(t *testing.T, key string) *bufio.Reader {
	t.Helper()
	line, _ := json.Marshal(desktopHello{Window: testWindow, Keychain: "secret-service", Key: key})
	return bufio.NewReader(strings.NewReader(string(line) + "\n"))
}

func TestDesktopHelloReadsTheWindowKindAndKey(t *testing.T) {
	key := bytes.Repeat([]byte{9}, vaultKeyLen)
	o, _, err := readDesktopHello(hello(t, base64.RawURLEncoding.EncodeToString(key)), io.Discard)
	if err != nil || o.Window != testWindow || o.Kind != "secret-service" || !bytes.Equal(o.Key, key) {
		t.Fatalf("hello: %+v %v", o, err)
	}
	if o, _, err = readDesktopHello(hello(t, ""), io.Discard); err != nil || o.Key != nil {
		t.Fatalf("hello without a key: %+v %v", o, err)
	}
	if o, _, err = readDesktopHello(hello(t, "not base64!"), io.Discard); err != nil || len(o.Key) != vaultKeyLen {
		t.Fatalf("a broken key must still be tried (and fail) so the app forgets it: %+v %v", o, err)
	}
	for _, bad := range []string{"{}\n", "not json\n", `{"window":"` + testWindow + `","keychain":"floppy"}` + "\n", ""} {
		if _, _, err := readDesktopHello(bufio.NewReader(strings.NewReader(bad)), io.Discard); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
}

func TestShellKeychainAsksTheAppAndWaitsForTheReply(t *testing.T) {
	outR, outW := io.Pipe()
	inR, inW := io.Pipe()
	k := &shellKeychain{out: outW, waiting: map[int]chan string{}, timeout: 2 * time.Second}
	done := make(chan struct{})
	go k.replies(inR, func() { close(done) })
	go func() {
		sc := bufio.NewScanner(outR)
		for sc.Scan() {
			line := strings.TrimPrefix(sc.Text(), desktopPrefix)
			var req struct {
				ID  int    `json:"id"`
				Op  string `json:"op"`
				Key string `json:"key"`
			}
			if err := json.Unmarshal([]byte(line), &req); err != nil {
				t.Errorf("request %q: %v", line, err)
				return
			}
			reply := map[string]any{"id": req.ID}
			if req.Op == "remember" && req.Key == "" {
				reply["error"] = "no key"
			}
			if req.Op == "forget" {
				reply["error"] = "denied by the user"
			}
			data, _ := json.Marshal(reply)
			inW.Write(append(data, '\n'))
		}
	}()
	if err := k.Remember(bytes.Repeat([]byte{1}, vaultKeyLen)); err != nil {
		t.Fatalf("remember: %v", err)
	}
	if err := k.Forget(); err == nil || err.Error() != "denied by the user" {
		t.Fatalf("forget: %v", err)
	}
	inW.Close()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("closing stdin did not stop the server")
	}
	k.timeout = 50 * time.Millisecond
	if err := k.Forget(); err == nil {
		t.Fatal("a silent app must time out")
	}
}
