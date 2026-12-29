@echo off
setlocal
cd /d "%~dp0.."

if exist "electron-runtime\LifeLedger-Server.exe" (
    start "" "electron-runtime\LifeLedger-Server.exe" %*
    exit /b 0
)

if exist "electron-runtime\electron.exe" (
    start "" "electron-runtime\electron.exe" "electron" %*
    exit /b 0
)

where electron >nul 2>nul
if %errorlevel%==0 (
    start "" electron "electron" %*
    exit /b 0
)

echo Electron runtime not bundled in this ZIP — starting server and opening Admin Console in browser!
echo Tip: Drop an Electron runtime folder into electron-runtime\ for a standalone native window.
start "" cmd /c "timeout /t 2 >nul && start http://127.0.0.1:8750/"
call run-server.bat
