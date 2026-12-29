@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0.."

echo ==================================================
echo   LifeLedger Sync Server Installer (Windows)
echo ==================================================

REM 1. Check / auto-install Python 3 via winget
where py >nul 2>nul
if %errorlevel% neq 0 (
    where python >nul 2>nul
    if %errorlevel% neq 0 (
        echo Python 3 not found. Attempting auto-install via winget...
        where winget >nul 2>nul
        if %errorlevel%==0 (
            winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
        ) else (
            echo ERROR: winget not found. Install Python 3.12+ from https://www.python.org/downloads/ ^(check "Add python.exe to PATH"^).
            pause
            exit /b 1
        )
    )
)

REM 2. Check / auto-install Git CLI via winget (for Git Auto Updater)
where git >nul 2>nul
if %errorlevel% neq 0 (
    echo Git CLI not found. Attempting auto-install via winget...
    where winget >nul 2>nul
    if %errorlevel%==0 (
        winget install -e --id Git.Git --accept-package-agreements --accept-source-agreements
    ) else (
        echo Note: winget not found; Git CLI is optional ^(Cloud ZIP updater still works^).
    )
)

REM Refresh PATH hint for newly installed Python/Git
set "PY_CMD="
where py >nul 2>nul && set "PY_CMD=py -3"
if not defined PY_CMD (
    where python >nul 2>nul && set "PY_CMD=python"
)
if not defined PY_CMD (
    echo Python was installed — please close and reopen this window, then run scripts\install-server.bat again.
    pause
    exit /b 1
)

REM 3. Create .venv & install requirements.txt (pywebpush for closed-app iOS push)
if exist "requirements.txt" (
    if not exist ".venv\Scripts\python.exe" (
        echo Creating virtual environment ^(.venv^)...
        %PY_CMD% -m venv .venv
    )
    if exist ".venv\Scripts\python.exe" (
        echo Installing Python dependencies ^(including pywebpush for closed-app iOS push^)...
        ".venv\Scripts\python.exe" -m pip install --upgrade pip >nul 2>nul
        ".venv\Scripts\python.exe" -m pip install -r requirements.txt
        if %errorlevel%==0 (
            echo OK: Closed-App iOS Web Push ^(pywebpush^) installed!
        ) else (
            echo Note: Optional pywebpush install failed; core server still works on Python stdlib.
        )
    ) else (
        %PY_CMD% -m pip install -r requirements.txt
    )
)

echo.
echo Setup complete!
echo   1. First time: run scripts\setup-admin.bat
echo   2. Start server: run run-server.bat
pause
