package tagfile

import (
	"errors"
	"fmt"
	"os"
	"time"

	"golang.org/x/sys/windows"
)

// rename waits a moment for programs that have one of the files open, such as
// a virus scanner or Navidrome: Windows moves and replaces no open files.
func rename(from, to string) error {
	var err error
	for end := time.Now().Add(3 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		if err = os.Rename(from, to); err == nil {
			return nil
		}
		if !errors.Is(err, windows.ERROR_SHARING_VIOLATION) && !errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return err
		}
		if time.Now().After(end) {
			break
		}
	}
	// "access denied" also stands for missing rights
	if st, e := os.Stat(to); e == nil && !st.IsDir() && st.Mode().Perm()&0o200 == 0 {
		return err
	}
	return fmt.Errorf("%w: %w", ErrInUse, err)
}
