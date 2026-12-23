package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/logger"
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
