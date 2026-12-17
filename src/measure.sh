#!/usr/bin/env bash
# Place in src/measure.sh. Run from the repository with npm run measure.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

run_id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
archive="results/runs/${run_id}"
mkdir -p "$archive/before"

# Preserve existing results before run-all.sh --fresh deletes or overwrites files.
shopt -s dotglob nullglob
for item in results/*; do
  [[ "$item" == "results/runs" ]] && continue
  cp -a -- "$item" "$archive/before/"
done
shopt -u dotglob nullglob

printf 'Previous results archived in %s\n' "$archive/before"
printf 'Full measurement log: %s/measure.log\n' "$archive"

# Force at least five repetitions of each latency configuration in the existing
# benchmark runner, at the original 30-second measurement / 10-second warm-up.
# The complete pipeline also performs the security experiment and analysis.
BENCH_REPS=5 BENCH_DURATION=30 BENCH_WARMUP=10 \
  bash src/run-all.sh --fresh 2>&1 | tee "$archive/measure.log"

printf 'Measurement completed. Latest outputs: results/\n'
printf 'Run log and pre-run archive: %s\n' "$archive"
