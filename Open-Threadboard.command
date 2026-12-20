#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
url=http://127.0.0.1:7413
if ! command -v node >/dev/null; then
  printf 'Threadboard requires Node.js 24 or later. Install it, then run this launcher again.\n'
  read -r -p "Press Return to close. " unused
  exit 1
fi
if [[ ! -f dist/index.html ]]; then
  if [[ ! -d node_modules ]]; then npm ci; fi
  npm run build
fi
responds() { curl -fsS --max-time 1 "$url" 2>/dev/null | grep -q 'Threadboard — notes, connected'; }
if ! responds; then
  if lsof -nP -iTCP:7413 -sTCP:LISTEN -t >/dev/null 2>&1; then
    printf 'Port 7413 is already used by another app. Close that app before starting Threadboard.\n'
    read -r -p "Press Return to close. " unused
    exit 1
  fi
  label=local.threadboard.app
  launchctl remove "$label" 2>/dev/null || true
  runtime="$HOME/Library/Application Support/Threadboard/runtime"
  mkdir -p "$runtime/scripts"
  ditto dist "$runtime/dist"
  cp scripts/server.mjs scripts/ai.mjs "$runtime/scripts/"
  if launchctl submit -l "$label" -o "$runtime/server.log" -e "$runtime/server.log" -- "$(command -v node)" "$runtime/scripts/server.mjs"; then
    for i in {1..20}; do
      if responds; then break; fi
      sleep 0.25
    done
  else
    ( for i in {1..20}; do
        if responds; then open -a Safari "$url"; exit; fi
        sleep 0.25
      done
    ) &
    exec node scripts/server.mjs
  fi
fi
if ! responds; then
  printf 'Threadboard did not start. Check Library/Application Support/Threadboard/runtime/server.log.\n'
  read -r -p "Press Return to close. " unused
  exit 1
fi
open -a Safari "$url"
