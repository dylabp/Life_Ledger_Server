@echo off
setlocal
cd /d "%~dp0.."
if not defined SYNC_SERVER_DATA_DIR set "SYNC_SERVER_DATA_DIR=%CD%\data"
if not exist "%SYNC_SERVER_DATA_DIR%" mkdir "%SYNC_SERVER_DATA_DIR%"
set "ADMIN_USER=%~1"
if "%ADMIN_USER%"=="" set /p "ADMIN_USER=Enter admin username (3-32 chars): "
python -m sync_server.app --create-admin "%ADMIN_USER%"
pause
