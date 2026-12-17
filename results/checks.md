| Check | Result | Detail |
|---|---|---|
| No 403 with side effect (bug check) | PASS | 0 rows |
| HTTP status agrees with side-effect decision | PASS | 0 mismatches |
| correctness_summary.csv matches recomputation from correctness_raw.csv | PASS |  |
| wba nonce memory rejects 100% S7 (outside) | PASS |  |
| wba nonce off accepts S7 (outside) | PASS |  |
| wba rejects S8 (outside) | PASS |  |
| wba nonce memory rejects 100% S7 (shared-egress) | PASS |  |
| wba nonce off accepts S7 (shared-egress) | PASS |  |
| wba rejects S8 (shared-egress) | PASS |  |
| Legit (L1) acceptance 100% for every mechanism | PASS |  |
| B0: 3 repetitions | PASS | 3 reps |
| B0: errors < 1% | PASS | 0.000% |
| B1: 3 repetitions | PASS | 3 reps |
| B1: errors < 1% | PASS | 0.000% |
| B2: 3 repetitions | PASS | 3 reps |
| B2: errors < 1% | PASS | 0.000% |
| W1: 3 repetitions | PASS | 3 reps |
| W1: errors < 1% | PASS | 0.000% |
| W2: 3 repetitions | PASS | 3 reps |
| W2: errors < 1% | PASS | 0.000% |
| W3: 3 repetitions | PASS | 3 reps |
| W3: errors < 1% | PASS | 0.000% |
| W4-cold-0ms: 3 repetitions | PASS | 3 reps |
| W4-cold-0ms: errors < 1% | PASS | 0.000% |
| W4-cold-20ms: 3 repetitions | PASS | 3 reps |
| W4-cold-20ms: errors < 1% | PASS | 0.000% |
| W5: 3 repetitions | PASS | 3 reps |
| W5: errors < 1% | PASS | 0.000% |
| W6-S3: 3 repetitions | PASS | 3 reps |
| W6-S3: errors < 1% | PASS | 0.000% |
| W6-S4: 3 repetitions | PASS | 3 reps |
| W6-S4: errors < 1% | PASS | 0.000% |
| W6-S6: 3 repetitions | PASS | 3 reps |
| W6-S6: errors < 1% | PASS | 0.000% |
| B2x-10: 3 repetitions | PASS | 3 reps |
| B2x-10: errors < 1% | PASS | 0.000% |
| B2x-1000: 3 repetitions | PASS | 3 reps |
| B2x-1000: errors < 1% | PASS | 0.000% |
| B2x-10000: 3 repetitions | PASS | 3 reps |
| B2x-10000: errors < 1% | PASS | 0.000% |
| p95 of B0 is the smallest of the CORE configs | PASS | B0=0.0001, B1=0.0057, B2=0.0009, W1=0.4942 |
| p95 of W1 > p95 of B1 | PASS |  |
| Main table numbers match correctness_raw.csv and latency_summary.csv | PASS |  |

Reproducibility (M7): one extra run of B1 and W1 vs the median of the 3 main runs.

| config | main_runs | p95_median_main_ms | p95_rerun_ms | deviation_pct | status |
|---|---|---|---|---|---|
| B1 | 3 | 0.0057 | 0.0038 | -34.1 | UNSTABLE |
| W1 | 3 | 0.4942 | 0.4127 | -16.5 | UNSTABLE |
