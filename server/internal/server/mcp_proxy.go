package server

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type StdioProxy struct {
	URL    string
	Token  string
	Client *http.Client
}

func (p StdioProxy) client() *http.Client {
	if p.Client != nil {
		return p.Client
	}
	return &http.Client{Timeout: 10 * time.Minute}
}

func (p StdioProxy) Serve(ctx context.Context, in io.Reader, out io.Writer) error {
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 64*1024), maxBody+1024)
	var (
		wmu     sync.Mutex
		session string
	)
	write := func(data []byte) {
		wmu.Lock()
		defer wmu.Unlock()
		_, _ = out.Write(append(bytes.TrimSpace(data), '\n'))
	}
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		raw, err := jsonv.Parse(line)
		if err != nil {
			write([]byte(jsonv.Stringify(rpcError(nil, codeParseError, "Parse error"), "")))
			continue
		}
		var id any
		if o, ok := raw.(*jsonv.Object); ok {
			id, _ = o.Get("id")
		}
		body, sid, err := p.post(ctx, line, session)
		if sid != "" {
			session = sid
		}
		if err != nil {
			if id != nil {
				write([]byte(jsonv.Stringify(rpcError(id, -32603, err.Error()), "")))
			}
			continue
		}
		if len(bytes.TrimSpace(body)) > 0 {
			write(withID(body, id))
		}
	}
	return sc.Err()
}

func (p StdioProxy) post(ctx context.Context, body []byte, session string) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.URL, bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("User-Agent", "paprika-mcp-stdio/"+Version)
	if p.Token != "" {
		req.Header.Set("Authorization", "Bearer "+p.Token)
	}
	if session != "" {
		req.Header.Set("Mcp-Session-Id", session)
	}
	res, err := p.client().Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("the Paprika server at %s is not answering: %v", p.URL, err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, maxBody+1))
	if err != nil {
		return nil, "", err
	}
	sid := res.Header.Get("Mcp-Session-Id")
	if strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
		data = sseData(data)
	}
	if res.StatusCode == http.StatusAccepted {
		return nil, sid, nil
	}
	if res.StatusCode >= 400 && !jsonRPCBody(data) {
		return nil, sid, fmt.Errorf("the Paprika server answered %s", res.Status)
	}
	return data, sid, nil
}

func jsonRPCBody(data []byte) bool {
	v, err := jsonv.Parse(data)
	if err != nil {
		return false
	}
	o, ok := v.(*jsonv.Object)
	return ok && o.Str("jsonrpc") == "2.0"
}

func sseData(data []byte) []byte {
	var out [][]byte
	for line := range bytes.SplitSeq(data, []byte("\n")) {
		if rest, ok := bytes.CutPrefix(bytes.TrimRight(line, "\r"), []byte("data:")); ok {
			out = append(out, bytes.TrimSpace(rest))
		}
	}
	return bytes.Join(out, []byte("\n"))
}

func withID(body []byte, id any) []byte {
	if id == nil {
		return body
	}
	v, err := jsonv.Parse(body)
	if err != nil {
		return body
	}
	o, ok := v.(*jsonv.Object)
	if !ok {
		return body
	}
	if cur, has := o.Get("id"); has && cur != nil {
		return body
	}
	o.Set("id", id)
	return []byte(jsonv.Stringify(o, ""))
}
