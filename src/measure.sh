#!/usr/bin/env bash
# Full re-measurement: archives the current results/, re-runs the whole pipeline
# (src/run-all.sh --fresh) with 5 latency runs per config, then prints old vs new p95.
#
# Usage: npm run measure [-- --keep-R] [-- --yes]
#   --keep-R  reuse results/calibration.json, so the load R stays the same as the
#            archived run and the new numbers are directly comparable
#   --yes     skip the confirmation prompt
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

KEEP_R=0; YES=0
for a in "$@"; do
  case "$a" in
    --keep-R) KEEP_R=1 ;;
    --yes|-y) YES=1 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done
if [ "$KEEP_R" = 1 ] && [ ! -f results/calibration.json ]; then
  echo "--keep-R needs results/calibration.json, which does not exist" >&2; exit 2
fi

cat <<'EOF'
WARNING: this re-measures everything and takes roughly 1.5 hours on the reference
machine (5 runs x 40 s per config, plus calibration, ladder and analysis).
It overwrites results/: REPORT.md, REPORT_en.md, ANSWERS.md and the slides quote the
current numbers and must be updated afterwards. The current results are archived first.
Keep the machine otherwise idle while it runs.
EOF
if [ "$YES" = 0 ] && [ -t 0 ]; then
  read -r -p "Continue? [y/N] " ans
  case "$ans" in y|Y|yes) ;; *) echo "Aborted."; exit 1 ;; esac
fi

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

flags=(--fresh)
[ "$KEEP_R" = 1 ] && flags+=(--keep-calibration)

# At least five repetitions of each latency configuration, at the original
# 30-second measurement / 10-second warm-up. The pipeline also re-runs the
# security experiment and the analysis.
BENCH_REPS=5 BENCH_DURATION=30 BENCH_WARMUP=10 \
  bash src/run-all.sh "${flags[@]}" 2>&1 | tee "$archive/measure.log"

# Old vs new p95 (median across runs) for every latency config.
python3 - "$archive/before/latency_table.csv" results/latency_table.csv <<'PY' | tee -a "$archive/measure.log"
import csv, sys
def load(p):
    try:
        with open(p, newline="") as f:
            return {r["config"]: r for r in csv.DictReader(f)}
    except FileNotFoundError:
        return {}
old, new = load(sys.argv[1]), load(sys.argv[2])
if not old or not new:
    print("\n(no old/new latency_table.csv to compare)")
    sys.exit(0)
print("\nOld vs new p95 (ms, median across runs)")
print(f"{'config':16}{'old R':>7}{'old runs':>9}{'old p95':>11}{'new R':>7}{'new runs':>9}{'new p95':>11}{'change':>9}")
for c in [*old, *(c for c in new if c not in old)]:
    o, n = old.get(c), new.get(c)
    f = lambda r, k: r[k] if r else "-"
    fmt = lambda r: f"{float(r['p95']):.4g}" if r else "-"
    ch = f"{100 * (float(n['p95']) - float(o['p95'])) / float(o['p95']):+.1f}%" if o and n else "-"
    print(f"{c:16}{f(o, 'rate'):>7}{f(o, 'reps'):>9}{fmt(o):>11}{f(n, 'rate'):>7}{f(n, 'reps'):>9}{fmt(n):>11}{ch:>9}")
PY

printf 'Measurement completed. Latest outputs: results/\n'
printf 'Run log and pre-run archive: %s\n' "$archive"
