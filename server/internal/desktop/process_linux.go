package desktop

import (
	"os"
	"os/exec"
	"runtime"
	"syscall"
)

func terminate(p *os.Process) error { return p.Signal(syscall.SIGTERM) }

// runBound runs cmd so that it ends with this process, however that ends.
func runBound(cmd *exec.Cmd) error {
	// the signal comes when the thread that started the process ends
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
	return cmd.Run()
}
