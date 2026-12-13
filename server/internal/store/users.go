package store

import (
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Roles an administrator can give a user in Liner.
const (
	RoleAuto     = ""         // follow Navidrome: its admins are admins here
	RoleAdmin    = "admin"    // read and write, plus server settings and users
	RoleReadOnly = "readonly" // browse and play only
)

// User is Liner's record of a Navidrome account: its role here and its
// picture. Accounts and passwords stay in Navidrome; a row appears the first
// time the account is seen.
type User struct {
	// Key is UserKey(Name). Navidrome compares names case-insensitively, so
	// "Bob" and "bob" must share one row (and one role).
	Key  string `gorm:"primaryKey;column:user_key;size:191"`
	Name string `gorm:"size:191"`
	Role string `gorm:"size:16"`
	// NavidromeAdmin is the account's admin flag at its latest login.
	NavidromeAdmin bool
	AvatarID       *uint // Asset of kind KindAvatar
	CreatedAt      time.Time
	LastLoginAt    time.Time
}

func UserKey(name string) string { return strings.ToLower(strings.TrimSpace(name)) }

// Admin reports whether the user has full access.
func (u *User) Admin() bool {
	return u.Role == RoleAdmin || (u.Role == RoleAuto && u.NavidromeAdmin)
}

// EnsureUser returns the account's row, creating it from u when it is new.
func EnsureUser(db *gorm.DB, u User) (*User, error) {
	u.Key = UserKey(u.Name)
	var row User
	res := db.Limit(1).Find(&row, "user_key = ?", u.Key)
	if res.Error != nil || res.RowsAffected > 0 {
		return &row, res.Error
	}
	if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&u).Error; err != nil {
		return nil, err
	}
	return &row, db.First(&row, "user_key = ?", u.Key).Error
}

// RecordLogin stores what Navidrome said about the account just now, leaving
// its Liner role and picture alone.
func RecordLogin(db *gorm.DB, name string, navidromeAdmin bool) error {
	u := User{Key: UserKey(name), Name: name, NavidromeAdmin: navidromeAdmin, LastLoginAt: time.Now().UTC()}
	return db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_key"}},
		DoUpdates: clause.AssignmentColumns([]string{"name", "navidrome_admin", "last_login_at"}),
	}).Create(&u).Error
}

// Setting is a server setting saved from the settings page. It wins over the
// environment; no row means "use the environment's value".
type Setting struct {
	Name      string `gorm:"primaryKey;size:64"`
	Value     string `gorm:"type:text"`
	UpdatedAt time.Time
	UpdatedBy string `gorm:"size:191"`
}

func Settings(db *gorm.DB) (map[string]string, error) {
	var rows []Setting
	if err := db.Find(&rows).Error; err != nil {
		return nil, err
	}
	m := make(map[string]string, len(rows))
	for _, r := range rows {
		m[r.Name] = r.Value
	}
	return m, nil
}

// SaveSetting stores value, or forgets the setting when value is nil.
func SaveSetting(db *gorm.DB, name string, value *string, by string) error {
	if value == nil {
		return db.Delete(&Setting{}, "name = ?", name).Error
	}
	return upsert(db, &Setting{Name: name, Value: *value, UpdatedBy: by})
}
