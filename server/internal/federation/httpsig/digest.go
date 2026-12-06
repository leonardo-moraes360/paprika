package httpsig

import (
	"crypto/sha256"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"hash"
	"strings"
)

var ErrDigestMismatch = errors.New("httpsig: body does not match its digest")

func DigestHeader(body []byte) string {
	sum := sha256.Sum256(body)
	return "SHA-256=" + base64.StdEncoding.EncodeToString(sum[:])
}

func ContentDigest(body []byte) string {
	sum := sha256.Sum256(body)
	return "sha-256=:" + base64.StdEncoding.EncodeToString(sum[:]) + ":"
}

func checkDigestHeader(value string, body []byte) error {
	for part := range strings.SplitSeq(value, ",") {
		alg, enc, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		h := digestHash(strings.ToLower(alg))
		if h == nil {
			continue
		}
		return compareDigest(h, body, enc)
	}
	return fmt.Errorf("httpsig: no supported algorithm in Digest %q", value)
}

func checkContentDigest(value string, body []byte) error {
	dict, err := parseDictionary(value)
	if err != nil {
		return fmt.Errorf("httpsig: Content-Digest: %w", err)
	}
	for _, m := range dict {
		h := digestHash(m.name)
		if h == nil || m.bytes == nil {
			continue
		}
		return compareDigest(h, body, base64.StdEncoding.EncodeToString(m.bytes))
	}
	return fmt.Errorf("httpsig: no supported algorithm in Content-Digest %q", value)
}

func digestHash(alg string) hash.Hash {
	switch alg {
	case "sha-256":
		return sha256.New()
	case "sha-512":
		return sha512.New()
	}
	return nil
}

func compareDigest(h hash.Hash, body []byte, enc string) error {
	want, err := base64.StdEncoding.DecodeString(enc)
	if err != nil {
		return fmt.Errorf("httpsig: digest is not base64: %w", err)
	}
	h.Write(body)
	if subtle.ConstantTimeCompare(h.Sum(nil), want) != 1 {
		return ErrDigestMismatch
	}
	return nil
}
