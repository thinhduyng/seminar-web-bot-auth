#!/usr/bin/env bash
# Runs the whole pipeline in order. Usage: ./src/run-all.sh [--core-only] [--fresh] [--keep-calibration]
#   --core-only         skip EXT configs, ladder (CORE + M7 repro only)
#   --fresh             delete previous latency results first (otherwise finished runs are skipped)
#   --keep-calibration  with --fresh: keep results/calibration.* so the same load R is reused
set -euo pipefail
cd "$(dirname "$0")/.."

CORE_ONLY=0; FRESH=0; KEEP_CAL=0
for a in "$@"; do
  case "$a" in
    --core-only) CORE_ONLY=1 ;;
    --fresh) FRESH=1 ;;
    --keep-calibration) KEEP_CAL=1 ;;
  esac
done

step() { printf '\n=== %s ===\n' "$*"; }

step "dependencies"
[ -d node_modules ] || npm install
if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null; then uv venv -q .venv && uv pip install -q --python .venv/bin/python pandas matplotlib
  else python3 -m venv .venv && .venv/bin/pip install -q pandas matplotlib; fi
fi

step "keys"
node src/keys.mjs

REDIS_STARTED=0
if [ "$CORE_ONLY" = 0 ]; then
  step "redis (docker, 127.0.0.1 only)"
  if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
    if ! docker ps --format '{{.Names}}' | grep -qx wba-redis; then
      docker rm -f wba-redis >/dev/null 2>&1 || true
      docker run -d --name wba-redis -p 127.0.0.1:6379:6379 redis:7-alpine redis-server --save "" --appendonly no >/dev/null
      REDIS_STARTED=1
      sleep 1
    fi
    docker update --cpuset-cpus 10 wba-redis >/dev/null 2>&1 || true
    export WITH_REDIS=1
  else
    echo "docker not available -> Redis configs will be N/A"
  fi
fi
cleanup() { [ "$REDIS_STARTED" = 1 ] && docker rm -f wba-redis >/dev/null 2>&1 || true; }
trap cleanup EXIT

step "M1/M2 tests"
node --test --test-concurrency=1 test/m1.test.mjs test/m2.test.mjs

step "environment"
node src/env.mjs >/dev/null

step "Experiment A: security efficacy"
node src/correctness.mjs
node --test test/m3.test.mjs

step "micro-benchmark"
if command -v taskset >/dev/null; then taskset -c 0 node src/microbench.mjs; else node src/microbench.mjs; fi

if [ "$FRESH" = 1 ]; then
  rm -f results/latency_summary.csv; rm -rf results/latency_raw
  [ "$KEEP_CAL" = 1 ] || rm -f results/calibration.json results/calibration.csv
fi

step "Experiment B: latency"
[ -f results/calibration.json ] || node src/bench.mjs calibrate
node src/bench.mjs core
if [ "$CORE_ONLY" = 0 ]; then
  node src/bench.mjs ext
  node src/bench.mjs ladder
fi
node src/bench.mjs repro

step "analysis"
.venv/bin/python analysis/analyze.py
