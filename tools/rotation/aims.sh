#!/usr/bin/env bash
# Every direction's 90° nose swing for each way at once, then the build: `pnpm aims`, or `pnpm aims build` to only rebuild.
set -euo pipefail
cd "$(dirname "$0")/../.."
jiti=node_modules/.bin/jiti
if [ "${1:-}" != build ]; then
  for psi in 0 15 30 36 45 60 75 90 105 120 135 150 165 180; do
    for way in plain free directional held-left held-right; do
      echo "$psi $way"
    done
  done | xargs -P "$(nproc)" -L1 sh -c "$jiti tools/rotation/aim-map.ts \$0 \$1 90"
fi
$jiti tools/rotation/aim-map.ts build
