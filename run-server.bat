@echo off
setlocal
cd /d "%~dp0"
if not defined SYNC_SERVER_DATA_DIR set "SYNC_SERVER_DATA_DIR=%~dp0data"
if not exist "%SYNC_SERVER_DATA_DIR%" mkdir "%SYNC_SERVER_DATA_DIR%"
python -m sync_server.app %*
pause
