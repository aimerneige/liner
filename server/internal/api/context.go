package api

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
)

// work is the context for what a request makes Liner do. Reading stops when
// the client goes away; a change, once asked for, is finished without it.
// POSTs that keep nothing, like asking an LLM, use c.Request.Context().
//
// Never pass c itself as a context: it is never cancelled, and gin reuses it
// for the next request while the HTTP client may still be looking at it.
func work(c *gin.Context) context.Context {
	ctx := c.Request.Context()
	if c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead {
		return ctx
	}
	return context.WithoutCancel(ctx)
}
