package server

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

var modernProtocolVersions = []string{"2026-07-28"}

const (
	metaProtocolVersion    = "io.modelcontextprotocol/protocolVersion"
	metaClientInfo         = "io.modelcontextprotocol/clientInfo"
	metaClientCapabilities = "io.modelcontextprotocol/clientCapabilities"
	metaServerInfo         = "io.modelcontextprotocol/serverInfo"

	codeHeaderMismatch     = -32020
	codeUnsupportedVersion = -32022

	contractTTLMs = 3_600_000
)

func knownProtocolVersions() []any {
	out := make([]any, 0, len(modernProtocolVersions)+len(supportedProtocolVersions))
	for _, v := range modernProtocolVersions {
		out = append(out, v)
	}
	for _, v := range supportedProtocolVersions {
		out = append(out, v)
	}
	return out
}

func unsupportedVersion(id any, requested string) *jsonv.Object {
	res := rpcError(id, codeUnsupportedVersion, "Unsupported protocol version")
	res.Obj("error").Set("data", jsonv.NewObject("supported", knownProtocolVersions(), "requested", requested))
	return res
}

func completeResult(id any, result *jsonv.Object) *jsonv.Object {
	result.Set("resultType", "complete")
	meta := result.Obj("_meta")
	if meta == nil {
		meta = jsonv.NewObject()
		result.Set("_meta", meta)
	}
	meta.Set(metaServerInfo, serverInfo())
	return rpcResult(id, result)
}

func (m *MCP) HandleModern(ctx context.Context, o *jsonv.Object) (*jsonv.Object, int) {
	id, hasID := o.Get("id")
	if !hasID {
		return nil, http.StatusAccepted
	}
	params := o.Obj("params")
	meta := params.Obj("_meta")
	version, ok := meta.Get(metaProtocolVersion)
	vs, isStr := version.(string)
	if !ok || !isStr || vs == "" {
		return rpcError(id, codeInvalidParams, "Invalid params: _meta must carry "+metaProtocolVersion), http.StatusBadRequest
	}
	if !slices.Contains(modernProtocolVersions, vs) {
		return unsupportedVersion(id, vs), http.StatusBadRequest
	}
	if meta.Obj(metaClientCapabilities) == nil {
		return rpcError(id, codeInvalidParams, "Invalid params: _meta must carry "+metaClientCapabilities), http.StatusBadRequest
	}
	if name := meta.Obj(metaClientInfo).Str("name"); name != "" {
		m.SetClient(name)
	}
	switch o.Str("method") {
	case "server/discover":
		res := jsonv.NewObject("supportedVersions", knownProtocolVersions(), "capabilities", mcpContract.Capabilities)
		if mcpContract.Instructions != "" {
			res.Set("instructions", mcpContract.Instructions)
		}
		res.Set("ttlMs", float64(contractTTLMs))
		res.Set("cacheScope", "public")
		return completeResult(id, res), http.StatusOK
	case "tools/list":
		if cur, has := params.Get("cursor"); has && cur != nil {
			if s, ok := cur.(string); !ok || s != "" {
				return rpcError(id, codeInvalidParams, "Invalid cursor"), http.StatusBadRequest
			}
		}
		return completeResult(id, jsonv.NewObject("tools", mcpContract.Tools, "ttlMs", float64(contractTTLMs), "cacheScope", "public")), http.StatusOK
	case "tools/call":
		name, ok := params.Get("name")
		ns, isStr := name.(string)
		if !ok || !isStr {
			return rpcError(id, codeInvalidParams, "Invalid params: tools/call needs a name"), http.StatusBadRequest
		}
		if !m.hasTool(ns) {
			return rpcError(id, codeInvalidParams, "Unknown tool: "+ns), http.StatusOK
		}
		args, present := params.Get("arguments")
		return completeResult(id, m.CallTool(ctx, ns, args, present)), http.StatusOK
	}
	return rpcError(id, codeMethodNotFound, "Method not found"), http.StatusNotFound
}

func isModernRequest(header string, o *jsonv.Object) bool {
	if slices.Contains(modernProtocolVersions, header) {
		return true
	}
	return o.Str("method") != "initialize" && o.Obj("params").Obj("_meta").Has(metaProtocolVersion)
}

func encodeHeaderValue(v string) string {
	needsEncode := (strings.HasPrefix(v, "=?base64?") && strings.HasSuffix(v, "?=")) || strings.TrimSpace(v) != v
	if !needsEncode {
		for _, c := range []byte(v) {
			if c < 0x20 || c > 0x7e {
				needsEncode = true
				break
			}
		}
	}
	if needsEncode {
		return "=?base64?" + base64.StdEncoding.EncodeToString([]byte(v)) + "?="
	}
	return v
}

func decodeHeaderValue(v string) (string, bool) {
	if strings.HasPrefix(v, "=?base64?") && strings.HasSuffix(v, "?=") && len(v) >= len("=?base64??=") {
		b, err := base64.StdEncoding.DecodeString(v[len("=?base64?") : len(v)-len("?=")])
		if err != nil || !utf8.Valid(b) {
			return "", false
		}
		return string(b), true
	}
	for _, c := range []byte(v) {
		if (c < 0x20 || c > 0x7e) && c != '\t' {
			return "", false
		}
	}
	return v, true
}

func modernHeaderMismatch(r *http.Request, o *jsonv.Object) string {
	if _, hasID := o.Get("id"); !hasID {
		return ""
	}
	method := o.Str("method")
	got := r.Header.Get("Mcp-Method")
	if got == "" {
		return "missing Mcp-Method header"
	}
	if got != method {
		return fmt.Sprintf("Mcp-Method header value %q does not match body value %q", got, method)
	}
	if method == "tools/call" {
		raw := r.Header.Get("Mcp-Name")
		if raw == "" {
			return "missing Mcp-Name header"
		}
		name, ok := decodeHeaderValue(raw)
		if !ok {
			return "Mcp-Name header value is not valid"
		}
		if body := o.Obj("params").Str("name"); name != body {
			return fmt.Sprintf("Mcp-Name header value %q does not match body value %q", name, body)
		}
	}
	return ""
}

func writeRPC(w http.ResponseWriter, status int, body *jsonv.Object) {
	if body == nil {
		w.WriteHeader(status)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	io.WriteString(w, jsonv.Stringify(body, ""))
}

func serveModernHTTP(w http.ResponseWriter, r *http.Request, m *MCP, o *jsonv.Object) {
	if id, hasID := o.Get("id"); hasID {
		header := r.Header.Get("Mcp-Protocol-Version")
		if body, ok := o.Obj("params").Obj("_meta").Get(metaProtocolVersion); ok {
			if header == "" {
				writeRPC(w, http.StatusBadRequest, rpcError(id, codeHeaderMismatch, "Header mismatch: missing MCP-Protocol-Version header"))
				return
			}
			bs, isStr := body.(string)
			if !isStr || bs != header {
				writeRPC(w, http.StatusBadRequest, rpcError(id, codeHeaderMismatch, fmt.Sprintf("Header mismatch: MCP-Protocol-Version header value %q does not match body value %q", header, bs)))
				return
			}
			if !slices.Contains(modernProtocolVersions, bs) {
				writeRPC(w, http.StatusBadRequest, unsupportedVersion(id, bs))
				return
			}
		}
	}
	if msg := modernHeaderMismatch(r, o); msg != "" {
		id, _ := o.Get("id")
		writeRPC(w, http.StatusBadRequest, rpcError(id, codeHeaderMismatch, "Header mismatch: "+msg))
		return
	}
	body, status := m.HandleModern(r.Context(), o)
	writeRPC(w, status, body)
}
