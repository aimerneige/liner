package store

import (
	"path/filepath"
	"strings"
	"testing"
)

// A database from when Navidrome checked the logins.
func TestUpgradeDropsNavidromeLogins(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "t.db")
	db, err := Open("sqlite", dsn)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		"DROP TABLE sessions",
		"CREATE TABLE `sessions` (`id` text,`username` text,`sub_token` text,`sub_salt` text,`is_admin` numeric,`created_at` datetime,`expires_at` datetime,PRIMARY KEY (`id`))",
		"INSERT INTO sessions (id, username, sub_token, sub_salt, is_admin) VALUES ('s', 'bob', 't', 'x', 1)",
		"DROP TABLE users",
		"CREATE TABLE `users` (`user_key` text,`name` text,`role` text,`navidrome_admin` numeric,`avatar_id` integer,`created_at` datetime,`last_login_at` datetime,PRIMARY KEY (`user_key`))",
		"INSERT INTO users (user_key, name, role, navidrome_admin, avatar_id) VALUES ('bob', 'Bob', '', 1, 7)",
	} {
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	for range 2 { // the second time there is nothing left to do
		if db, err = Open("sqlite", dsn); err != nil {
			t.Fatal(err)
		}
		var n int64
		db.Model(&Session{}).Count(&n)
		if n != 0 || db.Migrator().HasColumn(&Session{}, "sub_token") || db.Migrator().HasColumn(&User{}, "navidrome_admin") {
			t.Fatalf("%d sessions left, or old columns", n)
		}
	}
	u, err := FindUser(db, "BOB")
	if err != nil || u == nil || u.Admin() || CheckPassword(u, "") {
		t.Fatalf("user %+v, %v", u, err)
	}
	if has, err := HasUsers(db); err != nil || has {
		t.Fatalf("has users: %v, %v", has, err)
	}
	if err := db.Create(&Session{ID: "new", Username: "bob"}).Error; err != nil {
		t.Fatal(err)
	}
	// setting up with the same name keeps the picture
	if u, err = PutUser(db, "bob", "long enough", RoleAdmin); err != nil || !u.Admin() || u.AvatarID == nil || !CheckPassword(u, "long enough") {
		t.Fatalf("user %+v, %v", u, err)
	}
	if has, _ := HasUsers(db); !has {
		t.Fatal("no users after setup")
	}
}

func TestUpgradeHashesSessionTokens(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "t.db")
	db, err := Open("sqlite", dsn)
	if err != nil {
		t.Fatal(err)
	}
	token := strings.Repeat("ab", 32)
	if err := db.Create(&Session{ID: token, Username: "bob"}).Error; err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second time there is nothing left to do
		if db, err = Open("sqlite", dsn); err != nil {
			t.Fatal(err)
		}
		var ids []string
		db.Model(&Session{}).Pluck("id", &ids)
		if len(ids) != 1 || ids[0] != SessionID(token) {
			t.Fatalf("sessions %v", ids)
		}
	}
}
