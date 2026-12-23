package store

import (
	"crypto/sha256"
	"encoding/base32"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	RoleAdmin    = "admin"    // read and write, plus server settings and users
	RoleReadOnly = "readonly" // browse and play only
)

// User is a Liner account. Accounts are Liner's own and unrelated to the ones
// in Navidrome, which Liner reaches through a single configured connection.
type User struct {
	// Key is UserKey(Name): names are unique regardless of case.
	Key  string `gorm:"primaryKey;column:user_key;size:191"`
	Name string `gorm:"size:191"`
	Role string `gorm:"size:16"`
	// PasswordHash is a bcrypt hash. Empty (rows from when Navidrome checked
	// passwords) means the account cannot log in until it is given a password.
	PasswordHash string `gorm:"size:100"`
	AvatarID     *uint  // Asset of kind KindAvatar
	CreatedAt    time.Time
	LastLoginAt  *time.Time
}

func UserKey(name string) string { return strings.ToLower(strings.TrimSpace(name)) }

// Admin reports whether the user has full access; anything else is read-only.
func (u *User) Admin() bool { return u.Role == RoleAdmin }

var (
	ErrUserName = errors.New("the username must have 1 to 40 characters")
	ErrPassword = errors.New("the password must have at least 8 characters and at most 72 bytes")
)

// CheckUserName returns the name to store.
func CheckUserName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if n := utf8.RuneCountInString(name); n < 1 || n > 40 || !utf8.ValidString(name) || strings.ContainsFunc(name, unicode.IsControl) {
		return "", ErrUserName
	}
	return name, nil
}

// HashPassword checks and hashes a new password. bcrypt reads 72 bytes.
func HashPassword(p string) (string, error) {
	if utf8.RuneCountInString(p) < 8 || len(p) > 72 {
		return "", ErrPassword
	}
	h, err := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
	return string(h), err
}

// dummyHash makes a login for an unknown name take as long as a real one.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("no such user"), bcrypt.DefaultCost)

// CheckPassword reports whether p is the user's password; u may be nil.
func CheckPassword(u *User, p string) bool {
	if u == nil || u.PasswordHash == "" {
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(p))
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(p)) == nil
}

// FindUser returns nil when there is no such user.
func FindUser(db *gorm.DB, name string) (*User, error) {
	var u User
	res := db.Limit(1).Find(&u, "user_key = ?", UserKey(name))
	if res.Error != nil || res.RowsAffected == 0 {
		return nil, res.Error
	}
	return &u, nil
}

// HasUsers reports whether anyone can log in; if not, the first administrator
// has yet to be created.
func HasUsers(db *gorm.DB) (bool, error) {
	var n int64
	err := db.Model(&User{}).Where("password_hash <> ''").Count(&n).Error
	return n > 0, err
}

// PutUser creates the account, or gives an existing one this password and role.
func PutUser(db *gorm.DB, name, password, role string) (*User, error) {
	name, err := CheckUserName(name)
	if err != nil {
		return nil, err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return nil, err
	}
	u := User{Key: UserKey(name), Name: name, Role: role, PasswordHash: hash}
	err = db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_key"}},
		DoUpdates: clause.AssignmentColumns([]string{"name", "role", "password_hash"}),
	}).Create(&u).Error
	if err != nil {
		return nil, err
	}
	return FindUser(db, name)
}

// SessionID is what the database keeps of a session's token, so that a copy of
// the database logs nobody in.
func SessionID(token string) string {
	sum := sha256.Sum256([]byte(token))
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(sum[:])
}

// hashSessionTokens replaces the tokens that older versions stored as they
// are; everyone stays logged in. Tokens have 64 characters, ids 52.
func hashSessionTokens(db *gorm.DB) error {
	var old []string
	if err := db.Model(&Session{}).Where("LENGTH(id) = 64").Pluck("id", &old).Error; err != nil || len(old) == 0 {
		return err
	}
	return db.Transaction(func(tx *gorm.DB) error {
		for _, token := range old {
			if err := tx.Model(&Session{}).Where("id = ?", token).Update("id", SessionID(token)).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// dropNavidromeLogins removes what is left from when people logged in with
// Navidrome accounts: sessions named after those accounts (which must not turn
// into sessions of a Liner account of the same name) and their tokens.
func dropNavidromeLogins(db *gorm.DB) error {
	m := db.Migrator()
	if m.HasColumn(&Session{}, "sub_token") {
		if err := db.Where("1 = 1").Delete(&Session{}).Error; err != nil {
			return err
		}
	}
	for _, c := range []struct {
		model any
		name  string
	}{{&Session{}, "sub_salt"}, {&Session{}, "is_admin"}, {&User{}, "navidrome_admin"}, {&Session{}, "sub_token"}} {
		if m.HasColumn(c.model, c.name) {
			if err := m.DropColumn(c.model, c.name); err != nil {
				return fmt.Errorf("drop column %s: %w", c.name, err)
			}
		}
	}
	return nil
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

// SaveSettings stores the values together; a nil value forgets the setting.
func SaveSettings(db *gorm.DB, values map[string]*string, by string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		for name, v := range values {
			var err error
			if v == nil {
				err = tx.Delete(&Setting{}, "name = ?", name).Error
			} else {
				err = upsert(tx, &Setting{Name: name, Value: *v, UpdatedBy: by})
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
}
