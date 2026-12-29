; NSIS Installer Script for LifeLedger Sync Server (Windows 10 / 11)
; Builds: dist\LifeLedger-Server-Setup.exe
;
; * Per-user install (no admin needed). data\ and .env are never touched (install, repair or uninstall).
; * Run it again on a machine that already has the server and it offers Repair / Uninstall.
;   Silent repair:  LifeLedger-Server-Setup.exe /S /REPAIR
; * With HAS_ELECTRON_RUNTIME the bundled electron-runtime\LifeLedger-Server.exe is a real program of its own,
;   so the taskbar pins and reopens "LifeLedger Server" (never plain Electron).

Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!insertmacro GetParameters
!insertmacro GetOptions

!ifndef APP_VERSION
  !define APP_VERSION "10.21.12"
!endif

!define MUI_ICON "..\electron\icon.ico"
!define MUI_UNICON "..\electron\icon.ico"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer"

Name "LifeLedger Server ${APP_VERSION}"
OutFile "..\dist\LifeLedger-Server-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\LifeLedgerServer"
InstallDirRegKey HKCU "Software\LifeLedgerServer" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ABORTWARNING

Var Repair

!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfRepair
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfRepair
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchServer
!define MUI_FINISHPAGE_RUN_TEXT "Launch LifeLedger Server now"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function SkipIfRepair
  ${If} $Repair == 1
    Abort
  ${EndIf}
FunctionEnd

Function LaunchServer
  !ifdef HAS_ELECTRON_RUNTIME
    Exec '"$INSTDIR\electron-runtime\LifeLedger-Server.exe"'
  !else
    Exec '"$INSTDIR\scripts\run-server-desktop.bat"'
  !endif
FunctionEnd

; Already installed? Offer Repair / Uninstall instead of a blind reinstall.
Function .onInit
  StrCpy $Repair 0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/REPAIR" $1
  ${IfNot} ${Errors}
    StrCpy $Repair 1
  ${EndIf}
  ClearErrors

  ReadRegStr $2 HKCU "Software\LifeLedgerServer" "InstallDir"
  ${If} $2 != ""
  ${AndIf} ${FileExists} "$2\sync_server\app.py"
    StrCpy $INSTDIR $2
    ${If} $Repair == 0
      IfSilent silent_existing ask_existing
      silent_existing:
        StrCpy $Repair 1
        Goto init_done
      ask_existing:
        MessageBox MB_YESNOCANCEL|MB_ICONQUESTION "LifeLedger Server is already installed in:$\r$\n$2$\r$\n$\r$\nYes  =  Repair it (reinstall the program files and fix the shortcuts)$\r$\nNo  =  Uninstall it$\r$\nCancel  =  Do nothing$\r$\n$\r$\nYour data and settings are never touched." IDYES choose_repair IDNO choose_uninstall
        Quit
      choose_repair:
        StrCpy $Repair 1
        Goto init_done
      choose_uninstall:
        Exec '"$2\Uninstall.exe"'
        Quit
    ${EndIf}
  ${Else}
    StrCpy $Repair 0
  ${EndIf}
  init_done:
FunctionEnd

Section "LifeLedger Server" SecMain
  SectionIn RO

  ; Close a running copy so its files can be replaced (data is safe either way).
  nsExec::ExecToLog 'taskkill /IM LifeLedger-Server.exe'
  Sleep 1500
  nsExec::ExecToLog 'taskkill /F /IM LifeLedger-Server.exe'

  SetOutPath "$INSTDIR"

  File "..\run-server.bat"
  File "..\run-server.sh"
  File "..\requirements.txt"
  File "..\config.example.env"
  File "..\README.md"
  File "..\package_clean.py"

  SetOutPath "$INSTDIR\scripts"
  File /r "..\scripts\*.*"

  SetOutPath "$INSTDIR\sync_server"
  File /r /x "__pycache__" /x "*.pyc" "..\sync_server\*.*"

  SetOutPath "$INSTDIR\web"
  File /r "..\web\*.*"

  SetOutPath "$INSTDIR\pwa"
  File /r "..\pwa\*.*"

  SetOutPath "$INSTDIR\electron"
  File /r "..\electron\*.*"

  !ifdef HAS_ELECTRON_RUNTIME
    SetOutPath "$INSTDIR\electron-runtime"
    File /r "..\electron-runtime\*.*"
    Delete "$INSTDIR\electron-runtime\electron.exe"
  !endif

  ; Clean up files that older versions kept in the install root (now in scripts\)
  Delete "$INSTDIR\run-server-desktop.bat"
  Delete "$INSTDIR\run-server-desktop.sh"
  Delete "$INSTDIR\install-server.bat"
  Delete "$INSTDIR\install-server.sh"
  Delete "$INSTDIR\install-server-desktop.sh"
  Delete "$INSTDIR\setup-admin.bat"
  Delete "$INSTDIR\setup-admin.sh"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\LifeLedgerServer" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "LifeLedger Server"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\electron\icon.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "LifeLedger Personal Project"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1

  ; Start Menu & Desktop shortcuts. The runtime build then rewrites them from LifeLedger-Server.exe itself so they carry
  ; the window's AppUserModelID (this is what makes taskbar pinning stick).
  CreateDirectory "$SMPROGRAMS\LifeLedger Server"
  SetOutPath "$INSTDIR"
  !ifdef HAS_ELECTRON_RUNTIME
    CreateShortCut "$SMPROGRAMS\LifeLedger Server\LifeLedger Server.lnk" "$INSTDIR\electron-runtime\LifeLedger-Server.exe" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
    CreateShortCut "$DESKTOP\LifeLedger Server.lnk" "$INSTDIR\electron-runtime\LifeLedger-Server.exe" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
    CreateShortCut "$SMPROGRAMS\LifeLedger Server\Repair LifeLedger Server shortcuts.lnk" "$INSTDIR\electron-runtime\LifeLedger-Server.exe" "--repair-shortcuts" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "Fix the Desktop, Start Menu and taskbar shortcuts"
    ; Not ExecWait: never let a slow window start block the installer. It rewrites the shortcuts and exits by itself.
    Exec '"$INSTDIR\electron-runtime\LifeLedger-Server.exe" --repair-shortcuts'
    Sleep 3000
  !else
    CreateShortCut "$SMPROGRAMS\LifeLedger Server\LifeLedger Server.lnk" "$INSTDIR\scripts\run-server-desktop.bat" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
    CreateShortCut "$DESKTOP\LifeLedger Server.lnk" "$INSTDIR\scripts\run-server-desktop.bat" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
  !endif
  CreateShortCut "$SMPROGRAMS\LifeLedger Server\Uninstall LifeLedger Server.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\electron\icon.ico" 0
SectionEnd

Section "Uninstall"
  ; Remove program files ONLY. $INSTDIR\data\ and .env stay safe.
  nsExec::ExecToLog 'taskkill /F /IM LifeLedger-Server.exe'

  Delete "$INSTDIR\run-server.bat"
  Delete "$INSTDIR\run-server.sh"
  Delete "$INSTDIR\requirements.txt"
  Delete "$INSTDIR\config.example.env"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\package_clean.py"
  Delete "$INSTDIR\Uninstall.exe"
  ; leftovers from older versions that kept these in the root
  Delete "$INSTDIR\run-server-desktop.bat"
  Delete "$INSTDIR\run-server-desktop.sh"
  Delete "$INSTDIR\install-server.bat"
  Delete "$INSTDIR\install-server.sh"
  Delete "$INSTDIR\install-server-desktop.sh"
  Delete "$INSTDIR\setup-admin.bat"
  Delete "$INSTDIR\setup-admin.sh"
  RMDir /r "$INSTDIR\scripts"
  RMDir /r "$INSTDIR\sync_server"
  RMDir /r "$INSTDIR\web"
  RMDir /r "$INSTDIR\pwa"
  RMDir /r "$INSTDIR\electron"
  RMDir /r "$INSTDIR\electron-runtime"
  RMDir "$INSTDIR"

  Delete "$DESKTOP\LifeLedger Server.lnk"
  RMDir /r "$SMPROGRAMS\LifeLedger Server"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\LifeLedgerServer"
SectionEnd
