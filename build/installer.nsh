; An unsupported Windows is turned away before anything is written (the shared system check, recon-core).
!include "${PROJECT_DIR}\src\main\core\system-check\system-check.nsh"
!macro preInit
  !insertmacro reconSystemCheck
!macroend

; Says the app is installed, so other Recon Towers apps can find it before it has ever been run, and takes that back when
; it's uninstalled. The file holds no secrets: the app's id, name, version and where it starts. The app writes the same file
; itself when it runs. See docs/design/the-suite.md.

; The path with / for \, because a backslash in JSON has to be doubled and Windows reads a forward slash just as well.
; Only the installer uses it, and the uninstaller is built from the same script.
!ifndef BUILD_UNINSTALLER
Function RtSlashes
  StrCpy $1 ""
  StrCpy $2 0
  rtloop:
    StrCpy $3 $0 1 $2
    StrCmp $3 "" rtdone
    StrCmp $3 "\" 0 +2
      StrCpy $3 "/"
    StrCpy $1 "$1$3"
    IntOp $2 $2 + 1
    Goto rtloop
  rtdone:
  Push $1
FunctionEnd
!endif

!macro customInstall
  CreateDirectory "$APPDATA\Recon Towers\app-link\installed"
  StrCpy $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  Call RtSlashes
  Pop $1
  FileOpen $4 "$APPDATA\Recon Towers\app-link\installed\rt-story-tracker.json" w
  FileWrite $4 '{$\r$\n  "id": "rt-story-tracker",$\r$\n  "name": "RT Story Tracker",$\r$\n  "version": "${VERSION}",$\r$\n  "launch": "$1",$\r$\n  "protocol": 1$\r$\n}$\r$\n'
  FileClose $4
!macroend

!macro customUnInstall
  Delete "$APPDATA\Recon Towers\app-link\installed\rt-story-tracker.json"
!macroend

; The app is open while its installer or uninstaller runs. It is asked to close, the way its own close button does, so it
; can ask about unsaved edits; it is never ended while it still has a window. Processes of the app with no window at all
; (a helper left behind, the connector Claude Desktop starts) hold its files too and have nothing to save: those are ended.
!macro RtApp _SCRIPT
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "$$all = @(Get-CimInstance -ClassName Win32_Process | ? { $$_.ExecutablePath -eq $$env:RT_APP_EXE } | % { Get-Process -Id $$_.ProcessId -ErrorAction SilentlyContinue }); $$open = @($$all | ? { $$_.MainWindowHandle -ne 0 }); ${_SCRIPT}"`
  Pop $R0
!macroend
; The path comes from CIM: the installer is 32-bit, and 32-bit PowerShell can't read a 64-bit program's Get-Process path.
; $R0: 0 = not running, 10 = running with a window, 11 = running without one
!macro RtLook
  ${If} $IsPowerShellAvailable == 0
    !insertmacro RtApp "if ($$open.Count) { exit 10 } elseif ($$all.Count) { exit 11 } else { exit 0 }"
  ${Else}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    ${If} $R0 == 0
      StrCpy $R0 10
    ${Else}
      StrCpy $R0 0
    ${EndIf}
  ${EndIf}
!macroend
!macro RtAskToClose
  ${If} $IsPowerShellAvailable == 0
    !insertmacro RtApp "$$open | % { taskkill /PID $$_.Id }; exit 0"
  ${Else}
    nsExec::Exec `"$CmdPath" /C taskkill /FI "USERNAME eq %USERNAME%" /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $R0
  ${EndIf}
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  System::Call 'kernel32::SetEnvironmentVariable(t "RT_APP_EXE", t "$INSTDIR\${APP_EXECUTABLE_FILENAME}")'
  ; After Restart to update the app is already quitting: give it a moment.
  ${If} ${isUpdated}
    StrCpy $R1 0
    rtWaitForUpdate:
      !insertmacro RtLook
      ${If} $R0 == 10
      ${AndIf} $R1 < 10
        IntOp $R1 $R1 + 1
        Sleep 1000
        Goto rtWaitForUpdate
      ${EndIf}
  ${EndIf}

  rtCheck:
    !insertmacro RtLook
    ${If} $R0 == 0
      Goto rtClosed
    ${EndIf}
    ${If} $R0 == 11
      !insertmacro RtApp "$$all | ? { $$_.MainWindowHandle -eq 0 } | Stop-Process -Force; exit 0"
      Sleep 800
      Goto rtCheck
    ${EndIf}
    ${If} ${Silent}
      ; Nobody to ask: try once, and leave the app alone if it has a question of its own on screen.
      !insertmacro RtAskToClose
      StrCpy $R1 0
      rtWaitSilent:
        Sleep 1000
        IntOp $R1 $R1 + 1
        !insertmacro RtLook
        ${If} $R0 != 10
          Goto rtCheck
        ${EndIf}
        IntCmp $R1 15 0 rtWaitSilent
      SetErrorLevel 2
      Quit
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} is open. Save your work, then choose Retry to close it, or Cancel." IDRETRY rtRetry
    SetErrorLevel 2
    Quit
  rtRetry:
    !insertmacro RtAskToClose
    StrCpy $R1 0
    rtWait:
      Sleep 1000
      IntOp $R1 $R1 + 1
      !insertmacro RtLook
      ${If} $R0 == 10
      ${AndIf} $R1 < 8
        Goto rtWait
      ${EndIf}
    Goto rtCheck
  rtClosed:
!macroend

; The old version's uninstaller failed: offer to install over it, in place of an error code.
!macro RtUninstallFailed _ID
  IfErrors 0 +3
  DetailPrint "The old uninstaller could not be started."
  Return
  ${If} $R0 != 0
    DetailPrint "The old uninstaller ended with $R0."
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "The old version of ${PRODUCT_NAME} couldn't be removed.$\r$\n$\r$\nChoose OK to install the new version over it. Your documents and settings are kept. Or choose Cancel to stop." /SD IDOK IDOK rtOverwrite${_ID}
    SetErrorLevel 2
    Quit
    rtOverwrite${_ID}:
    ClearErrors
  ${EndIf}
!macroend
!macro customUnInstallCheck
  !insertmacro RtUninstallFailed A
!macroend
!macro customUnInstallCheckCurrentUser
  !insertmacro RtUninstallFailed B
!macroend

