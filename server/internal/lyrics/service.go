package lyrics

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"
)

// Service fans a query out to all providers, merges, ranks and caches.
type Service struct {
	ttl time.Duration

	mu        sync.Mutex
	providers []Provider // replaced, never modified
	first     string     // see Prefer
	cache     map[string]cacheEntry
}

type cacheEntry struct {
	at  time.Time
	res []Candidate
}

func NewService(netease bool) *Service {
	s := &Service{ttl: 6 * time.Hour}
	s.SetNetEase(netease)
	return s
}

// SetNetEase turns the NetEase provider on or off.
func (s *Service) SetNetEase(on bool) {
	ps := []Provider{NewLRCLIB()}
	if on {
		ps = append(ps, NewNetEase())
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.providers, s.cache = ps, map[string]cacheEntry{}
}

// ValidSource reports whether name is a source Prefer knows; "" is none.
func ValidSource(name string) bool { return name == "" || name == "lrclib" || name == "netease" }

// Prefer puts the reliable matches of one source before those of the others.
// With "" only the score counts.
func (s *Service) Prefer(source string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.first = source
}

type SearchResult struct {
	Candidates []Candidate       `json:"candidates"`
	Errors     map[string]string `json:"errors,omitempty"`
}

// Search ranks what the sources have, in the order set by Prefer.
func (s *Service) Search(ctx context.Context, q Query) SearchResult {
	s.mu.Lock()
	first := s.first
	s.mu.Unlock()
	return s.SearchFirst(ctx, q, first)
}

// SearchFirst is Search with another source to prefer, this time only.
func (s *Service) SearchFirst(ctx context.Context, q Query, first string) SearchResult {
	q.Title = strings.TrimSpace(q.Title)
	q.Artist = strings.TrimSpace(q.Artist)
	q.Album = strings.TrimSpace(q.Album)
	key := fmt.Sprintf("%s\x00%s\x00%s", strings.ToLower(q.Title), strings.ToLower(q.Artist), strings.ToLower(q.Album))

	s.mu.Lock()
	providers := s.providers
	if e, ok := s.cache[key]; ok && time.Since(e.at) < s.ttl {
		s.mu.Unlock()
		// Re-rank: duration may differ between callers.
		return SearchResult{Candidates: prefer(Rank(append([]Candidate(nil), e.res...), q), first)}
	}
	s.mu.Unlock()

	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	results := make([][]Candidate, len(providers))
	errs := make([]error, len(providers))
	for i, p := range providers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], errs[i] = p.Search(ctx, q)
		}()
	}
	wg.Wait()

	out := SearchResult{}
	var all []Candidate
	failed := false
	for i, p := range providers {
		if errs[i] != nil {
			failed = true
			if out.Errors == nil {
				out.Errors = map[string]string{}
			}
			out.Errors[p.Name()] = errs[i].Error()
		}
		all = append(all, results[i]...)
	}
	enrichLRCLIB(all)
	if !failed {
		s.mu.Lock()
		if len(s.cache) > 2000 {
			s.cache = map[string]cacheEntry{}
		}
		if len(providers) == len(s.providers) { // not switched meanwhile
			s.cache[key] = cacheEntry{at: time.Now(), res: append([]Candidate(nil), all...)}
		}
		s.mu.Unlock()
	}
	out.Candidates = prefer(Rank(all, q), first)
	if out.Candidates == nil {
		out.Candidates = []Candidate{}
	}
	return out
}
