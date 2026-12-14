#!/usr/bin/env bash
set -euo pipefail
"$1" &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null || true' EXIT
sleep 8
kill -0 "$pid"
