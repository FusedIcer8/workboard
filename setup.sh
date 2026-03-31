#!/usr/bin/env bash
set -euo pipefail

echo "=== Workboard Setup ==="

# Check Node.js
if ! command -v node &> /dev/null; then
  echo "Error: Node.js is required. Install from https://nodejs.org"
  exit 1
fi

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
  echo "Error: Node.js 18+ required (found $(node -v))"
  exit 1
fi

# Check Claude CLI (optional, needed for task execution)
if command -v claude &> /dev/null; then
  echo "Claude CLI: $(claude --version 2>/dev/null || echo 'installed')"
else
  echo "Warning: Claude CLI not found. Task execution requires 'claude' in PATH."
  echo "  Install: npm install -g @anthropic-ai/claude-code"
fi

# Install dependencies
echo "Installing dependencies..."
npm install

# Create tasks.json from example if it doesn't exist
if [ ! -f tasks.json ]; then
  cp tasks.example.json tasks.json
  echo "Created tasks.json from template"
fi

# Create logs directory
mkdir -p logs

echo ""
echo "Setup complete!"
echo ""
echo "  Start server:  npm start          (http://localhost:3456)"
echo "  Run worker:    npm run worker      (process next queued task)"
echo ""
echo "  Custom port:   PORT=8080 npm start"
