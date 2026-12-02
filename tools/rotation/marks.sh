#!/usr/bin/env bash
# Every mark's search at once (the ones not done yet), a few rounds of refining until nothing improves, then the
# build: `pnpm marks`, or `pnpm marks build` to only rebuild.
set -euo pipefail
cd "$(dirname "$0")/../.."
jiti=node_modules/.bin/jiti
if [ "${1:-}" != build ]; then
  $jiti tools/rotation/marks.ts jobs | xargs -P "$(nproc)" -L1 sh -c "$jiti tools/rotation/marks.ts \$0 \$1 \$2"
  for _ in 1 2 3 4; do
    [ -n "$($jiti tools/rotation/refine-marks.ts | tee /dev/stderr)" ] || break
  done
fi
$jiti tools/rotation/marks.ts build
