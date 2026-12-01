#!/usr/bin/env bash
# Every destination's searches in parallel, then the recipes file. A few minutes.
# `run.sh build` only rebuilds the recipes file from the searches already in out/.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "${1:-}" != build ]; then
  rm -rf tools/rotation/out
  for id in up aim-right aim-high-right turn-right back wall; do
    for way in plain roll; do node_modules/.bin/jiti tools/rotation/recipes.ts search "$id" "$way" & done
  done
  wait
fi
node_modules/.bin/jiti tools/rotation/recipes.ts build
