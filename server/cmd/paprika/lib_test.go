package main

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func publishLibrary(t *testing.T, db string) string {
	t.Helper()
	s, err := server.OpenStore(db, server.OpenOptions{Poll: -1})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	m := server.NewMCP(s, "agent:test", nil)
	call := func(name string, args *jsonv.Object) *jsonv.Object {
		r := m.CallTool(context.Background(), name, args, true)
		if r.Bool("isError") {
			t.Fatalf("%s: %v", name, jsonv.Stringify(r, ""))
		}
		return r.Obj("structuredContent")
	}
	lib := call("create_library", jsonv.NewObject("name", "Marca")).Obj("library").Str("id")
	call("create_nodes", jsonv.NewObject("workspaceId", lib, "nodes", []any{
		jsonv.NewObject("type", "frame", "id", "btn", "name", "Botão", "width", 80.0, "height", 32.0, "component", true),
	}))
	if _, err := s.PublishLibrary(lib, "primeira", "user", false); err != nil {
		t.Fatal(err)
	}
	return lib
}

func TestLibExportThenImport(t *testing.T) {
	fixedEnv(t)
	home, other := t.TempDir(), t.TempDir()
	db := filepath.Join(home, "paprika.db")
	lib := publishLibrary(t, db)
	pkg := filepath.Join(home, "marca"+libpkg.Ext)

	var out, errOut bytes.Buffer
	none := strings.NewReader("")
	if err := runLibExport(libExportOptions{DB: db, Library: lib, Out: pkg, License: "MIT", Author: "Leo"}, none, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(out.String()) != pkg {
		t.Fatalf("export prints the file: %q", out.String())
	}
	if !strings.Contains(errOut.String(), "chave de publicador criada") {
		t.Fatalf("the first export says where the key went: %s", errOut.String())
	}
	if info, err := os.Stat(db + libpkg.KeySuffix); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("publisher key: %v", err)
	}
	raw, _ := os.ReadFile(pkg)
	p, err := libpkg.Open(raw)
	if err != nil || p.Manifest.License != "MIT" || p.Manifest.Author != "Leo" || p.Manifest.Version != 1 {
		t.Fatalf("package: %+v %v", p, err)
	}
	errOut.Reset()
	if err := runLibExport(libExportOptions{DB: db, Library: lib, Out: pkg}, none, &out, &errOut); err != nil || strings.Contains(errOut.String(), "criada") {
		t.Fatalf("the second export reuses the key: %v %s", err, errOut.String())
	}

	dst := filepath.Join(other, "paprika.db")
	out.Reset()
	if err := runLibImport(libImportOptions{DB: dst, File: pkg}, none, &out, &errOut); err != nil || strings.TrimSpace(out.String()) != lib {
		t.Fatalf("import prints the library id: %q %v", out.String(), err)
	}
	errOut.Reset()
	if code := execute([]string{"lib", "import", pkg, "--db", dst}, &out, &errOut); code == 0 || !strings.Contains(errOut.String(), "PAP-A-168") {
		t.Fatalf("a second import of the same library is refused: %d %s", code, errOut.String())
	}

	raw[len(raw)/2] ^= 0xff
	bad := filepath.Join(home, "bad"+libpkg.Ext)
	_ = os.WriteFile(bad, raw, 0o644)
	if code := execute([]string{"lib", "import", bad, "--db", filepath.Join(other, "b.db")}, &out, &errOut); code == 0 {
		t.Fatal("a changed package is refused")
	}
}

func TestLibCommandErrors(t *testing.T) {
	fixedEnv(t)
	home := t.TempDir()
	db := filepath.Join(home, "paprika.db")
	lib := publishLibrary(t, db)
	for name, c := range map[string]struct {
		args []string
		want string
	}{
		"no subcommand":   {[]string{"lib"}, "uso: paprika lib"},
		"no id":           {[]string{"lib", "export", "--db", db}, "uso: paprika lib export"},
		"no file":         {[]string{"lib", "import"}, "uso: paprika lib import"},
		"unknown library": {[]string{"lib", "export", "nope", "--db", db}, "não existe"},
		"missing version": {[]string{"lib", "export", lib, "--db", db, "--version", "9"}, "não tem essa versão"},
		"bad license":     {[]string{"lib", "export", lib, "--db", db, "--license", "MIT;x"}, "SPDX"},
		"negative":        {[]string{"lib", "export", lib, "--db", db, "--version", "-1"}, "negativa"},
		"open key":        {[]string{"lib", "export", lib, "--db", db, "--key", writeOpenKey(t, home)}, "chmod 600"},
	} {
		var out, errOut bytes.Buffer
		if code := execute(c.args, &out, &errOut); code == 0 || !strings.Contains(errOut.String(), c.want) {
			t.Errorf("%s: %d %q, want %q", name, code, errOut.String(), c.want)
		}
	}
}

func writeOpenKey(t *testing.T, dir string) string {
	t.Helper()
	p := filepath.Join(dir, "open.key")
	if _, _, err := libpkg.LoadOrCreateKey(p); err != nil {
		t.Fatal(err)
	}
	_ = os.Chmod(p, 0o644)
	return p
}
