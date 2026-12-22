//go:build !windows

package tagfile

import "os"

func rename(from, to string) error { return os.Rename(from, to) }
