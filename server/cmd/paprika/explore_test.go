package main

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestExploreCommands(t *testing.T) {
	fixedEnv(t)
	db := filepath.Join(t.TempDir(), "paprika.db")
	lib := publishLibrary(t, db)
	exp := func(o exploreOptions, in string) (string, string, error) {
		var out, errOut bytes.Buffer
		o.DB = db
		err := runExplore(o, strings.NewReader(in), &out, &errOut)
		return out.String(), errOut.String(), err
	}
	status := func() map[string]any {
		t.Helper()
		out, _, err := exp(exploreOptions{Action: "status"}, "")
		var s map[string]any
		if err != nil || json.Unmarshal([]byte(out), &s) != nil {
			t.Fatalf("status: %s %v", out, err)
		}
		return s
	}

	if s := status(); s["on"] != false || s["consent"] != nil {
		t.Fatalf("off by default: %v", s)
	}
	if _, msg, err := exp(exploreOptions{Action: "consent"}, "sim\n"); err == nil || !strings.Contains(msg, "tópico") {
		t.Fatalf("without the phrase nothing is turned on: %v %s", err, msg)
	}
	t.Setenv("PAPRIKA_EXPLORE", "off")
	if _, _, err := exp(exploreOptions{Action: "consent"}, "Entendo os riscos\n"); err == nil || !strings.Contains(err.Error(), "travado") {
		t.Fatalf("the env var locks it off: %v", err)
	}
	t.Setenv("PAPRIKA_EXPLORE", "")
	if _, _, err := exp(exploreOptions{Action: "consent"}, "Entendo os riscos\n"); err != nil {
		t.Fatal(err)
	}
	if s := status(); s["on"] != true {
		t.Fatalf("on after consent: %v", s)
	}
	// Explore consent does not turn federation on.
	var out, errOut bytes.Buffer
	if err := runFederation(federationOptions{DB: db, Action: "status"}, strings.NewReader(""), &out, &errOut); err != nil || !strings.Contains(out.String(), `"on": false`) {
		t.Fatalf("federation stays off: %s %v", out.String(), err)
	}

	if _, _, err := exp(exploreOptions{Action: "publish", Library: lib, Tags: []string{"Não Vale"}}, ""); err == nil || !strings.Contains(err.Error(), "--tags") {
		t.Fatalf("bad tag: %v", err)
	}
	if _, _, err := exp(exploreOptions{Action: "publish", Library: "nope"}, ""); err == nil || !strings.Contains(err.Error(), "não existe") {
		t.Fatalf("unknown library: %v", err)
	}
	if _, _, err := exp(exploreOptions{Action: "publish", Library: lib, Tags: []string{"ui"}, License: "MIT"}, ""); err != nil {
		t.Fatal(err)
	}
	if s := status(); len(s["published"].([]any)) != 1 {
		t.Fatalf("published: %v", s)
	}
	if out, _, err := exp(exploreOptions{Action: "list"}, ""); err != nil || strings.TrimSpace(out) != "[]" {
		t.Fatalf("list before hearing anything: %q %v", out, err)
	}
	if _, _, err := exp(exploreOptions{Action: "withdraw", Library: lib}, ""); err != nil {
		t.Fatal(err)
	}
	if _, _, err := exp(exploreOptions{Action: "withdraw", Library: lib}, ""); err == nil || !strings.Contains(err.Error(), "não está anunciada") {
		t.Fatalf("withdraw twice: %v", err)
	}
	if _, _, err := exp(exploreOptions{Action: "off"}, ""); err != nil {
		t.Fatal(err)
	}
	if s := status(); s["on"] != false {
		t.Fatalf("off: %v", s)
	}
}
