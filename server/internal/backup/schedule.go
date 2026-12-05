package backup

import (
	"context"
	"errors"
	"os"
	"path"
	"path/filepath"
	"sync"
	"time"

	"filippo.io/age"
)

var (
	ErrNotReady = errors.New("backup ainda não está pronto")
	ErrRunning  = errors.New("um backup já está em andamento")
)

type Sent struct {
	Result
	Location string
	Removed  []Archive
}

func Send(ctx context.Context, src Source, recipient *age.HybridRecipient, t Destination, r Retention, now time.Time) (Sent, error) {
	dir, cleanup, err := stagingDir(t, src.DB)
	if err != nil {
		return Sent{}, err
	}
	defer cleanup()
	res, err := Create(ctx, src, recipient, dir, now)
	if err != nil {
		return Sent{}, err
	}
	loc, err := t.Put(ctx, res.Path)
	if err != nil {
		os.Remove(res.Path)
		return Sent{Result: res}, err
	}
	out := Sent{Result: res, Location: loc}
	out.Removed, err = PruneDestination(ctx, t, r)
	if err != nil {
		return out, &PruneError{Err: err}
	}
	return out, nil
}

type PruneError struct{ Err error }

func (e *PruneError) Error() string { return "retenção: " + e.Err.Error() }
func (e *PruneError) Unwrap() error { return e.Err }

func stagingDir(t Destination, db string) (string, func(), error) {
	if d, ok := t.(Dir); ok {
		return string(d), func() {}, nil
	}
	dir, err := os.MkdirTemp(filepath.Dir(db), ".paprika-backup-out-")
	if err != nil {
		return "", nil, err
	}
	return dir, func() { os.RemoveAll(dir) }, nil
}

type Schedule struct {
	Destination Destination
	Every       time.Duration
	Retry       time.Duration
	Retention   Retention
	Source      Source
	Key         func() []byte
	Recipient   func() (*age.HybridRecipient, error)
	Log         func(string)
	Now         func() time.Time

	mu      sync.Mutex
	kick    chan struct{}
	next    time.Time
	running bool
	waiting string
	last    *LastRun
}

type LastRun struct {
	At    time.Time `json:"at"`
	OK    bool      `json:"ok"`
	File  string    `json:"file,omitempty"`
	Size  int64     `json:"size,omitempty"`
	Error string    `json:"error,omitempty"`
}

type Status struct {
	Configured   bool       `json:"configured"`
	Destination  string     `json:"destination,omitempty"`
	EverySeconds int64      `json:"everySeconds,omitempty"`
	Retention    *Retention `json:"retention,omitempty"`
	Running      bool       `json:"running"`
	Waiting      string     `json:"waiting,omitempty"`
	Next         *time.Time `json:"next,omitempty"`
	Last         *LastRun   `json:"last,omitempty"`
}

func (s *Schedule) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Schedule) log(msg string) {
	if s.Log != nil {
		s.Log(msg)
	}
}

func (s *Schedule) init() {
	s.mu.Lock()
	if s.kick == nil {
		s.kick = make(chan struct{}, 1)
	}
	s.mu.Unlock()
}

func (s *Schedule) Wake() {
	s.init()
	s.mu.Lock()
	waiting := s.waiting != ""
	s.mu.Unlock()
	if !waiting {
		return
	}
	select {
	case s.kick <- struct{}{}:
	default:
	}
}

func (s *Schedule) RunNow() error {
	s.init()
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return ErrRunning
	}
	s.running = true
	s.mu.Unlock()
	select {
	case s.kick <- struct{}{}:
	default:
	}
	return nil
}

func (s *Schedule) Status() Status {
	if s == nil {
		return Status{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.Retention
	st := Status{Configured: true, Destination: s.Destination.String(), EverySeconds: int64(s.Every / time.Second), Retention: &r, Running: s.running, Waiting: s.waiting}
	if !s.next.IsZero() {
		n := s.next.UTC()
		st.Next = &n
	}
	if s.last != nil {
		l := *s.last
		st.Last = &l
	}
	return st
}

func (s *Schedule) BackupStatus() any { return s.Status() }

func (s *Schedule) BackupNow() (any, error) {
	if err := s.RunNow(); err != nil {
		return nil, err
	}
	return s.Status(), nil
}

func (s *Schedule) Run(ctx context.Context) {
	s.init()
	retry := s.Retry
	if retry <= 0 {
		retry = 15 * time.Minute
	}
	next := s.firstRun(ctx)
	for {
		s.setNext(next)
		timer := time.NewTimer(next.Sub(s.now()))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-s.kick:
			timer.Stop()
		case <-timer.C:
		}
		if ctx.Err() != nil {
			return
		}
		if s.once(ctx) {
			next = s.now().Add(s.Every)
		} else {
			next = s.now().Add(retry)
		}
	}
}

func (s *Schedule) firstRun(ctx context.Context) time.Time {
	now := s.now()
	archives, err := s.Destination.List(ctx)
	if err != nil {
		s.log("backup: não deu para listar " + s.Destination.String() + ": " + err.Error())
		return now
	}
	if len(archives) == 0 {
		return now
	}
	s.mu.Lock()
	s.last = &LastRun{At: archives[0].At, OK: true, File: path.Base(filepath.ToSlash(archives[0].Path)), Size: archives[0].Size}
	s.mu.Unlock()
	if due := archives[0].At.Add(s.Every); due.After(now) {
		return due
	}
	return now
}

func (s *Schedule) setNext(t time.Time) {
	s.mu.Lock()
	s.next = t
	s.mu.Unlock()
}

func (s *Schedule) once(ctx context.Context) bool {
	recipient, err := s.Recipient()
	if errors.Is(err, ErrNotReady) {
		s.mu.Lock()
		s.waiting = err.Error()
		s.running = false
		s.mu.Unlock()
		return false
	}
	s.mu.Lock()
	s.waiting = ""
	s.running = true
	s.mu.Unlock()
	at := s.now()
	var sent Sent
	if err == nil {
		src := s.Source
		if s.Key != nil {
			src.Key = s.Key()
		}
		sent, err = Send(ctx, src, recipient, s.Destination, s.Retention, at)
	}
	var pruneErr *PruneError
	ok := err == nil || errors.As(err, &pruneErr)
	run := &LastRun{At: at.UTC().Truncate(time.Second), OK: ok, Size: sent.Size}
	if sent.Path != "" {
		run.File = filepath.Base(sent.Path)
	}
	if err != nil {
		run.Error = err.Error()
		s.log("backup: " + err.Error())
	}
	if ok {
		s.log("backup: " + sent.Location)
		for _, a := range sent.Removed {
			s.log("retenção: apagado " + filepath.Base(a.Path))
		}
	}
	s.mu.Lock()
	s.running = false
	s.last = run
	s.mu.Unlock()
	return ok
}
