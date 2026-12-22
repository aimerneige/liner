//go:build unix && !linux

package desktop

import (
	"os"
	"os/exec"
	"syscall"
)

func terminate(p *os.Process) error { return p.Signal(syscall.SIGTERM) }

func runBound(cmd *exec.Cmd) error { return cmd.Run() }
