@echo off
setlocal
cd /d "%~dp0"
if not defined SYNC_SERVER_DATA_DIR set "SYNC_SERVER_DATA_DIR=%~dp0data"
if not exist "%SYNC_SERVER_DATA_DIR%" mkdir "%SYNC_SERVER_DATA_DIR%"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -m sync_server.app %*
    pause
    exit /b %errorlevel%
)
where py >nul 2>nul
if %errorlevel%==0 (
    py -3 -m sync_server.app %*
    pause
    exit /b %errorlevel%
)
where python >nul 2>nul
if %errorlevel%==0 (
    python -m sync_server.app %*
    pause
    exit /b %errorlevel%
)
echo Python 3 not found. Running scripts\install-server.bat...
call scripts\install-server.bat
