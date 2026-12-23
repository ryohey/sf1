#!/bin/bash
# Runs main-verify.ts on a work directory without network, with limited memory
# and time, and with write access to <work>/out only.
# Usage: scripts/verify-in-sandbox.sh <work directory>
set -euo pipefail

work=$(realpath "$1")
root=$(realpath "$(dirname "$0")/..")

if ! sudo systemd-run --pipe --wait --collect --quiet \
  --uid="$(id -u)" --gid="$(id -g)" --working-directory="$root" \
  -p MemoryMax="${SF1_MEMORY_MAX:-10G}" -p MemorySwapMax=0 -p RuntimeMaxSec=1200 -p TasksMax=100 \
  -p PrivateNetwork=yes -p NoNewPrivileges=yes -p ProtectSystem=strict \
  -p PrivateTmp=no -p ReadWritePaths="$work/out" \
  "$(realpath "$(command -v node)")" --max-old-space-size=8192 \
  src/ci/main-verify.ts "$work"; then
  # Not started: the runner has a problem, which says nothing about the files
  test -e "$work/out/started"
  rm -rf "$work/out/package"
  echo '{"status":"rejected","message":"the SoundFont could not be processed within the limits of time and memory"}' \
    > "$work/out/result.json"
fi
rm -f "$work/out/started"
