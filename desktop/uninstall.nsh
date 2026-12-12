; Include the cleanup tool inside the uninstaller. Never execute an arbitrary
; file under the installation directory with the uninstall process's token.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    ; Native makensis requires Windows separators even for its build-time File command.
    !ifdef APP_ARM64
      File /oname=AegisCleanup.exe "${PROJECT_DIR}\desktop\bin\win-arm64\aegis-helper.exe"
    !else
      File /oname=AegisCleanup.exe "${PROJECT_DIR}\desktop\bin\win-x64\aegis-helper.exe"
    !endif
    ClearErrors
    nsExec::ExecToLog '"$PLUGINSDIR\AegisCleanup.exe" disable'
    Pop $R0
    ${if} $R0 != 0
      MessageBox MB_OK|MB_ICONSTOP "Aegis could not confirm removal of its system rules. The app has been kept. Open Aegis Recovery or ask your administrator for help." /SD IDOK
      SetErrorLevel 1
      Abort
    ${endif}
    SetOutPath "$INSTDIR"
  ${endif}
!macroend
