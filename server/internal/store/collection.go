package store

import "time"

// OwnedCopy is what is known of the disc on the shelf at home: everything in it
// may be empty. An album has one when somebody said they own it.
type OwnedCopy struct {
	// Purchased is YYYY, YYYY-MM or YYYY-MM-DD.
	Purchased string `json:"purchased,omitempty"`
	// Price is a decimal number as it was typed, Currency an ISO 4217 code.
	Price     string `json:"price,omitempty"`
	Currency  string `json:"currency,omitempty"`
	Shop      string `json:"shop,omitempty"`
	Condition string `json:"condition,omitempty"`
	Location  string `json:"location,omitempty"`
	Note      string `json:"note,omitempty"`
}

// Wish is a record somebody would like to have, on the list that everybody
// shares. It is no album of the library; once it is bought, it goes and the
// album gets an OwnedCopy.
type Wish struct {
	ID uint `gorm:"primaryKey" json:"id"`
	// ReleaseID is the MusicBrainz release; empty for one typed in.
	ReleaseID string    `gorm:"size:36;index" json:"releaseId,omitempty"`
	Title     string    `gorm:"size:512" json:"title"`
	Artist    string    `gorm:"size:512" json:"artist"`
	Date      string    `gorm:"size:10" json:"date,omitempty"`
	Country   string    `gorm:"size:16" json:"country,omitempty"`
	CatalogNo string    `gorm:"size:191" json:"catalogNo,omitempty"`
	Barcode   string    `gorm:"size:64" json:"barcode,omitempty"`
	Format    string    `gorm:"size:191" json:"format,omitempty"`
	Note      string    `gorm:"type:text" json:"note,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	CreatedBy string    `gorm:"size:191" json:"-"`
}
