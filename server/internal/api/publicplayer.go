package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// The public API's part about what plays on the open Liner pages.

type v1DeviceView struct {
	ID      string      `json:"id"`
	Name    string      `json:"name"`
	Mobile  bool        `json:"mobile"`
	Playing bool        `json:"playing"`
	Song    *v1SongView `json:"song"`
	// Position and Duration in seconds; Position is that of the moment of the answer
	Position float64 `json:"position"`
	Duration float64 `json:"duration"`
	Volume   float64 `json:"volume"` // 0 to 1
	Repeat   string  `json:"repeat"` // off, all or one
	Shuffle  bool    `json:"shuffle"`
	// Lyric is the line being sung, null when there is none
	Lyric *v1LyricLine `json:"lyric"`
}

func (s *Server) v1Devices(c *gin.Context) {
	c.JSON(200, gin.H{"devices": s.devices.views(session(c).Username)})
}

func noDevice(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": errNoDevice.Error(), "code": "noDevice"})
}

func (s *Server) v1NowPlaying(c *gin.Context) {
	v, _ := s.devices.current(session(c).Username, c.Query("device"))
	if v == nil {
		noDevice(c)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(200, v)
}

// eventsPause is how often an idle event stream shows a sign of life.
const eventsPause = 20 * time.Second

// v1Events streams what v1NowPlaying answers, whenever it changes; null while
// no page is open.
func (s *Server) v1Events(c *gin.Context) {
	h := c.Writer.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no") // nginx would hold the events back
	c.Status(200)
	token := session(c)
	tick := time.NewTicker(eventsPause)
	defer tick.Stop()
	last, first := uint64(0), true
	for {
		changed, ended := s.devices.changed.wait(), s.sessions.ended.wait()
		if v, version := s.devices.current(token.Username, c.Query("device")); first || version != last {
			data, err := json.Marshal(v)
			if err != nil {
				return
			}
			if _, err := fmt.Fprintf(c.Writer, "event: player\ndata: %s\n\n", data); err != nil {
				return
			}
			c.Writer.Flush()
			last, first = version, false
		}
		select {
		case <-changed:
			continue
		case <-tick.C:
			if _, err := io.WriteString(c.Writer, ": \n\n"); err != nil {
				return
			}
			c.Writer.Flush()
		case <-ended:
		case <-s.devices.closed:
			return
		case <-c.Request.Context().Done():
			return
		}
		if !s.tokenLives(token.ID) {
			return
		}
	}
}

// v1Command has a device do something: the open page that plays, or the one
// named with ?device=.
func (s *Server) v1Command(command string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
		var body struct {
			AlbumID  string   `json:"albumId"`
			SongID   string   `json:"songId"`
			Position *float64 `json:"position"`
			Volume   *float64 `json:"volume"`
		}
		if err := c.ShouldBindJSON(&body); err != nil && !errors.Is(err, io.EOF) { // no body at all is fine
			bad(c, "the body must be a JSON object")
			return
		}
		cmd := deviceCommand{Command: command}
		switch command {
		case "play":
			cmd.AlbumID, cmd.SongID = body.AlbumID, body.SongID
		case "seek":
			if cmd.Value = body.Position; cmd.Value == nil || *cmd.Value < 0 {
				bad(c, "position (seconds) is required")
				return
			}
		case "volume":
			if cmd.Value = body.Volume; cmd.Value == nil || *cmd.Value < 0 || *cmd.Value > 1 {
				bad(c, "volume (0 to 1) is required")
				return
			}
		}
		v, code, err := s.devices.run(c.Request.Context(), session(c).Username, c.Query("device"), cmd)
		switch {
		case errors.Is(err, errNoDevice):
			noDevice(c)
		case err != nil:
			c.AbortWithStatusJSON(http.StatusGatewayTimeout, gin.H{"error": err.Error(), "code": "deviceTimeout"})
		case code == "notFound":
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": commandErrors[code], "code": code})
		case code != "":
			c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": commandErrors[code], "code": code})
		default:
			c.JSON(200, v)
		}
	}
}
