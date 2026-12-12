package main

import (
	"errors"
	"os"
	"syscall"
	"unsafe"
)

func showDialog(message string, confirm bool) bool {
	title, _ := syscall.UTF16PtrFromString("Aegis Recovery")
	text, _ := syscall.UTF16PtrFromString(message)
	var flags uintptr = 0x40
	if confirm {
		flags = 0x124
	} // Yes / No, default No.
	answer, _, _ := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), flags)
	return answer == 6
}

type shellExecuteInfo struct {
	Size, Mask                        uint32
	Window                            uintptr
	Verb, File, Parameters, Directory *uint16
	Show                              int32
	Instance, IdList, Class, Key      uintptr
	HotKey                            uint32
	Icon                              uintptr
	Process                           syscall.Handle
}

func launchRemoval(revision string) error {
	me, err := os.Executable()
	if err != nil {
		return err
	}
	var info shellExecuteInfo
	info.Size = uint32(unsafe.Sizeof(info))
	info.Mask = 0x40 | 0x100 // SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC
	info.Verb, _ = syscall.UTF16PtrFromString("runas")
	info.File, _ = syscall.UTF16PtrFromString(me)
	info.Parameters, _ = syscall.UTF16PtrFromString("disable " + revision)
	ok, _, err := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteExW").Call(uintptr(unsafe.Pointer(&info)))
	if ok == 0 {
		return err
	}
	defer syscall.CloseHandle(info.Process)
	state, err := syscall.WaitForSingleObject(info.Process, 300000)
	if err != nil || state != syscall.WAIT_OBJECT_0 {
		return errors.New("Removal timed out.")
	}
	var code uint32
	if err := syscall.GetExitCodeProcess(info.Process, &code); err != nil || code != 0 {
		return errors.New("Removal failed.")
	}
	return nil
}
