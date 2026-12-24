package api

import (
	"context"
	"log"
	"strings"
	"time"

	"liner/internal/store"
)

// readySizes are the copies made before anybody asks for them: list and shelf
// sizes, and the one pages and cases are shown in. The others are made on demand.
var readySizes = []int{256, 512, 2048}

// PrepareCopies compresses the pictures that lack a copy, at the start and
// after every upload, so the first look at them is quick too.
func (s *Server) PrepareCopies(ctx context.Context) {
	// copies from before they were WebP
	if err := s.files.Thumbs.RemoveFunc(func(name string) bool { return strings.Contains(name, "-s") }); err != nil {
		log.Printf("remove old picture copies: %v", err)
	}
	s.adoptScans("")
	failed := map[string]bool{} // not tried again until the next start
	for {
		if n := s.prepareMissing(ctx, failed); n > 0 {
			log.Printf("compressed %d pictures for display", n)
		}
		select {
		case <-s.newPicture:
		case <-ctx.Done():
			return
		}
	}
}

// prepareMissing makes the missing copies, one picture at a time and resting
// as long as it worked: small servers have music to play meanwhile.
func (s *Server) prepareMissing(ctx context.Context, failed map[string]bool) (made int) {
	var pics []store.Asset
	if err := s.db.Model(&store.Asset{}).Distinct("sha256", "mime", "width", "height", "cut").
		Where("kind NOT IN ?", []string{store.KindAvatar, store.KindCoverOriginal}).Find(&pics).Error; err != nil {
		log.Printf("prepare picture copies: %v", err)
		return 0
	}
	for _, a := range pics {
		var missing []pictureCopy
		names := map[string]bool{}
		for _, size := range readySizes {
			if p, ok := copyOf(a, size, 0, 1000); ok && !names[p.name] && !s.files.Thumbs.Has(p.name) {
				names[p.name] = true
				missing = append(missing, p)
			}
		}
		if len(missing) == 0 || failed[a.SHA256+a.Cut] {
			continue
		}
		start := time.Now()
		if err := s.makeCopies(a.SHA256, a.Cut, missing); err != nil {
			failed[a.SHA256+a.Cut] = true
			log.Printf("prepare copies of picture %s: %v", a.SHA256, err)
		} else {
			made++
		}
		select {
		case <-time.After(time.Since(start)):
		case <-ctx.Done():
			return made
		}
	}
	return made
}

// makeCopies makes several copies of a picture, reading it once.
func (s *Server) makeCopies(sum, cut string, copies []pictureCopy) error {
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	data, img, release, err := s.openPicture(sum)
	if err != nil {
		return err
	}
	defer release()
	for _, p := range copies {
		out, err := makeCopy(data, img, p)
		if err != nil {
			return err
		}
		if err := s.files.Thumbs.Put(p.name, out); err != nil {
			return err
		}
	}
	// it may have been deleted meanwhile
	s.assetsMu.Lock()
	defer s.assetsMu.Unlock()
	s.removeUnusedPicture(sum, cut)
	return nil
}
