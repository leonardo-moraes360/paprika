package server

import (
	"fmt"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func liveHeap() int64 {
	runtime.GC()
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return int64(m.HeapInuse)
}

func importCopies(t *testing.T, s *Store, raw []byte, n int) []string {
	t.Helper()
	var ids []string
	for k := range n {
		v, err := jsonv.Parse([]byte(strings.Replace(string(raw), `"id":"perfworst1"`, fmt.Sprintf(`"id":"copy%d"`, k), 1)))
		if err != nil {
			t.Fatal(err)
		}
		info, err := s.ImportWorkspace(v, fmt.Sprintf("Copy %d", k), "user")
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, info.ID)
	}
	return ids
}

// PAP-A-118: every workspace read used to stay in memory for good, so the heap grew with each one an agent or a tab opened.
func TestAsideWorkspacesAreBounded(t *testing.T) {
	wc := buildWorstCase(4000, 1000, 4, 200)
	s := openWorst(t, wc)
	defer s.Close()
	ids := importCopies(t, s, wc.raw, 6)
	write := func(id string, i int) {
		op := parseOp(t, fmt.Sprintf(`{"op":"update","id":"%s","props":{"opacity":%v}}`, wc.textID, 0.2+float64(i%5)/10))
		if _, _, err := s.ApplyIn(id, []any{op}, "agent:x", "w", ""); err != nil {
			t.Fatal(err)
		}
	}
	var heapAt3 int64
	for i, id := range ids {
		if _, err := s.ReadWorkspace(id); err != nil {
			t.Fatal(err)
		}
		write(id, i)
		if len(s.aside) > maxAside {
			t.Fatalf("after reading %d workspaces, %d are kept aside (max %d)", i+1, len(s.aside), maxAside)
		}
		if i == 2 {
			heapAt3 = liveHeap()
		}
	}
	if heap := liveHeap(); heap > heapAt3*5/4 {
		t.Fatalf("heap grew from %d MiB (3 workspaces read) to %d MiB (6 read): workspaces are not released", heapAt3>>20, heap>>20)
	}

	head, err := s.ReadWorkspace(ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if got := core.GetNode(head.Doc, wc.textID).Num("opacity"); got != 0.2 {
		t.Fatalf("a workspace read back from the database lost its write: opacity %v", got)
	}
	if !head.CanUndo {
		t.Fatal("a workspace read back from the database lost its undo history")
	}
}

func TestIdleAsideWorkspacesGoBackToTheDatabase(t *testing.T) {
	wc := buildWorstCase(2000, 500, 4, 50)
	s := openWorst(t, wc)
	defer s.Close()
	ids := importCopies(t, s, wc.raw, 2)
	for _, id := range ids {
		if _, err := s.ReadWorkspace(id); err != nil {
			t.Fatal(err)
		}
	}
	s.mu.Lock()
	s.aside[ids[0]].used = time.Now().Add(-asideIdle - time.Second)
	s.mu.Unlock()
	if n := s.dropIdleAside(time.Now()); n != 1 {
		t.Fatalf("dropped %d idle workspaces, want 1", n)
	}
	if _, ok := s.aside[ids[1]]; !ok {
		t.Fatal("a recently read workspace was dropped")
	}
	if _, err := s.ReadWorkspace(ids[0]); err != nil {
		t.Fatal(err)
	}
}
