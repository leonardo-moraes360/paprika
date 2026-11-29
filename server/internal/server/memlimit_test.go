package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCgroupMemoryLimit(t *testing.T) {
	dir := t.TempDir()
	write := func(name, v string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(v), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	if got := cgroupMemoryLimit([]string{write("v2", "1073741824\n")}); got != 1<<30 {
		t.Fatalf("v2: %d", got)
	}
	if got := cgroupMemoryLimit([]string{write("max", "max\n")}); got != 0 {
		t.Fatalf("max: %d", got)
	}
	if got := cgroupMemoryLimit([]string{filepath.Join(dir, "missing"), write("v1", "9223372036854771712")}); got != 0 {
		t.Fatalf("v1 unlimited: %d", got)
	}
	if got := cgroupMemoryLimit([]string{filepath.Join(dir, "missing"), write("v1b", "536870912")}); got != 512<<20 {
		t.Fatalf("v1: %d", got)
	}
}

func TestSoftLimitFor(t *testing.T) {
	container := int64(2 << 30)
	limit, msg := softLimitFor(container, "")
	if want := int64(float64(container) * goShareOfLimit); limit != want || !strings.Contains(msg, "2048 MiB") {
		t.Fatalf("%d %q", limit, msg)
	}
	if limit, _ := softLimitFor(2<<30, "800MiB"); limit != 0 {
		t.Fatalf("GOMEMLIMIT set: %d", limit)
	}
	if limit, _ := softLimitFor(0, ""); limit != 0 {
		t.Fatalf("no container limit: %d", limit)
	}
}

func TestMemoryWarner(t *testing.T) {
	w := &memoryWarner{limit: 1000 << 20, every: 10 * time.Minute}
	now := time.Unix(0, 0)
	if msg := w.check(now, 700<<20); msg != "" {
		t.Fatalf("under 80%%: %q", msg)
	}
	msg := w.check(now, 850<<20)
	if !strings.Contains(msg, "850 MiB de 1000 MiB (85%)") {
		t.Fatalf("over 80%%: %q", msg)
	}
	if msg := w.check(now.Add(time.Minute), 900<<20); msg != "" {
		t.Fatalf("repeated too soon: %q", msg)
	}
	if msg := w.check(now.Add(11*time.Minute), 900<<20); msg == "" {
		t.Fatal("not repeated after the interval")
	}
}
