package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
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
	views, _ := s.devices.views(session(c).Username)
	c.JSON(200, gin.H{"devices": views})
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

// playerCommands are those a device can be given. Only pages rename devices.
var playerCommands = []string{"play", "pause", "toggle", "next", "previous", "seek", "volume"}

// v1Command has a device do something: the open page that plays, or the one
// named with ?device=.
func (s *Server) v1Command(command string) gin.HandlerFunc {
	return func(c *gin.Context) { s.playerCommand(c, c.Query("device"), command) }
}

// commandDevice is v1Command for Liner's own pages.
func (s *Server) commandDevice(c *gin.Context) {
	command := c.Param("command")
	if command != "rename" && !slices.Contains(playerCommands, command) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found", "code": "notFound"})
		return
	}
	s.playerCommand(c, c.Param("id"), command)
}

// commandInput is what comes with a command.
type commandInput struct {
	AlbumID  string   `json:"albumId"`
	SongID   string   `json:"songId"`
	Position *float64 `json:"position"`
	Volume   *float64 `json:"volume"`
	Name     string   `json:"name"`
}

func (in commandInput) command(command string) (deviceCommand, error) {
	cmd := deviceCommand{Command: command}
	switch command {
	case "play":
		cmd.AlbumID, cmd.SongID = in.AlbumID, in.SongID
	case "rename": // to nothing: back to what the browser is called
		cmd.Name = limit(strings.TrimSpace(in.Name), maxDeviceName)
	case "seek":
		if cmd.Value = in.Position; cmd.Value == nil || *cmd.Value < 0 {
			return cmd, errors.New("position (seconds) is required")
		}
	case "volume":
		if cmd.Value = in.Volume; cmd.Value == nil || *cmd.Value < 0 || *cmd.Value > 1 {
			return cmd, errors.New("volume (0 to 1) is required")
		}
	}
	return cmd, nil
}

func (s *Server) playerCommand(c *gin.Context, device, command string) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	var in commandInput
	if err := c.ShouldBindJSON(&in); err != nil && !errors.Is(err, io.EOF) { // no body at all is fine
		bad(c, "the body must be a JSON object")
		return
	}
	cmd, err := in.command(command)
	if err != nil {
		bad(c, err.Error())
		return
	}
	v, res, err := s.devices.run(c.Request.Context(), session(c).Username, device, cmd)
	if commandDone(c, res, err) {
		c.JSON(200, v)
	}
}

// commandDone answers the request when a command was not carried out.
func commandDone(c *gin.Context, res deviceAnswerData, err error) bool {
	switch {
	case errors.Is(err, errNoDevice):
		noDevice(c)
	case err != nil:
		c.AbortWithStatusJSON(http.StatusGatewayTimeout, gin.H{"error": err.Error(), "code": "deviceTimeout"})
	case res.code == "notFound":
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": commandErrors[res.code], "code": res.code})
	case res.code != "":
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": commandErrors[res.code], "code": res.code})
	default:
		return true
	}
	return false
}

// transferPlayback has the device :id go on with what another one plays, from
// where it is. Only when it sounds there does the other stop.
func (s *Server) transferPlayback(c *gin.Context) {
	var body struct {
		From string `json:"from"`
	}
	to := c.Param("id")
	if err := c.ShouldBindJSON(&body); err != nil || body.From == "" || body.From == to {
		bad(c, "from must name another device")
		return
	}
	user := session(c).Username
	// what is loaded, the order and the position: pages know what is in it
	_, res, err := s.devices.run(c.Request.Context(), user, body.From, deviceCommand{Command: "handover"})
	if !commandDone(c, res, err) {
		return
	}
	v, res, err := s.devices.run(c.Request.Context(), user, to, deviceCommand{Command: "take", Data: res.data})
	if !commandDone(c, res, err) {
		return
	}
	// it may have been closed meanwhile, and is silent then too
	_, res, err = s.devices.run(c.Request.Context(), user, body.From, deviceCommand{Command: "pause"})
	if !errors.Is(err, errNoDevice) && !commandDone(c, res, err) {
		return
	}
	c.JSON(200, v)
}
