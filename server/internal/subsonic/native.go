package subsonic

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// ReportRealPaths makes Navidrome send Liner the files' real paths, which
// FolderDisc needs. It is a setting of each player (one account using one
// client) and off by default; only Liner's own players are changed. It can
// only be reached through Navidrome's native API, which wants the password.
func (c *Client) ReportRealPaths(ctx context.Context, base, user, password string) error {
	// a player exists once it has made a request
	cr := NewCreds(user, password)
	cr.Base = base
	if err := c.Ping(ctx, cr); err != nil {
		return err
	}
	var login struct {
		Token string `json:"token"`
	}
	if err := c.native(ctx, http.MethodPost, base+"/auth/login", "", map[string]string{"username": user, "password": password}, &login); err != nil {
		return err
	}
	var players []map[string]any
	if err := c.native(ctx, http.MethodGet, base+"/api/player", login.Token, nil, &players); err != nil {
		return err
	}
	for _, p := range players {
		id, _ := p["id"].(string)
		owner, _ := p["userName"].(string)
		// an administrator sees everyone's players
		if id == "" || p["client"] != clientName || !strings.EqualFold(owner, user) || p["reportRealPath"] == true {
			continue
		}
		p["reportRealPath"] = true
		if err := c.native(ctx, http.MethodPut, base+"/api/player/"+url.PathEscape(id), login.Token, p, nil); err != nil {
			return err
		}
	}
	return nil
}

func (c *Client) native(ctx context.Context, method, addr, token string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, addr, body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("X-ND-Authorization", "Bearer "+token)
	}
	if err := c.acquire(ctx); err != nil {
		return err
	}
	defer c.release()
	res, err := c.HTTP.Do(req)
	if err != nil {
		return unreachable(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("navidrome %s %s: HTTP %d", method, req.URL.Path, res.StatusCode)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(out)
}
