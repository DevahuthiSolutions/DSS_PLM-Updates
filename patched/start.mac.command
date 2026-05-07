#!/bin/bash
# ============================================================
# DSS PLM — macOS Double-Click Launcher
#
# How to use:
#   1. Right-click this file -> Open (first time only, to bypass Gatekeeper)
#   2. After that, double-click to launch DSS PLM
#
# This opens a Terminal window and starts both backend and frontend.
# Requirements: Node.js 18+, PostgreSQL running
# ============================================================

# Change to the directory this file lives in (works when double-clicked)
cd "$(dirname "$0")"

echo ""
echo "============================================================"
echo "  DSS PLM - macOS Launcher"
echo "============================================================"
echo ""

# ── Node.js check ─────────────────────────────────────────────
if ! command -v node &> /dev/null; then
    echo "ERROR: Node.js not found."
    echo ""
    echo "  Install from: https://nodejs.org  (v18 or later)"
    echo "  Or via Homebrew: brew install node"
    echo ""
    echo "Press Enter to close..."
    read
    exit 1
fi

NODE_VERSION=$(node -v | sed 's/v//')
NODE_MAJOR=$(echo "$NODE_VERSION" | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 18 ]; then
    echo "ERROR: Node.js v18+ required. Found: v$NODE_VERSION"
    echo "  Upgrade at: https://nodejs.org"
    echo ""
    echo "Press Enter to close..."
    read
    exit 1
fi
echo "OK  Node.js v$NODE_VERSION"

# ── PostgreSQL check (optional, warn if missing) ──────────────
if command -v pg_isready &> /dev/null; then
    if pg_isready -q 2>/dev/null; then
        echo "OK  PostgreSQL is accepting connections"
    else
        echo "WARNING: PostgreSQL is not responding. Make sure it is running."
        echo "  Homebrew: brew services start postgresql"
        echo "  Postgres.app: Open Postgres.app and click Start"
    fi
else
    echo "WARNING: pg_isready not found — cannot verify PostgreSQL status."
    echo "  If you have Postgres.app, make sure it is running."
fi

SCRIPT_DIR="$(pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"
FRONTEND_DIR="$SCRIPT_DIR/frontend"

# ── Install dependencies ───────────────────────────────────────
echo ""
echo "Installing backend dependencies..."
cd "$BACKEND_DIR" && npm install --silent
echo "OK  Backend dependencies ready"

echo "Installing frontend dependencies..."
cd "$FRONTEND_DIR" && npm install --silent
echo "OK  Frontend dependencies ready"

echo ""
echo "============================================================"
echo "  Starting servers..."
echo ""
echo "  Backend  ->  http://localhost:3001"
echo "  Frontend ->  http://localhost:5173"
echo ""
echo "  Open http://localhost:5173 in your browser"
echo "  Login:  admin@acme.com / admin123"
echo "============================================================"
echo ""

# Start backend
cd "$BACKEND_DIR"
npm run dev &
BACKEND_PID=$!

sleep 2

# Start frontend
cd "$FRONTEND_DIR"
npm run dev &
FRONTEND_PID=$!

# Open browser after a short delay
(sleep 4 && open http://localhost:5173) &

echo "  Servers running. Close this window to stop."
echo ""

# Trap and cleanup on close
cleanup() {
    echo "Stopping servers..."
    kill $BACKEND_PID  2>/dev/null || true
    kill $FRONTEND_PID 2>/dev/null || true
    exit 0
}
trap cleanup INT TERM

wait $BACKEND_PID $FRONTEND_PID
