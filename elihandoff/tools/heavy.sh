#!/usr/bin/env bash
# Run a heavy command (vitest, verify, playwright, build, npm run content) while holding the shared
# machine lock, so only one heavy job runs at a time. The box is shared and memory is short.
#
#   bash elihandoff/tools/heavy.sh <label> <command...>
#   e.g. bash elihandoff/tools/heavy.sh appA npx vitest run --config vitest.config.ts --maxWorkers=1 src/App.test.tsx
#
# The lock is a directory (mkdir is atomic). A lock older than 40 minutes is treated as stale.
cd "$(dirname "$0")/../.." || exit 1
LOCK=.cache/heavy-lock
mkdir -p .cache
label="$1"; shift
waited=0
until mkdir "$LOCK" 2>/dev/null; do
  if [ -f "$LOCK/owner" ] && [ $(( $(date +%s) - $(stat -c %Y "$LOCK/owner" 2>/dev/null || date +%s) )) -gt 2400 ]; then
    echo "[heavy] stale lock held by $(cat "$LOCK/owner"); breaking it" >&2
    rm -rf "$LOCK"
    continue
  fi
  if [ $(( waited % 120 )) -eq 0 ]; then echo "[heavy] $label waiting for lock held by $(cat "$LOCK/owner" 2>/dev/null)" >&2; fi
  sleep 15; waited=$((waited + 15))
done
echo "$label $(date +%H:%M:%S) $*" > "$LOCK/owner"
trap 'rm -rf "$LOCK"' EXIT INT TERM
"$@"
