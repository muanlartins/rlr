#!/usr/bin/env bash
# Every technique's searches in parallel, then the recipes file. Several minutes.
# `run.sh build` only rebuilds the recipes file from the searches already in out/.
set -euo pipefail
cd "$(dirname "$0")/../.."
run() { node_modules/.bin/jiti tools/techniques/recipes.ts search "$@"; }
if [ "${1:-}" != build ]; then
  rm -rf tools/techniques/out
  run boost centre 1 &
  run front-flip centre 1 & run front-flip centre 2 &
  run front-cancel centre 1 & run front-cancel centre 2 &
  for seed in 1 2 3 4 5 6 7 8; do run speedflip centre "$seed" & done
  wait
  run boost diagonal 1 &
  for seed in 1 2 3 4 5 6; do run speedflip diagonal "$seed" & run speedflip-right diagonal "$seed" & done
  wait
fi
node_modules/.bin/jiti tools/techniques/recipes.ts build
