package backup

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"filippo.io/age"
)

func waitFor(t *testing.T, s *Schedule, ok func(Status) bool) Status {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if st := s.Status(); ok(st) {
			return st
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("status never matched: %+v", s.Status())
	return Status{}
}

func TestScheduleRunsAtStartAndPlansTheNext(t *testing.T) {
	f := newFixture(t)
	dir := filepath.Join(f.dir, "auto")
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	s := &Schedule{
		Destination: Dir(dir),
		Every:       6 * time.Hour,
		Retention:   DefaultRetention,
		Source:      f.source(),
		Recipient:   func() (*age.HybridRecipient, error) { return f.id.Recipient(), nil },
		Now:         func() time.Time { return now },
	}
	go s.Run(t.Context())
	st := waitFor(t, s, func(st Status) bool { return st.Last != nil && st.Next != nil && st.Next.After(now) })
	if !st.Configured || st.Destination != dir || st.EverySeconds != 6*3600 || !st.Last.OK || st.Last.File != ArchiveName(now) || st.Last.Size == 0 {
		t.Errorf("status = %+v / %+v", st, st.Last)
	}
	if !st.Next.Equal(now.Add(6 * time.Hour)) {
		t.Errorf("next = %v", st.Next)
	}
	archives, err := List(dir)
	must(t, err)
	if len(archives) != 1 {
		t.Errorf("archives = %+v", archives)
	}
}

func TestScheduleWaitsForTheLatestArchive(t *testing.T) {
	f := newFixture(t)
	dir := filepath.Join(f.dir, "auto")
	earlier := time.Date(2026, 12, 5, 8, 0, 0, 0, time.UTC)
	_, err := Create(context.Background(), f.source(), f.id.Recipient(), dir, earlier)
	must(t, err)
	now := earlier.Add(2 * time.Hour)
	var calls atomic.Int32
	s := &Schedule{
		Destination: Dir(dir),
		Every:       24 * time.Hour,
		Source:      f.source(),
		Recipient:   func() (*age.HybridRecipient, error) { calls.Add(1); return f.id.Recipient(), nil },
		Now:         func() time.Time { return now },
	}
	go s.Run(t.Context())
	st := waitFor(t, s, func(st Status) bool { return st.Next != nil })
	if !st.Next.Equal(earlier.Add(24*time.Hour)) || st.Last == nil || !st.Last.At.Equal(earlier) {
		t.Errorf("status = %+v", st)
	}
	time.Sleep(50 * time.Millisecond)
	if calls.Load() != 0 {
		t.Errorf("ran %d times before it was due", calls.Load())
	}
}

func TestScheduleWaitsForTheKeyAndRetriesErrors(t *testing.T) {
	f := newFixture(t)
	dir := filepath.Join(f.dir, "auto")
	var mu sync.Mutex
	ready, fail := false, true
	s := &Schedule{
		Destination: Dir(dir),
		Every:       time.Hour,
		Retry:       time.Hour,
		Source:      f.source(),
		Recipient: func() (*age.HybridRecipient, error) {
			mu.Lock()
			defer mu.Unlock()
			if !ready {
				return nil, fmt.Errorf("%w: destrave o Paprika", ErrNotReady)
			}
			if fail {
				fail = false
				return nil, errors.New("disco cheio")
			}
			return f.id.Recipient(), nil
		},
	}
	go s.Run(t.Context())
	st := waitFor(t, s, func(st Status) bool { return st.Waiting != "" })
	if st.Last != nil {
		t.Errorf("waiting counted as a run: %+v", st.Last)
	}
	s.Wake()
	time.Sleep(30 * time.Millisecond)
	mu.Lock()
	ready = true
	mu.Unlock()
	s.Wake()
	st = waitFor(t, s, func(st Status) bool { return st.Last != nil })
	if st.Last.OK || st.Last.Error != "disco cheio" || st.Waiting != "" {
		t.Errorf("status = %+v / %+v", st, st.Last)
	}
	s.Wake()
	time.Sleep(50 * time.Millisecond)
	if st := s.Status(); st.Last.OK {
		t.Error("Wake ran a backup that was not waiting for the key")
	}
}

func TestStatusWithoutSchedule(t *testing.T) {
	var s *Schedule
	if st := s.Status(); st.Configured {
		t.Errorf("status = %+v", st)
	}
}

func TestRunNowAdvancesTheSchedule(t *testing.T) {
	f := newFixture(t)
	dir := filepath.Join(f.dir, "auto")
	earlier := time.Date(2026, 12, 4, 23, 0, 0, 0, time.UTC)
	_, err := Create(context.Background(), f.source(), f.id.Recipient(), dir, earlier)
	must(t, err)
	now := earlier.Add(2 * time.Hour)
	s := &Schedule{
		Destination: Dir(dir),
		Every:       24 * time.Hour,
		Retention:   DefaultRetention,
		Source:      f.source(),
		Recipient:   func() (*age.HybridRecipient, error) { return f.id.Recipient(), nil },
		Now:         func() time.Time { return now },
	}
	go s.Run(t.Context())
	waitFor(t, s, func(st Status) bool { return st.Next != nil })
	must(t, s.RunNow())
	if err := s.RunNow(); !errors.Is(err, ErrRunning) {
		t.Errorf("second RunNow: %v", err)
	}
	st := waitFor(t, s, func(st Status) bool { return !st.Running && st.Last != nil && st.Last.At.Equal(now) })
	if !st.Last.OK || !st.Next.Equal(now.Add(24*time.Hour)) {
		t.Errorf("status = %+v / %+v", st, st.Last)
	}
	archives, err := List(dir)
	must(t, err)
	if len(archives) != 2 {
		t.Errorf("archives = %+v", archives)
	}
}
