//go:build darwin || linux

package main

import (
	"os"
	"syscall"
)

func hostsPath() (string, error) { return "/etc/hosts", nil }
func lockHosts(target string) (func(), error) {
	fd, e := syscall.Open(target+".aegis-lock", syscall.O_CREAT|syscall.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if e != nil {
		return nil, e
	}
	if e = syscall.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		syscall.Close(fd)
		return nil, e
	}
	return func() { syscall.Flock(fd, syscall.LOCK_UN); syscall.Close(fd) }, nil
}
func preserve(file *os.File, info os.FileInfo) error {
	stat := info.Sys().(*syscall.Stat_t)
	if e := file.Chown(int(stat.Uid), int(stat.Gid)); e != nil {
		return e
	}
	return file.Chmod(info.Mode().Perm())
}
func replaceFile(source, target string) error { return os.Rename(source, target) }
