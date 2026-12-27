; NSIS Installer Script for LifeLedger Sync Server (Windows 10 / 11)
; Builds: dist\LifeLedger-Server-Setup.exe
; Installs per-user (no admin required) and preserves data\ and .env on upgrades and uninstall!

!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "6.0.128"
!endif

!define MUI_ICON "..\electron\icon.ico"
!define MUI_UNICON "..\electron\icon.ico"

Name "LifeLedger Server ${APP_VERSION}"
OutFile "..\dist\LifeLedger-Server-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\LifeLedgerServer"
InstallDirRegKey HKCU "Software\LifeLedgerServer" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchServer
!define MUI_FINISHPAGE_RUN_TEXT "Launch LifeLedger Server now"
!insertmacro MUI_PAGE_FINISH

Function LaunchServer
  !ifdef HAS_ELECTRON_RUNTIME
    Exec '"$INSTDIR\electron-runtime\electron.exe" "$INSTDIR\electron"'
  !else
    Exec '"$INSTDIR\run-server-desktop.bat"'
  !endif
FunctionEnd

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "LifeLedger Server" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"

  File "..\run-server.bat"
  File "..\run-server.sh"
  File "..\run-server-desktop.bat"
  File "..\run-server-desktop.sh"
  File "..\install-server.bat"
  File "..\install-server.sh"
  File "..\install-server-desktop.sh"
  File "..\setup-admin.bat"
  File "..\setup-admin.sh"
  File "..\requirements.txt"
  File "..\config.example.env"
  File "..\README.md"
  File "..\package_clean.py"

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
  !endif

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\LifeLedgerServer" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "DisplayName" "LifeLedger Server"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "DisplayIcon" "$INSTDIR\electron\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "Publisher" "LifeLedger Personal Project"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer" "NoRepair" 1

  CreateDirectory "$SMPROGRAMS\LifeLedger Server"
  SetOutPath "$INSTDIR"
  !ifdef HAS_ELECTRON_RUNTIME
    CreateShortCut "$SMPROGRAMS\LifeLedger Server\LifeLedger Server.lnk" "$INSTDIR\electron-runtime\electron.exe" '"$INSTDIR\electron"' "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
    CreateShortCut "$DESKTOP\LifeLedger Server.lnk" "$INSTDIR\electron-runtime\electron.exe" '"$INSTDIR\electron"' "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
  !else
    CreateShortCut "$SMPROGRAMS\LifeLedger Server\LifeLedger Server.lnk" "$INSTDIR\run-server-desktop.bat" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
    CreateShortCut "$DESKTOP\LifeLedger Server.lnk" "$INSTDIR\run-server-desktop.bat" "" "$INSTDIR\electron\icon.ico" 0 SW_SHOWNORMAL "" "LifeLedger Sync Server & Admin Console"
  !endif
  CreateShortCut "$SMPROGRAMS\LifeLedger Server\Uninstall LifeLedger Server.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\electron\icon.ico" 0
SectionEnd

Section "Uninstall"
  ; Remove program files ONLY — keep $INSTDIR\data\ and .env SAFE!
  Delete "$INSTDIR\run-server.bat"
  Delete "$INSTDIR\run-server.sh"
  Delete "$INSTDIR\run-server-desktop.bat"
  Delete "$INSTDIR\run-server-desktop.sh"
  Delete "$INSTDIR\install-server.bat"
  Delete "$INSTDIR\install-server.sh"
  Delete "$INSTDIR\install-server-desktop.sh"
  Delete "$INSTDIR\setup-admin.bat"
  Delete "$INSTDIR\setup-admin.sh"
  Delete "$INSTDIR\requirements.txt"
  Delete "$INSTDIR\config.example.env"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\package_clean.py"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\sync_server"
  RMDir /r "$INSTDIR\web"
  RMDir /r "$INSTDIR\pwa"
  RMDir /r "$INSTDIR\electron"
  RMDir /r "$INSTDIR\electron-runtime"
  RMDir "$INSTDIR"

  Delete "$DESKTOP\LifeLedger Server.lnk"
  RMDir /r "$SMPROGRAMS\LifeLedger Server"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LifeLedgerServer"
  DeleteRegKey HKCU "Software\LifeLedgerServer"
SectionEnd
