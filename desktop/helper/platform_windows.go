//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")

func hostsPath() (string, error) {
	buf := make([]uint16, 32768)
	n, _, _ := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		return "", errors.New("Windows system directory is unavailable.")
	}
	return filepath.Join(syscall.UTF16ToString(buf[:n]), "drivers", "etc", "hosts"), nil
}
func lockHosts(target string) (func(), error) {
	p, e := syscall.UTF16PtrFromString(target + ".aegis-lock")
	if e != nil {
		return nil, e
	}
	handle, e := syscall.CreateFile(p, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL|0x00200000, 0)
	if e != nil {
		return nil, e
	}
	var info syscall.ByHandleFileInformation
	if e = syscall.GetFileInformationByHandle(handle, &info); e != nil || info.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		syscall.CloseHandle(handle)
		return nil, errors.New("Invalid protection lock.")
	}
	return func() { syscall.CloseHandle(handle) }, nil
}
func preserve(file *os.File, info os.FileInfo) error { return file.Chmod(info.Mode().Perm()) }
func replaceFile(source, target string) error {
	src, e := syscall.UTF16PtrFromString(source)
	if e != nil {
		return e
	}
	dst, e := syscall.UTF16PtrFromString(target)
	if e != nil {
		return e
	}
	ok, _, err := kernel.NewProc("ReplaceFileW").Call(uintptr(unsafe.Pointer(dst)), uintptr(unsafe.Pointer(src)), 0, 0, 0, 0)
	if ok == 0 {
		return err
	}
	return nil
}
