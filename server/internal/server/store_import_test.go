package server

import "testing"

func countHistorySteps(t *testing.T, s *Store, docID string) int {
	t.Helper()
	var n int
	if err := s.DB().QueryRow(`SELECT COUNT(*) FROM history_steps WHERE doc_id = ?`, docID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestImportReplaceClearsRecordedSteps(t *testing.T) {
	s, path := authorStore(t)
	fill(t, s, "agent:claude", "r1", "#111111")
	if ok, err := s.Undo("agent:claude"); err != nil || !ok {
		t.Fatalf("undo: %v %v", ok, err)
	}
	if ok, err := s.Redo("user"); err != nil || !ok {
		t.Fatalf("redo: %v %v", ok, err)
	}
	id := s.DocID()
	if n := countHistorySteps(t, s, id); n != 2 {
		t.Fatalf("history_steps before import: %d, want 2", n)
	}
	raw, err := ExportDocument(s.DB(), id)
	if err != nil {
		t.Fatal(err)
	}
	other, err := OpenDB(path)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	if _, err := ImportDocument(other, []byte(raw), true); err != nil {
		t.Fatal(err)
	}
	if n := countHistorySteps(t, s, id); n != 0 {
		t.Fatalf("history_steps after import --replace: %d, want 0", n)
	}
	if reloaded, err := s.ReloadIfChanged(); err != nil || !reloaded {
		t.Fatalf("the running store sees the import: %v %v", reloaded, err)
	}
	v, err := s.HistoryViewIn("", 50)
	if err != nil {
		t.Fatal(err)
	}
	if len(v.Steps) != 0 || len(v.Entries) != 0 || len(v.Redo) != 0 {
		t.Fatalf("history after import --replace: %+v", v)
	}
	if s.CanUndo() || s.CanRedo() {
		t.Fatal("nothing to undo or redo after import --replace")
	}
}
