#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mkdir -p logs

echo "== 1/4: Dependencies =="
npm install

echo "== 2/4: Typecheck =="
npm run typecheck

echo "== 3/4: Build =="
npm run build

echo "== 4/4: Restart server on port 3000 =="
# توقف سرور قبلی
if command -v lsof >/dev/null 2>&1; then
  lsof -ti:3000 | xargs -r kill -9 2>/dev/null || true
elif command -v fuser >/dev/null 2>&1; then
  fuser -k 3000/tcp 2>/dev/null || true
else
  powershell.exe -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force -ErrorAction SilentlyContinue }" 2>/dev/null || true
fi

sleep 1

nohup npm run start -- -p 3000 > logs/server.log 2>&1 &
echo "Server started in background. PID: $!"
echo "Logs: $ROOT/logs/server.log"
`