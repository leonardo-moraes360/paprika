package totp

import (
	"encoding/base32"
	"strings"
	"testing"
	"time"
)

func TestRFC6238Vectors(t *testing.T) {
	secret := []byte("12345678901234567890")
	cases := map[int64]string{59: "287082", 1111111109: "081804", 1111111111: "050471", 1234567890: "005924", 2000000000: "279037", 20000000000: "353130"}
	for unix, want := range cases {
		if got := Code(secret, Step(time.Unix(unix, 0))); got != want {
			t.Errorf("%d: %s, want %s", unix, got, want)
		}
	}
}

func TestVerifyWindowAndReplay(t *testing.T) {
	secret := NewSecret()
	now := time.Unix(1_800_000_000, 0)
	cur := Code(secret, Step(now))
	step, ok := Verify(secret, cur[:3]+" "+cur[3:], now, 0)
	if !ok || step != Step(now) {
		t.Fatal("current code refused")
	}
	if _, ok := Verify(secret, cur, now, step); ok {
		t.Fatal("a used code was accepted again")
	}
	prev := Code(secret, Step(now)-1)
	if _, ok := Verify(secret, prev, now, 0); !ok {
		t.Fatal("previous step refused")
	}
	old := Code(secret, Step(now)-3)
	if _, ok := Verify(secret, old, now, 0); ok && old != cur && old != prev {
		t.Fatal("an old code was accepted")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef"} {
		if _, ok := Verify(secret, bad, now, 0); ok {
			t.Fatalf("%q accepted", bad)
		}
	}
}

func TestURI(t *testing.T) {
	seed := []byte("12345678901234567890")
	decoded, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(Encode(seed))
	if err != nil || string(decoded) != string(seed) {
		t.Fatalf("encode round trip: %v", err)
	}
	u := URI(seed, "Leonardo", "Paprika")
	if !strings.HasPrefix(u, "otpauth://totp/Paprika:Leonardo?") || !strings.Contains(u, "secret="+Encode(seed)) || !strings.Contains(u, "issuer=Paprika") {
		t.Fatal(u)
	}
	if len(Encode(NewSecret())) != 32 {
		t.Fatal("secret length")
	}
}
