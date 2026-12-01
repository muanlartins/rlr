#!/usr/bin/env bash
# Every situation's searches at once (one per way), then the build: `pnpm flights`, or `pnpm flights build` to only rebuild.
set -euo pipefail
cd "$(dirname "$0")/../.."
jiti=node_modules/.bin/jiti
if [ "${1:-}" != build ]; then
  for situation in up up-right right down-right down; do
    for way in plain free directional; do
      $jiti tools/rotation/flights.ts search "$situation" "$way" &
    done
  done
  wait
fi
$jiti tools/rotation/flights.ts build
