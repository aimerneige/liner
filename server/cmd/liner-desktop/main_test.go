package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/logger"

	"liner/internal/backup"
	"liner/internal/store"
)

// The client reads the session from the first line of the output, so nothing
// else may get there, whatever the libraries have to say.
func TestOnlyTheSessionGoesToTheClient(t *testing.T) {
	if os.Getenv("LINER_TEST_OUTPUT") != "" {
		client := takeStdout()
		logger.Default.Warn(context.Background(), "from the database")
		fmt.Fprintln(gin.DefaultWriter, "from the router")
		fmt.Println("from somewhere")
		fmt.Fprintln(client, "session")
		os.Exit(0)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestOnlyTheSessionGoesToTheClient$")
	cmd.Env = append(os.Environ(), "LINER_TEST_OUTPUT=1")
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(string(out)); got != "session" {
		t.Errorf("the client reads %q", got)
	}
	if !strings.Contains(stderr.String(), "from the database") {
		t.Errorf("the database's warning is not in the log: %q", stderr.String())
	}
}

func TestRunRestoreExitCodesAndJSON(t *testing.T) {
	root := t.TempDir()
	srcData := filepath.Join(root, "src")
	db, err := store.Open("sqlite", filepath.Join(srcData, "liner", "liner.db"))
	if err != nil {
		t.Fatal(err)
	}
	if sqlDB, err := db.DB(); err == nil {
		sqlDB.Close()
	}

	// Valid backup succeeds with exit code 0 and empty client output.
	goodZip := filepath.Join(root, "good.zip")
	f, err := os.Create(goodZip)
	if err != nil {
		t.Fatal(err)
	}
	if err := backup.Write(t.Context(), f, srcData, "1.0"); err != nil {
		f.Close()
		t.Fatal(err)
	}
	f.Close()

	var out, errOut bytes.Buffer
	dstData := filepath.Join(root, "dst")
	if code := runRestore(t.Context(), &out, &errOut, goodZip, dstData); code != 0 || out.Len() != 0 || errOut.Len() != 0 {
		t.Fatalf("good restore: code=%d out=%q err=%q", code, out.String(), errOut.String())
	}

	// Non-zip -> {"error":"notBackup"} and exit 1.
	plain := filepath.Join(root, "plain.txt")
	if err := os.WriteFile(plain, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	errOut.Reset()
	if code := runRestore(t.Context(), &out, &errOut, plain, dstData); code != 1 {
		t.Fatalf("plain: code=%d, want 1", code)
	}
	var res map[string]string
	if err := json.Unmarshal(out.Bytes(), &res); err != nil || res["error"] != "notBackup" || errOut.Len() == 0 {
		t.Errorf("plain: out=%q err=%q (%v)", out.String(), errOut.String(), err)
	}

	// Newer format -> {"error":"newer"} and exit 1.
	newerZip := filepath.Join(root, "newer.zip")
	nf, err := os.Create(newerZip)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(nf)
	ew, _ := zw.Create("liner-backup.json")
	_, _ = ew.Write([]byte(`{"app":"Liner","format":9,"version":"9.0","created":"2026-01-01T00:00:00Z"}`))
	zw.Close()
	nf.Close()
	out.Reset()
	errOut.Reset()
	res = nil
	if code := runRestore(t.Context(), &out, &errOut, newerZip, dstData); code != 1 {
		t.Fatalf("newer: code=%d, want 1", code)
	}
	if err := json.Unmarshal(out.Bytes(), &res); err != nil || res["error"] != "newer" || errOut.Len() == 0 {
		t.Errorf("newer: out=%q err=%q (%v)", out.String(), errOut.String(), err)
	}

	// Missing file -> {"error":"failed"} and exit 1.
	out.Reset()
	errOut.Reset()
	res = nil
	if code := runRestore(t.Context(), &out, &errOut, filepath.Join(root, "missing.zip"), dstData); code != 1 {
		t.Fatalf("missing: code=%d, want 1", code)
	}
	if err := json.Unmarshal(out.Bytes(), &res); err != nil || res["error"] != "failed" || errOut.Len() == 0 {
		t.Errorf("missing: out=%q err=%q (%v)", out.String(), errOut.String(), err)
	}
}
