package api

import (
	"context"
	"crypto/rand"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	// llmJobLimit is how long a job may take, waiting for its turn included
	llmJobLimit = 15 * time.Minute
	// llmJobKept is how long an answer waits for the client to ask for it
	llmJobKept = 10 * time.Minute
)

// llmJobs are LLM calls that go on in the background while the client asks for
// the answer again and again. A browser opens only about six connections to
// one server: a request held open for every song of an album would leave none
// for the music, and a proxy may not wait that long either.
type llmJobs struct {
	mu   sync.Mutex
	jobs map[string]*llmJob
}

type llmJob struct {
	done  chan struct{} // closed when lines and err are there
	lines []string
	err   error
}

func (l *llmJobs) start(do func(context.Context) ([]string, error)) string {
	id, j := rand.Text(), &llmJob{done: make(chan struct{})}
	l.mu.Lock()
	if l.jobs == nil {
		l.jobs = map[string]*llmJob{}
	}
	l.jobs[id] = j
	l.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), llmJobLimit)
		defer cancel()
		j.lines, j.err = do(ctx)
		close(j.done)
		time.AfterFunc(llmJobKept, func() {
			l.mu.Lock()
			delete(l.jobs, id)
			l.mu.Unlock()
		})
	}()
	return id
}

// llmJobState answers at once: that the job is running, or like the request
// that started it would have.
func (s *Server) llmJobState(c *gin.Context) {
	s.llmJobs.mu.Lock()
	j := s.llmJobs.jobs[c.Param("id")]
	s.llmJobs.mu.Unlock()
	if j == nil {
		// Liner restarted, or the answer was not asked for in time
		c.AbortWithStatusJSON(404, gin.H{"error": "this LLM job is no longer there", "code": "llmFailed"})
		return
	}
	select {
	case <-j.done:
		if j.err != nil {
			llmFailed(c, j.err)
			return
		}
		c.JSON(200, gin.H{"lines": j.lines})
	default:
		c.JSON(200, gin.H{"running": true})
	}
}
