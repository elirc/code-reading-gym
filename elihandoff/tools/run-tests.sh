#!/usr/bin/env bash
# Runs each test file on its own, retrying when the worker fails to start (a saturated CPU), and
# prints one summary line per file. Usage: run-tests.sh <repo> <out-log> <config> <file>...
cd "$1" || exit 1
out="$2"; cfg="$3"; shift 3
: > "$out"
for f in "$@"; do
  for attempt in 1 2 3 4 5 6; do
    log=$(npx vitest run --config "$cfg" --maxWorkers=1 "$f" 2>&1)
    if echo "$log" | grep -q "Failed to start\|Timeout starting"; then
      echo "[$f] worker did not start (attempt $attempt)" >> "$out"
      sleep 20
      continue
    fi
    echo "=== $f" >> "$out"
    echo "$log" | grep -vE "^\s+at " | grep -E "×|FAIL|Tests |Test Files|AssertionError|Expected|Received|Unable to find|TestingLibrary|\.test\.tsx?:[0-9]" | head -60 >> "$out"
    break
  done
done
echo "ALL DONE" >> "$out"
