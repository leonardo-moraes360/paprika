package httpsig

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	SchemeCavage  = "cavage"
	SchemeRFC9421 = "rfc9421"
	DefaultSkew   = time.Hour
	signatureName = "sig1"
)

var (
	ErrNoSignature  = errors.New("httpsig: request is not signed")
	ErrBadSignature = errors.New("httpsig: signature does not verify")
	ErrStale        = errors.New("httpsig: signature is outside the accepted time window")
)

type Signer struct {
	KeyID string
	Key   crypto.Signer
	Now   func() time.Time
}

type KeyResolver func(ctx context.Context, keyID string) (crypto.PublicKey, error)

type Verifier struct {
	Resolve KeyResolver
	Now     func() time.Time
	MaxSkew time.Duration
	Scheme  string
}

type Verified struct {
	KeyID      string
	Scheme     string
	Components []string
}

func (s Signer) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s Signer) SignCavage(req *http.Request, body []byte) error {
	if req.Header.Get("Date") == "" {
		req.Header.Set("Date", s.now().UTC().Format(http.TimeFormat))
	}
	headers := []string{"(request-target)", "host", "date"}
	if body != nil {
		req.Header.Set("Digest", DigestHeader(body))
		headers = append(headers, "digest")
		if req.Header.Get("Content-Type") != "" {
			headers = append(headers, "content-type")
		}
	}
	base, err := cavageBase(req, headers)
	if err != nil {
		return err
	}
	sig, alg, err := s.sign([]byte(base))
	if err != nil {
		return err
	}
	if alg == "ed25519" {
		alg = "hs2019"
	} else {
		alg = "rsa-sha256"
	}
	req.Header.Set("Signature", fmt.Sprintf(`keyId=%q,algorithm=%q,headers=%q,signature=%q`,
		s.KeyID, alg, strings.Join(headers, " "), base64.StdEncoding.EncodeToString(sig)))
	return nil
}

func (s Signer) SignRFC9421(req *http.Request, body []byte) error {
	components := []string{"@method", "@target-uri"}
	if body != nil {
		req.Header.Set("Content-Digest", ContentDigest(body))
		components = append(components, "content-digest")
	}
	quoted := make([]string, len(components))
	for i, c := range components {
		quoted[i] = strconv.Quote(c)
	}
	params := fmt.Sprintf("(%s);created=%d;keyid=%q", strings.Join(quoted, " "), s.now().Unix(), s.KeyID)
	base, err := rfc9421Base(req, components, params, schemeOf(req, ""))
	if err != nil {
		return err
	}
	sig, _, err := s.sign([]byte(base))
	if err != nil {
		return err
	}
	req.Header.Set("Signature-Input", signatureName+"="+params)
	req.Header.Set("Signature", signatureName+"=:"+base64.StdEncoding.EncodeToString(sig)+":")
	return nil
}

func (s Signer) sign(msg []byte) ([]byte, string, error) {
	switch k := s.Key.(type) {
	case ed25519.PrivateKey:
		return ed25519.Sign(k, msg), "ed25519", nil
	case *rsa.PrivateKey:
		sum := sha256.Sum256(msg)
		sig, err := rsa.SignPKCS1v15(rand.Reader, k, crypto.SHA256, sum[:])
		return sig, "rsa", err
	}
	return nil, "", fmt.Errorf("httpsig: unsupported key %T", s.Key)
}

func (v Verifier) Verify(ctx context.Context, req *http.Request, body []byte) (Verified, error) {
	if req.Header.Get("Signature-Input") != "" {
		return v.verifyRFC9421(ctx, req, body)
	}
	if req.Header.Get("Signature") != "" {
		return v.verifyCavage(ctx, req, body)
	}
	return Verified{}, ErrNoSignature
}

func (v Verifier) now() time.Time {
	if v.Now != nil {
		return v.Now()
	}
	return time.Now()
}

func (v Verifier) skew() time.Duration {
	if v.MaxSkew > 0 {
		return v.MaxSkew
	}
	return DefaultSkew
}

func (v Verifier) fresh(t time.Time) bool {
	d := v.now().Sub(t)
	return d <= v.skew() && d >= -v.skew()
}

func (v Verifier) verifyCavage(ctx context.Context, req *http.Request, body []byte) (Verified, error) {
	fields := parseCavage(req.Header.Get("Signature"))
	keyID, sigB64 := fields["keyid"], fields["signature"]
	if keyID == "" || sigB64 == "" {
		return Verified{}, errors.New("httpsig: Signature lacks keyId or signature")
	}
	headers := strings.Fields(strings.ToLower(fields["headers"]))
	if len(headers) == 0 {
		headers = []string{"date"}
	}
	if err := requireCovered(headers, []string{"(request-target)", "host"}); err != nil {
		return Verified{}, err
	}
	if err := v.cavageTime(req, headers, fields); err != nil {
		return Verified{}, err
	}
	if len(body) > 0 || req.Method == http.MethodPost {
		if err := requireCovered(headers, []string{"digest"}); err != nil {
			return Verified{}, err
		}
		if err := checkDigestHeader(req.Header.Get("Digest"), body); err != nil {
			return Verified{}, err
		}
	}
	base, err := cavageBaseWith(req, headers, fields)
	if err != nil {
		return Verified{}, err
	}
	sig, err := base64.StdEncoding.DecodeString(sigB64)
	if err != nil {
		return Verified{}, ErrBadSignature
	}
	if err := v.check(ctx, keyID, []byte(base), sig); err != nil {
		return Verified{}, err
	}
	return Verified{KeyID: keyID, Scheme: SchemeCavage, Components: headers}, nil
}

func (v Verifier) cavageTime(req *http.Request, headers []string, fields map[string]string) error {
	if contains(headers, "(created)") {
		n, err := strconv.ParseInt(fields["created"], 10, 64)
		if err != nil || !v.fresh(time.Unix(n, 0)) {
			return ErrStale
		}
		return nil
	}
	if !contains(headers, "date") {
		return errors.New("httpsig: signature covers neither date nor (created)")
	}
	t, err := http.ParseTime(req.Header.Get("Date"))
	if err != nil || !v.fresh(t) {
		return ErrStale
	}
	return nil
}

func (v Verifier) verifyRFC9421(ctx context.Context, req *http.Request, body []byte) (Verified, error) {
	inputs, err := parseDictionary(req.Header.Get("Signature-Input"))
	if err != nil {
		return Verified{}, fmt.Errorf("httpsig: Signature-Input: %w", err)
	}
	sigs, err := parseDictionary(req.Header.Get("Signature"))
	if err != nil {
		return Verified{}, fmt.Errorf("httpsig: Signature: %w", err)
	}
	for _, in := range inputs {
		if !in.inner {
			continue
		}
		for _, sg := range sigs {
			if sg.name == in.name && sg.bytes != nil {
				return v.verifyOne(ctx, req, body, in, sg.bytes)
			}
		}
	}
	return Verified{}, ErrNoSignature
}

func (v Verifier) verifyOne(ctx context.Context, req *http.Request, body []byte, in sfMember, sig []byte) (Verified, error) {
	keyID := in.params["keyid"]
	if keyID == "" {
		return Verified{}, errors.New("httpsig: Signature-Input lacks keyid")
	}
	if !contains(in.items, "@method") {
		return Verified{}, errors.New("httpsig: signature does not cover @method")
	}
	if !contains(in.items, "@target-uri") && (!contains(in.items, "@authority") || !contains(in.items, "@path")) {
		return Verified{}, errors.New("httpsig: signature covers neither @target-uri nor @authority and @path")
	}
	created, ok := paramInt(in.params, "created")
	if !ok || !v.fresh(time.Unix(created, 0)) {
		return Verified{}, ErrStale
	}
	if exp, ok := paramInt(in.params, "expires"); ok && v.now().After(time.Unix(exp, 0)) {
		return Verified{}, ErrStale
	}
	if len(body) > 0 {
		if !contains(in.items, "content-digest") {
			return Verified{}, errors.New("httpsig: signature does not cover content-digest")
		}
		if err := checkContentDigest(req.Header.Get("Content-Digest"), body); err != nil {
			return Verified{}, err
		}
	}
	base, err := rfc9421Base(req, in.items, in.raw, schemeOf(req, v.Scheme))
	if err != nil {
		return Verified{}, err
	}
	if err := v.check(ctx, keyID, []byte(base), sig); err != nil {
		return Verified{}, err
	}
	return Verified{KeyID: keyID, Scheme: SchemeRFC9421, Components: in.items}, nil
}

func (v Verifier) check(ctx context.Context, keyID string, msg, sig []byte) error {
	if v.Resolve == nil {
		return errors.New("httpsig: no key resolver")
	}
	pub, err := v.Resolve(ctx, keyID)
	if err != nil {
		return fmt.Errorf("httpsig: resolve %s: %w", keyID, err)
	}
	switch k := pub.(type) {
	case ed25519.PublicKey:
		if ed25519.Verify(k, msg, sig) {
			return nil
		}
	case *rsa.PublicKey:
		sum := sha256.Sum256(msg)
		if rsa.VerifyPKCS1v15(k, crypto.SHA256, sum[:], sig) == nil {
			return nil
		}
	default:
		return fmt.Errorf("httpsig: unsupported key %T", pub)
	}
	return ErrBadSignature
}

func cavageBase(req *http.Request, headers []string) (string, error) {
	return cavageBaseWith(req, headers, nil)
}

func cavageBaseWith(req *http.Request, headers []string, fields map[string]string) (string, error) {
	lines := make([]string, 0, len(headers))
	for _, h := range headers {
		switch h {
		case "(request-target)":
			lines = append(lines, h+": "+strings.ToLower(req.Method)+" "+req.URL.RequestURI())
		case "(created)", "(expires)":
			lines = append(lines, h+": "+fields[strings.Trim(h, "()")])
		case "host":
			lines = append(lines, "host: "+hostOf(req))
		default:
			vals := req.Header.Values(h)
			if len(vals) == 0 {
				return "", fmt.Errorf("httpsig: signed header %q is missing", h)
			}
			lines = append(lines, h+": "+strings.Join(trimAll(vals), ", "))
		}
	}
	return strings.Join(lines, "\n"), nil
}

func rfc9421Base(req *http.Request, components []string, params, scheme string) (string, error) {
	var b strings.Builder
	for _, c := range components {
		val, err := componentValue(req, c, scheme)
		if err != nil {
			return "", err
		}
		b.WriteString(strconv.Quote(c) + ": " + val + "\n")
	}
	b.WriteString(`"@signature-params": ` + params)
	return b.String(), nil
}

func componentValue(req *http.Request, c, scheme string) (string, error) {
	switch c {
	case "@method":
		return req.Method, nil
	case "@target-uri":
		return scheme + "://" + hostOf(req) + req.URL.RequestURI(), nil
	case "@authority":
		return strings.ToLower(hostOf(req)), nil
	case "@scheme":
		return scheme, nil
	case "@path":
		if req.URL.Path == "" {
			return "/", nil
		}
		return req.URL.EscapedPath(), nil
	case "@query":
		return "?" + req.URL.RawQuery, nil
	case "@request-target":
		return req.URL.RequestURI(), nil
	}
	if strings.HasPrefix(c, "@") {
		return "", fmt.Errorf("httpsig: unsupported component %q", c)
	}
	vals := req.Header.Values(c)
	if c == "host" && len(vals) == 0 {
		return hostOf(req), nil
	}
	if c == "content-length" && len(vals) == 0 && req.ContentLength >= 0 {
		return strconv.FormatInt(req.ContentLength, 10), nil
	}
	if len(vals) == 0 {
		return "", fmt.Errorf("httpsig: signed header %q is missing", c)
	}
	return strings.Join(trimAll(vals), ", "), nil
}

func hostOf(req *http.Request) string {
	if h := req.Header.Get("Host"); h != "" {
		return h
	}
	if req.Host != "" {
		return req.Host
	}
	return req.URL.Host
}

func schemeOf(req *http.Request, override string) string {
	switch {
	case override != "":
		return override
	case req.URL.Scheme != "":
		return req.URL.Scheme
	case req.TLS != nil:
		return "https"
	}
	return "http"
}

func parseCavage(s string) map[string]string {
	out := map[string]string{}
	for s != "" {
		eq := strings.IndexByte(s, '=')
		if eq < 0 {
			break
		}
		k := strings.ToLower(strings.TrimSpace(s[:eq]))
		s = s[eq+1:]
		var v string
		if strings.HasPrefix(s, `"`) {
			end := strings.IndexByte(s[1:], '"')
			if end < 0 {
				break
			}
			v, s = s[1:end+1], s[end+2:]
		} else {
			end := strings.IndexByte(s, ',')
			if end < 0 {
				end = len(s)
			}
			v, s = s[:end], s[end:]
		}
		out[k] = v
		s = strings.TrimPrefix(strings.TrimSpace(s), ",")
	}
	return out
}

func requireCovered(headers, need []string) error {
	for _, n := range need {
		if !contains(headers, n) {
			return fmt.Errorf("httpsig: signature does not cover %s", n)
		}
	}
	return nil
}

func contains(list []string, s string) bool {
	return slices.Contains(list, s)
}

func trimAll(vals []string) []string {
	out := make([]string, len(vals))
	for i, v := range vals {
		out[i] = strings.TrimSpace(v)
	}
	return out
}

func ParsePublicKeyPEM(data string) (crypto.PublicKey, error) {
	block, _ := pem.Decode([]byte(data))
	if block == nil {
		return nil, errors.New("httpsig: no PEM block")
	}
	switch block.Type {
	case "PUBLIC KEY":
		return x509.ParsePKIXPublicKey(block.Bytes)
	case "RSA PUBLIC KEY":
		return x509.ParsePKCS1PublicKey(block.Bytes)
	}
	return nil, fmt.Errorf("httpsig: unsupported PEM block %q", block.Type)
}

func PublicKeyPEM(pub crypto.PublicKey) (string, error) {
	der, err := x509.MarshalPKIXPublicKey(pub)
	if err != nil {
		return "", err
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})), nil
}
