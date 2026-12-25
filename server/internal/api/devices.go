package api

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// Music plays in the browser, so Liner only knows what a page tells it. Every
// open page is a device: it stays connected by WebSocket, says what it plays
// and carries out commands. Not by server-sent events: those would each take
// one of the six or so connections a browser opens to a server, and a few
// tabs would leave none for the music. Nothing is saved; the devices are gone
// with their connections. Several may play at the same time.

const (
	// deviceCheck is how often a connection, and its session, are checked
	deviceCheck = 25 * time.Second
	// deviceWrite is how long a page may take to receive a message
	deviceWrite = 10 * time.Second
	// deviceAnswer is how long a page may take to carry out a command:
	// an album has to be loaded first
	deviceAnswer = 12 * time.Second
	// maxDevices is how many one user may have open
	maxDevices = 100
)

// signal wakes everybody who waits for it, again and again.
type signal struct {
	mu sync.Mutex
	ch chan struct{}
}

// wait returns a channel that the next fire closes.
func (s *signal) wait() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ch == nil {
		s.ch = make(chan struct{})
	}
	return s.ch
}

func (s *signal) fire() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ch != nil {
		close(s.ch)
		s.ch = nil
	}
}

// playerState is what a page says about its player.
type playerState struct {
	Song     *v1SongView  `json:"song"`
	Playing  bool         `json:"playing"`
	Position float64      `json:"position"` // seconds, when it was sent
	Duration float64      `json:"duration"`
	Rate     float64      `json:"rate"`
	Volume   float64      `json:"volume"`
	Repeat   string       `json:"repeat"`
	Shuffle  bool         `json:"shuffle"`
	Lyric    *v1LyricLine `json:"lyric"`
}

// v1LyricLine is the line being sung.
type v1LyricLine struct {
	Text        string `json:"text"`
	Translation string `json:"translation,omitempty"`
	Romaji      string `json:"romaji,omitempty"`
}

type deviceKey struct{ user, id string }

type device struct {
	key       deviceKey
	name      string
	mobile    bool
	connected time.Time
	out       chan any
	gone      chan struct{} // closed when another connection took its place

	// what follows is guarded by the hub's mu
	state   playerState
	at      time.Time // when state came
	started time.Time // when it last began to play
	stopped time.Time // when it last stopped
	version uint64
	answers map[string]chan string
}

type deviceHub struct {
	mu       sync.Mutex
	m        map[deviceKey]*device
	versions uint64
	// changed: some device came, went or said something new
	changed signal
	closed  chan struct{}
	close   sync.Once
}

func newDeviceHub() *deviceHub {
	return &deviceHub{m: map[deviceKey]*device{}, closed: make(chan struct{})}
}

// CloseConnections ends the connections that stay open, for the server to stop.
func (s *Server) CloseConnections() { s.devices.close.Do(func() { close(s.devices.closed) }) }

// add takes the device in, in place of an earlier connection with its id.
func (h *deviceHub) add(d *device) bool {
	defer h.changed.fire()
	h.mu.Lock()
	defer h.mu.Unlock()
	if old := h.m[d.key]; old != nil {
		close(old.gone)
	} else {
		n := 0
		for k := range h.m {
			if k.user == d.key.user {
				n++
			}
		}
		if n >= maxDevices {
			return false
		}
	}
	h.versions++
	d.version = h.versions
	h.m[d.key] = d
	return true
}

func (h *deviceHub) remove(d *device) {
	defer h.changed.fire()
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.m[d.key] == d {
		delete(h.m, d.key)
	}
}

func (h *deviceHub) update(d *device, st playerState) {
	defer h.changed.fire()
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	if st.Playing && !d.state.Playing {
		d.started = now
	}
	if !st.Playing && d.state.Playing {
		d.stopped = now
	}
	h.versions++
	d.state, d.at, d.version = st, now, h.versions
}

// view is the device as the public API shows it; the caller holds mu.
func (d *device) view() v1DeviceView {
	st := d.state
	pos := st.Position
	if st.Playing {
		pos += time.Since(d.at).Seconds() * st.Rate
	}
	if st.Duration > 0 {
		pos = min(pos, st.Duration)
	}
	return v1DeviceView{
		ID: d.key.id, Name: d.name, Mobile: d.mobile, Song: st.Song, Playing: st.Playing, Position: math.Round(pos*1000) / 1000,
		Duration: st.Duration, Volume: st.Volume, Repeat: st.Repeat, Shuffle: st.Shuffle, Lyric: st.Lyric,
	}
}

// list has the user's devices, the one meant when none is named first: the one
// that began to play last, else the one that stopped last, else the newest.
func (h *deviceHub) list(user string) []*device {
	var out []*device
	for k, d := range h.m {
		if k.user == user {
			out = append(out, d)
		}
	}
	slices.SortFunc(out, func(a, b *device) int {
		if a.state.Playing != b.state.Playing {
			if a.state.Playing {
				return -1
			}
			return 1
		}
		if a.state.Playing {
			return cmp.Or(b.started.Compare(a.started), cmp.Compare(a.key.id, b.key.id))
		}
		return cmp.Or(b.stopped.Compare(a.stopped), b.connected.Compare(a.connected), cmp.Compare(a.key.id, b.key.id))
	})
	return out
}

// find returns the device with this id or, without one, the first of list;
// nil if there is none. The caller holds mu.
func (h *deviceHub) find(user, id string) *device {
	if id != "" {
		return h.m[deviceKey{user, id}]
	}
	if l := h.list(user); len(l) > 0 {
		return l[0]
	}
	return nil
}

func (h *deviceHub) views(user string) []v1DeviceView {
	h.mu.Lock()
	defer h.mu.Unlock()
	return each(h.list(user), (*device).view)
}

// current is the device meant by id, see find, and the version of its state.
func (h *deviceHub) current(user, id string) (*v1DeviceView, uint64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	d := h.find(user, id)
	if d == nil {
		return nil, 0
	}
	v := d.view()
	return &v, d.version
}

// deviceCommand is what a page is asked to do.
type deviceCommand struct {
	Type    string   `json:"type"` // "command"
	ID      string   `json:"id"`
	Command string   `json:"command"`
	AlbumID string   `json:"albumId,omitempty"`
	SongID  string   `json:"songId,omitempty"`
	Value   *float64 `json:"value,omitempty"`
}

var (
	errNoDevice   = errors.New("no Liner page is open")
	errNoAnswer   = errors.New("the device did not answer")
	commandErrors = map[string]string{
		"nothingToPlay":   "nothing is loaded on this device",
		"autoplayBlocked": "the browser does not let the page play before somebody has clicked in it",
		"notFound":        "not found",
		"commandFailed":   "the device could not do this",
	}
)

// run has a device carry out the command. The answer is "" or a key of
// commandErrors.
func (h *deviceHub) run(ctx context.Context, user, id string, cmd deviceCommand) (view *v1DeviceView, code string, err error) {
	h.mu.Lock()
	d := h.find(user, id)
	if d == nil {
		h.mu.Unlock()
		return nil, "", errNoDevice
	}
	cmd.Type, cmd.ID = "command", randomID()
	answer := make(chan string, 1)
	d.answers[cmd.ID] = answer
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(d.answers, cmd.ID)
		h.mu.Unlock()
	}()
	select {
	case d.out <- cmd:
	default: // it has long stopped listening
		return nil, "", errNoAnswer
	}
	ctx, cancel := context.WithTimeout(ctx, deviceAnswer)
	defer cancel()
	select {
	case code = <-answer:
	case <-ctx.Done():
		return nil, "", errNoAnswer
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	v := d.view()
	return &v, code, nil
}

func (h *deviceHub) answered(d *device, id, code string) {
	if _, ok := commandErrors[code]; code != "" && !ok {
		code = "commandFailed"
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if ch := d.answers[id]; ch != nil {
		delete(d.answers, id)
		ch <- code
	}
}

// ownOrigin tells whether a WebSocket is opened by Liner's own page. Browsers
// let any site open one, and send the cookie along from other ports of the
// same host; sameOrigin does not look at GET requests.
func ownOrigin(r *http.Request) bool {
	o, err := url.Parse(r.Header.Get("Origin"))
	if err != nil || o.Host == "" {
		return false
	}
	// a page cannot add X-Forwarded-Host to a WebSocket
	return strings.EqualFold(o.Host, r.Host) || strings.EqualFold(o.Host, r.Header.Get("X-Forwarded-Host"))
}

// sessionLives looks in the database whether the session still holds.
func (s *Server) sessionLives(sess *store.Session) bool {
	var n int64
	err := s.db.Model(&store.Session{}).Where("id = ? AND expires_at > ?", sess.ID, time.Now().UTC()).Count(&n).Error
	return err != nil || n > 0
}

// pageMessage is anything a page sends.
type pageMessage struct {
	Type string `json:"type"` // hello, state or answer
	// hello
	ID     string `json:"id"` // also the command's, in an answer
	Name   string `json:"name"`
	Mobile bool   `json:"mobile"`

	State playerState `json:"state"`
	Code  string      `json:"code"`
}

var deviceID = regexp.MustCompile(`^[0-9a-f]{32}$`)

func (m *pageMessage) read(ctx context.Context, conn *websocket.Conn) error {
	_, data, err := conn.Read(ctx)
	if err != nil {
		return err
	}
	*m = pageMessage{}
	return json.Unmarshal(data, m)
}

// clean makes sense of whatever the page sent.
func (st *playerState) clean() {
	st.Position, st.Duration = max(st.Position, 0), max(st.Duration, 0)
	st.Volume = min(max(st.Volume, 0), 1)
	if st.Rate <= 0 || st.Rate > 16 {
		st.Rate = 1
	}
	st.Repeat = oneOf(st.Repeat, []string{"off", "all", "one"}, "off")
	if st.Song == nil {
		st.Playing, st.Lyric = false, nil
	} else {
		st.Song.CoverURL = v1CoverURL(st.Song.AlbumID)
	}
}

// connectDevice is a page's connection, for as long as it is open.
func (s *Server) connectDevice(c *gin.Context) {
	if !ownOrigin(c.Request) {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "refused a request from another web site; behind a reverse proxy, pass on the Host header", "code": "crossOrigin"})
		return
	}
	sess := session(c)
	conn, err := websocket.Accept(c.Writer, c.Request, &websocket.AcceptOptions{InsecureSkipVerify: true}) // the origin: checked above
	if err != nil {
		return // answered
	}
	defer conn.CloseNow()
	conn.SetReadLimit(32 << 10)
	ctx, cancel := context.WithCancel(context.WithoutCancel(c.Request.Context()))
	defer cancel()

	var m pageMessage
	hello, done := context.WithTimeout(ctx, deviceWrite)
	err = m.read(hello, conn)
	done()
	if err != nil || m.Type != "hello" || !deviceID.MatchString(m.ID) {
		_ = conn.Close(websocket.StatusPolicyViolation, "hello expected")
		return
	}
	d := &device{
		key: deviceKey{store.UserKey(sess.Username), m.ID}, name: limit(m.Name, 100), mobile: m.Mobile, connected: time.Now(),
		out: make(chan any, 16), gone: make(chan struct{}), answers: map[string]chan string{},
	}
	d.state.clean()
	if !s.devices.add(d) {
		_ = conn.Close(websocket.StatusTryAgainLater, "too many devices")
		return
	}
	defer s.devices.remove(d)

	go func() {
		defer cancel()
		s.serveDevice(ctx, conn, d, sess)
	}()
	for m.read(ctx, conn) == nil {
		switch m.Type {
		case "state":
			m.State.clean()
			s.devices.update(d, m.State)
		case "answer":
			s.devices.answered(d, m.ID, m.Code)
		}
	}
}

// serveDevice sends the page its commands until the connection has to end.
func (s *Server) serveDevice(ctx context.Context, conn *websocket.Conn, d *device, sess *store.Session) {
	tick := time.NewTicker(deviceCheck)
	defer tick.Stop()
	for {
		ended := s.sessions.ended.wait()
		if !s.sessionLives(sess) {
			_ = conn.Close(websocket.StatusPolicyViolation, "session ended")
			return
		}
	idle:
		for {
			select {
			case msg := <-d.out:
				data, err := json.Marshal(msg)
				if err != nil {
					log.Printf("message to a device: %v", err)
					continue
				}
				w, cancel := context.WithTimeout(ctx, deviceWrite)
				err = conn.Write(w, websocket.MessageText, data)
				cancel()
				if err != nil {
					return
				}
			case <-tick.C:
				w, cancel := context.WithTimeout(ctx, deviceWrite)
				err := conn.Ping(w)
				cancel()
				if err != nil {
					return
				}
				break idle
			case <-ended:
				break idle
			case <-d.gone:
				// a page reloaded, or a tab was duplicated with its id: if
				// this one still lives, it takes another
				_ = conn.Close(4000, "replaced")
				return
			case <-s.devices.closed:
				_ = conn.Close(websocket.StatusGoingAway, "Liner stops")
				return
			case <-ctx.Done():
				return
			}
		}
	}
}
