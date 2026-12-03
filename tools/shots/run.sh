#!/usr/bin/env bash
# All the searches, in parallel, plain and with the flip's ±2 ticks (ROBUST=1); logs in tools/shots/out/.
cd "$(dirname "$0")/../.."
mkdir -p tools/shots/out
J=node_modules/.bin/jiti
for robust in 0 1; do
  for g in chao-reto chao-pulo-1400 chao-pulo-2300 chao-flip-1400 chao-flip-2300 ar-reto ar-gira ar-flip-1400 ar-flip-2300; do
    case "$g" in *flip*) ;; *) [ "$robust" = 1 ] && continue ;; esac
    ROBUST=$robust $J tools/shots/search.ts "$g" > "tools/shots/out/$g-$robust.log" 2>&1 &
  done
done
wait
