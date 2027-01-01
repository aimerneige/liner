package store

import (
	"strings"
	"time"
)

// Session is a logged-in browser.
type Session struct {
	ID        string `gorm:"primaryKey;size:64"` // SessionID(token)
	Username  string `gorm:"size:191;index"`     // User.Key
	CreatedAt time.Time
	ExpiresAt time.Time `gorm:"index"`
	// UserAgent is the browser that logged in; empty when not known.
	UserAgent string `gorm:"size:512"`
	// LastSeenAt is up to a few minutes old; nil for a session that has not
	// been used since this was added.
	LastSeenAt *time.Time
}

// APIToken lets a program or device use the public API as its user, within
// Scopes.
type APIToken struct {
	ID       string `gorm:"primaryKey;size:64"` // SessionID(token)
	Username string `gorm:"size:191;index"`     // User.Key
	Name     string `gorm:"size:191"`
	// Scopes the token was made with, separated by spaces: what later versions
	// add needs a new token.
	Scopes    string `gorm:"size:191"`
	CreatedAt time.Time
	// LastUsedAt is up to a few minutes old; nil until it is used.
	LastUsedAt *time.Time
}

// AlbumMeta holds Liner-side metadata for a Navidrome album. Empty override
// fields mean "use Navidrome's value".
type AlbumMeta struct {
	AlbumID string `gorm:"primaryKey;size:64" json:"albumId"`
	Title   string `gorm:"size:512" json:"title"`
	Artist  string `gorm:"size:512" json:"artist"`
	// Year is when the album first came out, ReleaseDate when this edition did:
	// YYYY, YYYY-MM or YYYY-MM-DD.
	Year        int    `json:"year"`
	ReleaseDate string `gorm:"size:10" json:"releaseDate"`
	// Digital: the album was only released online, there is no disc of it.
	Digital bool   `gorm:"not null;default:false" json:"digital"`
	Genre   string `gorm:"size:191" json:"genre"`
	Color   string `gorm:"size:16" json:"color"` // case / spine background
	Ink     string `gorm:"size:16" json:"ink"`   // spine text colour
	Notes   string `json:"notes"`                // liner notes (markdown / plain text)
	ObiText string `gorm:"size:512" json:"obiText"`
	// Language is a hand-set language of the album's songs (see SongLanguages);
	// empty = Liner works it out from the songs.
	Language string `gorm:"size:16" json:"language"`
	// Packaging holds the cd-cabinet packaging settings as a JSON object
	// (booklet format, spine width, OBI, generated artwork style, disc formats).
	Packaging string `gorm:"type:text" json:"packaging"`
	// ReleaseID is the MusicBrainz release an editor said the album is.
	ReleaseID string `gorm:"size:36" json:"releaseId"`
	// Copy is the disc of the album somebody owns; nil = none that Liner knows of.
	Copy *OwnedCopy `gorm:"column:owned_copy;type:text;serializer:json" json:"copy,omitempty"`
	// ShelfOrder is the album's position in the cabinet; nil = not arranged.
	ShelfOrder *int `json:"shelfOrder"`
	// ShelfFlat lays the case on its side in the cabinet; neighbouring flat
	// cases form a pile. Only meaningful with a ShelfOrder.
	ShelfFlat bool      `json:"shelfFlat"`
	UpdatedAt time.Time `json:"updatedAt"`
	UpdatedBy string    `gorm:"size:191" json:"updatedBy"`
}

// ShelfDivider is a partition in the cabinet. Pos shares AlbumMeta.ShelfOrder's
// positions: it stands where an album at that position would.
type ShelfDivider struct {
	ID    uint   `gorm:"primaryKey" json:"id"`
	Pos   int    `gorm:"index" json:"pos"`
	Label string `gorm:"size:191" json:"label"`
	// NewShelf ends the current shelf: what follows starts on the next one.
	NewShelf bool `json:"newShelf"`
}

// Asset kinds. Disc artwork uses DiscNo (1-based).
const (
	KindCover       = "cover"
	KindBack        = "back"
	KindSpine       = "spine"
	KindDisc        = "disc"
	KindObi         = "obi"
	KindSlipcase    = "slipcase"     // paper outer case, unfolded: back | spine | front
	KindBooklet     = "booklet"      // picture of a booklet or extra, referenced by BookletPage
	KindBookletBack = "booklet_back" // back of the booklet, seen inside the lid
	KindBackInside  = "back_inside"  // inside of the back insert, under the tray
	KindSpineRight  = "spine_right"  // right-hand spine of the back insert
	// KindFront is the printed front of the case: the booklet's front page, or
	// the front of a Digipak / sleeve. Without one the album cover is used.
	KindFront = "front"
	// inside faces of the back insert's spines, seen in the open case
	KindSpineInside      = "spine_inside"
	KindSpineRightInside = "spine_right_inside"
	// the outer case's sides above and below, the front's edge being the lower
	// one of the top's picture and the upper one of the bottom's
	KindSlipcaseTop    = "slipcase_top"
	KindSlipcaseBottom = "slipcase_bottom"

	// KindOriginal is a scan as it was uploaded or downloaded, many per album. The parts
	// above are cut from one, see Asset.Cut.
	KindOriginal = "original"
	// KindCoverOriginal is the file an uploaded album cover is cut from. A cover is
	// a digital picture, not a scan of a print: it is not among the originals,
	// and goes with the cover.
	KindCoverOriginal = "cover_original"

	KindLogo       = "logo"
	KindBackground = "background"
	KindArtist     = "artist" // artist picture; uses ArtistID, not AlbumID
	KindAvatar     = "avatar" // a user's picture, referenced by User
	KindPhoto      = "photo"  // shown behind the lyrics; AlbumID or ArtistID, many each
	KindBox        = "box"    // print of a box set, referenced by ShelfBox; its original has no AlbumID either
)

var AlbumAssetKinds = map[string]bool{
	KindCover: true, KindBack: true, KindSpine: true, KindDisc: true, KindObi: true,
	KindBookletBack: true, KindBackInside: true, KindSpineRight: true, KindSlipcase: true,
	KindFront: true, KindSpineInside: true, KindSpineRightInside: true,
	KindSlipcaseTop: true, KindSlipcaseBottom: true,
}

// Asset is an uploaded image. Its bytes are the file Files.Assets names by
// SHA256; assets with the same picture share it.
type Asset struct {
	ID       uint   `gorm:"primaryKey"`
	AlbumID  string `gorm:"size:64;index"`
	ArtistID string `gorm:"size:64;index"`
	// Source: "" for uploads, else where it was fetched from (e.g. "deezer") or
	// SourceAI.
	Source     string `gorm:"size:32"`
	SourceInfo string `gorm:"type:text"` // original catalogue entry, including image ID and rights
	Kind       string `gorm:"size:32;index"`
	DiscNo     int
	Mime       string `gorm:"size:64"`
	Size       int64
	Width      int
	Height     int
	SHA256     string `gorm:"size:64;index"`
	// Name is what an original's file was called.
	Name string `gorm:"size:512"`
	// OriginalID and Cut: a part of an original (api.pictureCut as JSON), whose
	// file it shares. Size is 0, and Mime what it is exported as. 0 and "" for a
	// picture of its own.
	OriginalID uint   `gorm:"not null;default:0;index"`
	Cut        string `gorm:"type:text"`
	CreatedAt  time.Time
}

// Extra is something that comes with an album besides its booklet: a photo
// book, cards, a lottery ticket. Its pictures are BookletPages.
type Extra struct {
	ID       uint   `gorm:"primaryKey"`
	AlbumID  string `gorm:"size:64;index"`
	Position int
	Kind     string `gorm:"size:16"` // one of ExtraKinds
	Title    string `gorm:"size:512"`
	// Format is how it is looked through (ExtraFormats): its pictures are the
	// pages of a booklet, the panels of a fold-out, or cards.
	Format string `gorm:"size:16"`
	// Opens is the way a booklet or an accordion opens: "side" or "top".
	Opens string `gorm:"size:8"`
	// SingleSided: every picture is a card of its own. Otherwise they come in
	// pairs, front and back.
	SingleSided bool `gorm:"not null;default:false"`
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

var (
	ExtraKinds   = []string{"photobook", "card", "ticket", "postcard", "sticker", "poster", "other"}
	ExtraFormats = []string{"booklet", "accordion", "sheet", "card"}
)

// BookletPage is one page of an album's booklet (歌词本) or of an Extra: an
// image, text (e.g. lyrics or credits), or both.
type BookletPage struct {
	ID      uint   `gorm:"primaryKey"`
	AlbumID string `gorm:"size:64;index"`
	// ExtraID is the extra it belongs to; 0 = the booklet.
	ExtraID   uint `gorm:"not null;default:0"`
	Position  int
	Title     string `gorm:"size:512"`
	Text      string
	AssetID   *uint
	SongID    string `gorm:"size:64;index"`
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Lyric is the saved lyric for a Navidrome song. Content is the main lyric
// (LRC / enhanced LRC / TTML / YRC / SRT / plain); Romaji is optional
// line-synced LRC aligned by timestamp in the client. Translations are kept
// in LyricTranslation.
type Lyric struct {
	SongID       string `gorm:"primaryKey;size:64"`
	Format       string `gorm:"size:16"`
	Content      string
	Romaji       string
	OffsetMs     int
	Source       string `gorm:"size:32"` // lrclib | netease | upload | manual | navidrome
	SourceID     string `gorm:"size:64"`
	Credits      string `gorm:"size:512"`
	Instrumental bool
	UpdatedAt    time.Time
	UpdatedBy    string `gorm:"size:191"`
}

// LyricTranslation is a song's lyric translated into one language: line-synced
// LRC, aligned to the lyric by timestamp in the client. Lang is a BCP 47 tag,
// or "und" when nobody said which language it is. A language's AI translation
// is a row of its own, beside the one people wrote.
type LyricTranslation struct {
	SongID    string `gorm:"primaryKey;size:64"`
	Lang      string `gorm:"primaryKey;size:35"`
	Content   string
	AI        bool `gorm:"column:ai;primaryKey;not null;default:false"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// SongAccompaniment links a song to another Navidrome audio track that serves
// as its instrumental / off-vocal accompaniment in KTV mode.
type SongAccompaniment struct {
	SongID              string `gorm:"primaryKey;size:64"`
	AccompanimentSongID string `gorm:"size:64;index"`
	// OffsetMs: accompaniment time = song time + OffsetMs.
	OffsetMs int
	// ShowLyrics: playing the accompaniment itself shows this song's lyrics.
	ShowLyrics bool
	UpdatedAt  time.Time
	UpdatedBy  string `gorm:"size:191"`
}

// SongName is a song's title in one language, kept in Liner only. Lang is a BCP
// 47 tag ("ja-Latn" = romaji), or "und" for a title of no stated language. The
// Main one, if any, is shown in place of the file's, which is always read from
// Navidrome.
type SongName struct {
	SongID    string `gorm:"primaryKey;size:64"`
	Lang      string `gorm:"primaryKey;size:35"`
	Title     string `gorm:"size:512"`
	Main      bool   `gorm:"not null;default:false"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// SongTitle is what SongName replaced: the only title a song could be given.
// Links made before that still hold them for undoing.
type SongTitle struct {
	SongID    string `gorm:"primaryKey;size:64"`
	Title     string `gorm:"size:512"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// ArtistCredit is a hand-set split of a credit that names several artists
// ("A × B"), for every album and song with that credit.
type ArtistCredit struct {
	Key       string `gorm:"primaryKey;column:credit_key;size:64"` // ArtistCreditKey(Credit)
	Credit    string `gorm:"type:text"`
	Names     string `gorm:"type:text"` // JSON array
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// ArtistCreditKey ignores case, like the rest of Liner's artist matching.
func ArtistCreditKey(credit string) string {
	return cacheKey(strings.ToLower(strings.TrimSpace(credit)))
}

// ArtistAlias is another name of an artist, set by hand: whoever is credited as
// Name is the artist called Main. Main is never an alias itself.
type ArtistAlias struct {
	Key       string `gorm:"primaryKey;column:alias_key;size:64"` // ArtistCreditKey(Name)
	Name      string `gorm:"type:text"`
	Main      string `gorm:"type:text"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// Song kinds a user can mark by hand. A marked song has no vocals to sing
// along to, so Liner shows no lyrics for it and never fetches any.
const (
	SongKindAccompaniment = "accompaniment" // off-vocal / karaoke version of a song
	SongKindInstrumental  = "instrumental"  // pure music, never had vocals
)

// SongLanguages are the languages a song or album can be marked as. They
// pick the lyric fonts: glyph forms differ between them.
var SongLanguages = map[string]bool{"zh-Hans": true, "zh-Hant": true, "ja": true, "ko": true, "en": true}

// SongLanguage is a hand-set language of a Navidrome song, over its album's
// and what Liner works out.
type SongLanguage struct {
	SongID    string `gorm:"primaryKey;size:64"`
	Language  string `gorm:"size:16"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

// SongMark is the kind of a Navidrome song, set by hand or by linking it as an
// accompaniment.
type SongMark struct {
	SongID string `gorm:"primaryKey;size:64"`
	Kind   string `gorm:"size:32"`
	// FromLink: linking the song set this mark, so unlinking it removes it.
	FromLink  bool `gorm:"not null;default:false"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}
