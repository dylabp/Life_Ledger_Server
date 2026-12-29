#!/usr/bin/env bash
set -euo pipefail

# LifeLedger Sync Server — One-Click Auto-Installer (Linux / macOS)
# Auto-installs Python 3, pip/venv, Git CLI, and optional dependencies (pywebpush for closed-app iOS push).

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

echo "=================================================="
echo "  LifeLedger Sync Server Installer"
echo "=================================================="

SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

install_pkgs() {
  if command -v apt-get >/dev/null 2>&1; then
    echo "-> Using apt-get to install: $*"
    $SUDO apt-get update -y
    $SUDO apt-get install -y "$@"
  elif command -v pacman >/dev/null 2>&1; then
    echo "-> Using pacman to install: $*"
    $SUDO pacman -Sy --noconfirm "$@"
  elif command -v dnf >/dev/null 2>&1; then
    echo "-> Using dnf to install: $*"
    $SUDO dnf install -y "$@"
  elif command -v yum >/dev/null 2>&1; then
    echo "-> Using yum to install: $*"
    $SUDO yum install -y "$@"
  elif command -v zypper >/dev/null 2>&1; then
    echo "-> Using zypper to install: $*"
    $SUDO zypper --non-interactive install "$@"
  elif command -v apk >/dev/null 2>&1; then
    echo "-> Using apk to install: $*"
    $SUDO apk add --no-cache "$@"
  elif command -v brew >/dev/null 2>&1; then
    echo "-> Using Homebrew to install: $*"
    brew install "$@"
  else
    echo "WARNING: No supported package manager found. Please install manually: $*" >&2
    return 1
  fi
}

# 1. Ensure Python 3 + Git CLI are installed
NEED_PY=0
NEED_GIT=0
if ! command -v python3 >/dev/null 2>&1; then NEED_PY=1; fi
if ! command -v git >/dev/null 2>&1; then NEED_GIT=1; fi

if [ "$NEED_PY" -eq 1 ] || [ "$NEED_GIT" -eq 1 ]; then
  if command -v apt-get >/dev/null 2>&1; then
    PKGS=()
    [ "$NEED_PY" -eq 1 ] && PKGS+=(python3 python3-pip python3-venv)
    [ "$NEED_GIT" -eq 1 ] && PKGS+=(git)
    install_pkgs "${PKGS[@]}" || true
  elif command -v pacman >/dev/null 2>&1; then
    PKGS=()
    [ "$NEED_PY" -eq 1 ] && PKGS+=(python python-pip)
    [ "$NEED_GIT" -eq 1 ] && PKGS+=(git)
    install_pkgs "${PKGS[@]}" || true
  elif command -v brew >/dev/null 2>&1; then
    PKGS=()
    [ "$NEED_PY" -eq 1 ] && PKGS+=(python)
    [ "$NEED_GIT" -eq 1 ] && PKGS+=(git)
    install_pkgs "${PKGS[@]}" || true
  elif command -v apk >/dev/null 2>&1; then
    PKGS=()
    [ "$NEED_PY" -eq 1 ] && PKGS+=(python3 py3-pip)
    [ "$NEED_GIT" -eq 1 ] && PKGS+=(git)
    install_pkgs "${PKGS[@]}" || true
  else
    PKGS=()
    [ "$NEED_PY" -eq 1 ] && PKGS+=(python3 python3-pip)
    [ "$NEED_GIT" -eq 1 ] && PKGS+=(git)
    install_pkgs "${PKGS[@]}" || true
  fi
fi

# Ensure python3-venv exists on Debian/Ubuntu even when python3 was pre-installed
if command -v python3 >/dev/null 2>&1 && ! python3 -m venv --help >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    echo "-> Installing python3-venv..."
    install_pkgs python3-venv || true
  fi
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: Python 3 is still not available. Install Python 3.10+ and re-run scripts/install-server.sh." >&2
  exit 1
fi

echo "✓ Python: $(python3 --version)"
if command -v git >/dev/null 2>&1; then
  echo "✓ Git:    $(git --version)"
else
  echo "! Git CLI not found (optional — needed only for Git-based Auto Updater)."
fi

# 2. Create isolated .venv and install optional deps (pywebpush for closed-app iOS push)
if [ -f "$APP_DIR/requirements.txt" ]; then
  if [ ! -d "$APP_DIR/.venv" ]; then
    echo "-> Creating Python virtual environment (.venv)..."
    python3 -m venv "$APP_DIR/.venv" || true
  fi
  if [ -x "$APP_DIR/.venv/bin/python" ]; then
    echo "-> Installing Python dependencies into .venv (including pywebpush)..."
    "$APP_DIR/.venv/bin/python" -m pip install --upgrade pip >/dev/null 2>&1 || true
    if "$APP_DIR/.venv/bin/python" -m pip install -r "$APP_DIR/requirements.txt"; then
      echo "✓ Closed-App iOS Web Push (pywebpush) installed!"
    else
      echo "! Optional dependency install failed — core sync server still works on stdlib."
    fi
  else
    echo "-> Installing Python dependencies (fallback: --user)..."
    python3 -m pip install --user -r "$APP_DIR/requirements.txt" || \
      echo "! Optional dependency install failed — core sync server still works on stdlib."
  fi
fi

echo ""
echo "Setup complete! Next steps:"
echo "  1. Create your admin account (first time): scripts/setup-admin.sh"
echo "  2. Start the server:                       ./run-server.sh"
