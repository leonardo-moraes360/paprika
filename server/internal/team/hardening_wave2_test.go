package team

import (
	"testing"
	"time"
)

func TestWave2SyncerFlushAndShareAfterCloseDoNotDeadlock(t *testing.T) {
	svc := &Service{}
	svc.sync = newSyncer(svc)
	svc.sync.close()

	done := make(chan struct{})
	go func() {
		svc.sync.flush()
		_ = svc.Share("doc-1")
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("flush or Share deadlocked after syncer close")
	}
}

func TestWave2ShortIDDoesNotPanic(t *testing.T) {
	if got := shortID("abc"); got != "abc" {
		t.Fatalf("shortID(abc) = %q", got)
	}
	if got := shortID("1234567890"); got != "12345678" {
		t.Fatalf("shortID(1234567890) = %q", got)
	}
}
