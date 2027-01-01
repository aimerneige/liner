// Package api exposes Liner's HTTP API and serves the web client.
package api

import (
	"errors"
	"log"
	"net/http"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/artistimg"
	"liner/internal/config"
	"liner/internal/coverart"
	"liner/internal/fanart"
	"liner/internal/fonts"
	"liner/internal/lastfm"
	"liner/internal/listenbrainz"
	"liner/internal/llm"
	"liner/internal/lyrics"
	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/vgmdb"
	"liner/internal/webfonts"
)

type Server struct {
	cfg       config.Config
	db        *gorm.DB
	files     *store.Files
	sub       *subsonic.Client
	lyrics    *lyrics.Service
	llmClient *llm.Client
	llmJobs   llmJobs
	restoring restoring
	artistImg *artistimg.Deezer
	fanart    *fanart.Client
	covers    *coverart.Finder
	releases  *musicbrainz.Client
	// scans keeps Cover Art Archive scans when an editor asks
	scans scanArchive
	// releaseScan looks all albums up in MusicBrainz
	releaseScan releaseScan
	// fanartScan asks Fanart.tv about all linked albums
	fanartScan fanartScan
	// lyricsScan finds the lyrics songs of the library lack
	lyricsScan lyricsScan
	vgmdb      *vgmdb.Client
	fonts      *fonts.Dir
	webFonts   *webfonts.Store
	sessions   *sessionCache
	// devices are the open pages, see devices.go
	devices *deviceHub
	users   *userCache
	limiter *failLimiter
	// hashing limits how many passwords are checked at once.
	hashing chan struct{}

	saved *savedSettings
	// settingsMu is held while a setting changes.
	settingsMu sync.Mutex
	// navidrome is the connection in effect; envCreds the environment's account.
	navidrome atomic.Pointer[subsonic.Creds]
	envCreds  subsonic.Creds
	// accountsMu is held while accounts change. Logins hold it for reading, so
	// none can finish with a password that was just replaced.
	accountsMu sync.RWMutex

	// assetsMu is held while assets change, see assetTransaction.
	assetsMu sync.Mutex
	// resizing limits how many pictures are resized at once.
	resizing chan struct{}
	// largePicture is held while a very large picture is decoded.
	largePicture sync.Mutex
	// newPicture wakes PrepareCopies.
	newPicture chan struct{}

	// these get the plays of those who want it, see scrobbling.go
	listenBrainz *listenbrainz.Client
	lastFM       *lastfm.Client
	// newScrobble wakes SendScrobbles
	newScrobble chan struct{}

	library librarySync
	// tags is the tag editor; nil when no music folder is configured
	tags *tagEditor
	// imports holds staged music imports before they are copied into the music folder
	imports *importStore
	// folderPictures: the pictures beside the music, of albums asked for lately
	folderPictures folderPictureCache
	// musicFiles is used by the desktop client only
	musicFiles fileGate
	folder     folderCheck
	// albumShelf: the library's albums for the statistics page
	albumShelf albumShelf
	wholeLists wholeLists
}

func New(cfg config.Config, db *gorm.DB, files *store.Files) *Server {
	s := &Server{
		cfg:          cfg,
		db:           db,
		files:        files,
		resizing:     make(chan struct{}, 3),
		newPicture:   make(chan struct{}, 1),
		listenBrainz: listenbrainz.New(),
		lastFM:       lastfm.New(),
		newScrobble:  make(chan struct{}, 1),
		sub:          subsonic.New(cfg.NavidromeURL, cfg.NavidromeConcurrency),
		lyrics:       lyrics.NewService(cfg.EnableNetEase),
		llmClient:    llm.New(),
		restoring:    newRestoring(),
		artistImg:    artistimg.NewDeezer(),
		fanart:       fanart.New(cfg.MaxUploadMB << 20),
		covers:       coverart.New(),
		releases:     musicbrainz.New(cfg.MaxUploadMB << 20),
		vgmdb:        vgmdb.New(),
		fonts:        fonts.NewDir(cfg.FontDir),
		webFonts:     webfonts.New(filepath.Join(cfg.DataDir, "webfonts"), cfg.FontMirror),
		sessions:     newSessionCache(),
		devices:      newDeviceHub(),
		users:        newUserCache(),
		limiter:      newFailLimiter(10, 100),
		hashing:      make(chan struct{}, runtime.GOMAXPROCS(0)),
		library:      librarySync{wake: make(chan struct{}, 1)},
		tags:         newTagEditor(cfg.MusicDir, cfg.DataDir),
		imports:      newImportStore(cfg.DataDir),
	}
	s.loadSettings()
	if err := s.loadEditions(); err != nil {
		log.Printf("album editions: %v", err)
	}
	s.createFirstAdmin()
	s.recoverHistory()
	s.migrateCoverRotation()
	go s.pruneRemoteCache()
	go s.reportRealPathsFromEnv(s.sub)
	return s
}

func (s *Server) Router() *gin.Engine {
	r := gin.New()
	r.Use(passAbort(), gin.Recovery(), catchAbort(), requestLogger(), securityHeaders())
	if err := r.SetTrustedProxies(s.cfg.TrustedProxies); err != nil {
		log.Printf("LINER_TRUST_PROXY: %v (trusting no proxy)", err)
		_ = r.SetTrustedProxies(nil)
	}
	r.MaxMultipartMemory = 8 << 20

	api := r.Group("/api")
	api.Use(sameOrigin())
	api.GET("/health", func(c *gin.Context) { c.JSON(200, gin.H{"ok": true}) })
	if !s.cfg.Desktop {
		api.POST("/auth/login", limitCredentials, s.login)
		api.POST("/auth/logout", s.logout)
		api.GET("/auth/setup", s.setupStatus)
		api.POST("/auth/setup", limitCredentials, s.setup)
	}

	a := api.Group("", s.requireAuth, s.allowRefetch)
	a.GET("/auth/me", s.me)
	if !s.cfg.Desktop {
		a.PUT("/auth/me/password", limitCredentials, s.changePassword)
		a.GET("/auth/me/sessions", s.listSessions)
		a.DELETE("/auth/me/sessions", s.endOtherSessions)
		a.DELETE("/auth/me/sessions/:id", s.endSession)
		a.GET("/auth/me/tokens", s.listTokens)
		a.POST("/auth/me/tokens", s.createToken)
		a.DELETE("/auth/me/tokens/:id", s.deleteToken)
		a.GET("/devices/connect", s.connectDevice)
		a.POST("/devices/:id/player/:command", s.commandDevice)
		a.POST("/devices/:id/transfer", s.transferPlayback)
		s.publicAPI(api.Group("/v1"))
		api.Any("/mcp", s.requireToken(allScopes...), s.mcp())
	}
	a.PUT("/auth/me/avatar", s.uploadAvatar)
	a.DELETE("/auth/me/avatar", s.deleteAvatar)

	a.GET("/albums", s.listAlbums)
	a.GET("/albums/:id", s.getAlbum)
	a.GET("/albums/:id/release", s.getAlbumRelease)
	a.GET("/artists", s.listArtists)
	a.GET("/artists/:id", s.getArtist)
	a.GET("/search", s.search)
	a.GET("/shelf", s.getShelf)
	a.GET("/wishes", s.requireCollection, s.listWishes)
	a.GET("/library/scan", s.scanProgress)
	a.GET("/songs/:id", s.getSong)
	a.POST("/songs/:id/scrobble", s.scrobble)

	a.GET("/cover/:id", s.coverArt)
	a.GET("/stream/:id", s.stream)
	a.GET("/assets/:id", s.serveAsset)
	a.GET("/photos", s.listPhotos)
	a.GET("/fonts", s.listFonts)
	a.GET("/fonts/:id", s.serveFont)
	a.GET("/webfonts", s.webFontStatus)
	a.GET("/webfonts/files/*path", s.serveWebFont)

	// listening history: each person's own
	a.POST("/stats/events", s.postStatsEvents)
	a.GET("/stats", s.getStats)
	a.GET("/stats/dusty", s.getDusty)
	a.GET("/stats/digests", s.getDigests)
	a.POST("/stats/digests", s.writeDigest) // asking the LLM itself needs an editor
	a.DELETE("/stats/digests/:period", s.deleteDigest)

	// the user's own accounts the plays are sent on to
	a.GET("/scrobbling", s.sendScrobbleAccounts)
	a.PUT("/scrobbling/listenbrainz", s.linkListenBrainz)
	a.POST("/scrobbling/lastfm/token", s.askLastFM)
	a.PUT("/scrobbling/lastfm", s.linkLastFM)
	a.DELETE("/scrobbling/:service", s.unlinkScrobbling)

	a.GET("/songs/:id/lyrics", s.getLyrics)
	a.GET("/songs/:id/accompaniment", s.getAccompaniment)

	e := a.Group("", s.requireEditor)
	e.GET("/lyrics/search", s.searchLyrics)
	e.POST("/star", s.star) // favourites live in the shared Navidrome account
	e.PUT("/albums/:id/meta", s.putAlbumMeta)
	discs := e.Group("", s.requireCollection)
	discs.PUT("/albums/:id/copy", s.putCopy)
	discs.DELETE("/albums/:id/copy", s.deleteCopy)
	discs.GET("/wishes/releases", s.wishReleases)
	discs.POST("/wishes", s.createWish)
	discs.PUT("/wishes/:id", s.updateWish)
	discs.DELETE("/wishes/:id", s.deleteWish)
	discs.POST("/wishes/:id/bought", s.wishBought)
	e.GET("/albums/:id/editions", s.getEditions)
	e.PUT("/albums/:id/editions", s.putEditions)
	e.PUT("/albums/:id/language", s.putAlbumLanguage)
	e.PATCH("/albums/:id/song-titles", s.patchSongTitles)
	e.GET("/albums/:id/titles/vgmdb", s.vgmdbDiscs)
	e.GET("/albums/:id/titles/vgmdb/:album/:disc", s.vgmdbTitles)
	e.GET("/albums/:id/titles/musicbrainz", s.releaseTitles)
	e.POST("/albums/:id/assets", s.uploadAsset)
	e.DELETE("/assets/:id", s.deleteAsset)
	e.GET("/albums/:id/originals", s.listOriginals)
	e.POST("/albums/:id/originals", s.uploadOriginal)
	e.POST("/albums/:id/originals/:original/restore", s.restoreOriginal)
	e.POST("/albums/:id/originals/:original/swap", s.swapOriginal)
	// scans beside the music: read, never changed
	e.GET("/albums/:id/folder-pictures", s.requireTags, s.listFolderPictures)
	e.GET("/albums/:id/folder-pictures/thumb", s.requireTags, s.serveFolderThumb)
	e.POST("/albums/:id/folder-pictures", s.requireTags, s.addFolderPicture)
	e.GET("/albums/:id/cover/candidates", s.albumCoverCandidates)
	e.POST("/albums/:id/cover/fetch", s.fetchAlbumCover)
	e.GET("/album-covers/remote", s.serveRemoteCover)
	e.GET("/albums/:id/release/candidates", s.releaseCandidates)
	e.PUT("/albums/:id/release", s.putAlbumRelease)
	e.GET("/fanart/artists", s.fanartArtists)
	e.GET("/fanart/:scope/:mbid", s.fanartImages)
	e.GET("/fanart/:scope/:mbid/:kind/:image", s.fanartImages)
	e.POST("/fanart/:scope/:mbid/:kind/:image", s.fanartImages)
	e.GET("/releases", s.releaseLibrary)
	e.GET("/releases/:release/scans/:file", s.serveScanThumb)
	e.GET("/albums/:id/release/scans", s.albumScans)
	e.POST("/albums/:id/release/scans/:file", s.downloadScan)
	e.GET("/scan-archive", s.archiveStatus)
	e.POST("/albums/:id/release/archive", s.archiveAlbum)
	e.DELETE("/scan-archive/job", s.stopArchive)
	e.POST("/albums/:id/booklet", s.createBookletPage)
	e.PATCH("/booklet/:pageId", s.updateBookletPage)
	e.DELETE("/booklet/:pageId", s.deleteBookletPage)
	e.PUT("/albums/:id/booklet/order", s.reorderBooklet)
	e.POST("/albums/:id/extras", s.createExtra)
	e.PUT("/albums/:id/extras/order", s.reorderExtras)
	e.PATCH("/extras/:extraId", s.updateExtra)
	e.DELETE("/extras/:extraId", s.deleteExtra)
	e.POST("/extras/:extraId/pages", s.createExtraPage)
	e.PUT("/extras/:extraId/pages/order", s.reorderExtraPages)
	e.PUT("/shelf/order", s.putShelfOrder)
	e.PUT("/shelf/boxes/:id/picture", s.putBoxPicture)
	e.DELETE("/shelf/boxes/:id/picture", s.deleteBoxPicture)
	e.PUT("/albums/:id/packaging", s.putPackaging)
	e.POST("/albums/:id/photos", s.uploadAlbumPhoto)
	e.PUT("/artists/:id/names", s.putArtistNames)
	e.PUT("/artists/:id/split", s.putArtistSplit)
	e.POST("/artists/:id/photos", s.uploadArtistPhoto)
	e.POST("/artists/:id/image", s.uploadArtistImage)
	e.DELETE("/artists/:id/image", s.deleteArtistImage)
	e.GET("/artists/:id/image/candidates", s.artistImageCandidates)
	e.POST("/artists/:id/image/fetch", s.fetchArtistImage)
	e.GET("/artist-images/remote", s.serveRemotePicture)
	e.PUT("/songs/:id/lyrics", s.putLyrics)
	e.POST("/songs/:id/lyrics/translations/:lang/ai", s.addAITranslation)
	e.POST("/songs/:id/lyrics/romaji/ai", s.addAIRomaji)
	e.POST("/lyrics/translate", s.translateLines)
	e.POST("/lyrics/romanize", s.romanizeLines)
	e.GET("/lyrics/jobs/:id", s.llmJobState)
	e.GET("/lyrics/library", s.lyricsLibrary)
	e.DELETE("/songs/:id/lyrics", s.deleteLyrics)
	e.PUT("/songs/:id/accompaniment", s.putAccompaniment)
	e.PATCH("/songs/:id/accompaniment", s.patchAccompaniment)
	e.DELETE("/songs/:id/accompaniment", s.deleteAccompaniment)
	e.PUT("/songs/:id/vocal", s.putVocal)
	e.DELETE("/songs/:id/vocal", s.deleteVocal)
	e.PUT("/songs/:id/kind", s.putSongKind)
	e.PUT("/songs/:id/language", s.putSongLanguage)
	e.POST("/songs/:id/lyrics/auto", s.autoLyrics)
	e.POST("/albums/:id/lyrics/auto", s.autoAlbumLyrics)

	adm := a.Group("", s.requireAdmin)
	if s.cfg.Desktop {
		adm.GET("/backup", s.backup)
	}
	adm.POST("/webfonts", s.installWebFonts)
	adm.DELETE("/webfonts/job", s.stopWebFonts)
	adm.DELETE("/webfonts/fonts/:id", s.removeWebFont)
	adm.GET("/settings", s.getSettings)
	adm.PUT("/settings/fanart", s.putFanart)
	adm.DELETE("/settings/fanart", s.putFanart)
	adm.PUT("/settings/lastfm", s.putLastFMKeys)
	adm.DELETE("/settings/lastfm", s.putLastFMKeys)
	if !s.cfg.Desktop {
		adm.PUT("/settings/navidrome", s.putNavidrome)
		adm.DELETE("/settings/navidrome", s.resetNavidrome)
		adm.POST("/settings/navidrome/preview", s.previewNavidrome)
		adm.POST("/settings/navidrome/default/preview", s.previewDefaultNavidrome)
	} else {
		adm.GET("/desktop/music-folder", s.musicFolder)
	}
	adm.GET("/settings/library", s.getLibraryLinks)
	adm.POST("/settings/library/check", s.checkLibrary)
	adm.GET("/settings/library/targets", s.linkTargets)
	adm.POST("/settings/library/links", s.postLibraryLink)
	adm.DELETE("/settings/library/links/:group", s.deleteLibraryLink)
	adm.POST("/settings/library/dismissed", s.dismissLibraryData)
	adm.PUT("/settings/switch/:key", s.putSwitch)
	adm.PUT("/settings/lyrics-first", s.putLyricsFirst)
	adm.POST("/settings/scan-archive", s.archiveLibrary)
	adm.GET("/settings/release-scan", s.releaseScanStatus)
	adm.POST("/settings/release-scan", s.startReleaseScan)
	adm.DELETE("/settings/release-scan", s.stopReleaseScan)
	adm.GET("/settings/fanart-scan", s.fanartScanStatus)
	adm.POST("/settings/fanart-scan", s.startFanartScan)
	adm.DELETE("/settings/fanart-scan", s.stopFanartScan)
	adm.GET("/settings/lyrics-scan", s.lyricsScanStatus)
	adm.POST("/settings/lyrics-scan", s.startLyricsScan)
	adm.DELETE("/settings/lyrics-scan", s.stopLyricsScan)
	adm.PUT("/settings/llm", s.putLLM)
	adm.PUT("/settings/llm/default", s.putDefaultLLM)
	adm.DELETE("/settings/llm/:id", s.deleteLLM)
	adm.POST("/settings/llm/:id/test", s.testLLM)
	adm.PUT("/settings/images", s.putImageModel)
	adm.PUT("/settings/images/default", s.putDefaultImageModel)
	adm.DELETE("/settings/images/:id", s.deleteImageModel)
	adm.POST("/settings/images/:id/test", s.testImageModel)
	if !s.cfg.Desktop {
		adm.GET("/users", s.listUsers)
		adm.POST("/users", s.createUser)
		adm.PATCH("/users", s.updateUser)
		adm.DELETE("/users", s.deleteUser)
	}

	// the tag editor writes into the music files
	adm.GET("/tags/status", s.tagsStatus)
	// songs whose tags lack an album or artist
	adm.GET("/library/issues", s.libraryIssues)
	tg := adm.Group("/tags", s.requireTags)
	tg.GET("/dir", s.tagsDir)
	tg.GET("/folders", s.tagsFolders)
	tg.GET("/album/:id", s.tagsAlbumFolder)
	tg.GET("/image", s.tagsImage)
	tg.POST("/encoding", s.tagsEncoding)
	tg.POST("/save", s.changesFiles, s.tagsSave)
	tg.GET("/history", s.tagsHistoryList)
	tg.GET("/history/:id", s.tagsHistoryGet)
	tg.POST("/history/:id/undo", s.changesFiles, s.tagsUndo)
	// an album's write-back: shown, then done
	tg.GET("/album/:id/writeback", s.previewWriteback)
	tg.POST("/album/:id/writeback", s.changesFiles, s.applyWriteback)

	// music import only adds new files; it never changes or replaces files that
	// Navidrome could already have open, so changesFiles is not used.
	imp := adm.Group("/import", s.requireTags)
	imp.POST("", s.importCreate)
	imp.PUT("/:id/file", s.importUpload)
	imp.GET("/:id", s.importJobState)
	imp.POST("/:id/plan", s.importPlan)
	imp.POST("/:id/apply", s.importApply)
	imp.DELETE("/:id", s.importDelete)
	// the files of an album that was looked up at MusicBrainz first
	imp.POST("/:id/match", s.matchIncoming)
	imp.POST("/:id/fill", s.fillIncoming)
	inc := adm.Group("/incoming", s.requireTags)
	inc.GET("", s.listIncoming)
	inc.POST("", s.createIncoming)
	inc.GET("/releases", s.wishReleases)
	inc.GET("/:id", s.getIncoming)
	inc.DELETE("/:id", s.deleteIncoming)

	s.mountWeb(r)
	return r
}

const abortKey = "_liner_abort"

// passAbort and catchAbort wrap gin.Recovery so panic(http.ErrAbortHandler)
// bypasses gin's recovery and reaches net/http to drop the connection.
func passAbort() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Next()
		if _, ok := c.Get(abortKey); ok {
			panic(http.ErrAbortHandler)
		}
	}
}

func catchAbort() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if r := recover(); r != nil {
				if r == http.ErrAbortHandler {
					c.Set(abortKey, true)
					return
				}
				panic(r)
			}
		}()
		c.Next()
	}
}

func requestLogger() gin.HandlerFunc {
	return gin.LoggerWithConfig(gin.LoggerConfig{
		SkipPaths: []string{"/api/health"},
		Skip: func(c *gin.Context) bool {
			// Media requests are numerous, as are those of devices; only log failures.
			p := c.Request.URL.Path
			return (strings.HasPrefix(p, "/api/cover/") || strings.HasPrefix(p, "/api/stream/") || strings.HasPrefix(p, "/api/assets/") || strings.HasPrefix(p, "/api/fonts/") || strings.HasPrefix(p, "/api/webfonts") || strings.HasPrefix(p, "/api/v1/") || p == "/api/mcp") && c.Writer.Status() < 400
		},
	})
}

const (
	// API responses never run as documents; sandbox prevents script execution
	// even if an endpoint ever returns HTML.
	apiCSP = "default-src 'none'; frame-ancestors 'self'; sandbox"
	// Web client CSP:
	// - style-src 'unsafe-inline': React, motion, GSAP, react-easy-crop and DesktopLyrics set inline styles and CSS custom properties.
	// - img-src data: blob:: generated packaging SVGs, CSS grain textures, canvas crops (data:) and local/scan previews (blob:).
	// - media-src blob:: songs downloaded to the browser, played from IndexedDB (web/src/lib/downloads.ts).
	// - font-src data:: lazy server fonts register a data:font/woff2 stand-in FontFace.
	// - connect-src data:: dataBlob() fetches canvas data: URLs to upload as blobs.
	// - worker-src 'self': the service worker, /sw.js.
	webCSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
		"img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; " +
		"connect-src 'self' data:; worker-src 'self'; " +
		"object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
)

func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "SAMEORIGIN") // no clickjacking
		// Keep Origin on same-origin non-CORS POSTs (no-referrer sends Origin: null).
		c.Header("Referrer-Policy", "same-origin")
		if p := c.Request.URL.Path; p == "/api" || strings.HasPrefix(p, "/api/") {
			c.Header("Content-Security-Policy", apiCSP)
		} else {
			c.Header("Content-Security-Policy", webCSP)
		}
		c.Next()
	}
}

// fail writes a JSON error; upstream Subsonic errors are mapped to HTTP codes.
func fail(c *gin.Context, err error) {
	status := http.StatusBadGateway
	switch {
	case errors.Is(err, subsonic.ErrNotConnected):
		c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": err.Error(), "code": "notConnected"})
		return
	case subsonic.IsCode(err, subsonic.ErrCodeNotFound), errors.Is(err, gorm.ErrRecordNotFound):
		status = http.StatusNotFound
	case subsonic.IsCode(err, subsonic.ErrCodeWrongCreds):
		// Liner's own login is fine (no 401): its Navidrome account is not
		c.AbortWithStatusJSON(status, gin.H{"error": "Navidrome refused Liner's account; check the connection in the settings", "code": "navidromeLogin"})
		return
	}
	var answered *subsonic.Error
	var unavailable *subsonic.Unavailable
	switch {
	case status == http.StatusNotFound:
		c.AbortWithStatusJSON(status, gin.H{"error": "not found", "code": "notFound"})
	case errors.As(err, &answered):
		c.AbortWithStatusJSON(status, gin.H{"error": err.Error()})
	default:
		// Database errors and network addresses are for the log only
		if c.Request.Context().Err() == nil {
			log.Printf("%s %s: %v", c.Request.Method, c.Request.URL.Path, err)
		}
		if errors.As(err, &unavailable) {
			c.AbortWithStatusJSON(status, gin.H{"error": "Navidrome cannot be reached", "code": "navidromeUnreachable"})
			return
		}
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "something went wrong in Liner; see its log", "code": "internal"})
	}
}

// failAccount answers with what is wrong with a new name or password.
func failAccount(c *gin.Context, err error) {
	if errors.Is(err, store.ErrUserName) || errors.Is(err, store.ErrPassword) {
		bad(c, err.Error())
		return
	}
	fail(c, err)
}

func bad(c *gin.Context, msg string) {
	c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": msg})
}
