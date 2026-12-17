# AI-LOG — Seminar E1: Web Bot Auth

## 2026-12-13 — experiment plan
Tool: Claude Code (Claude Opus 5.5).
Asked for: a step-by-step agent plan for measuring % spoofed requests rejected and p95 verification latency for UA allowlist, IP allowlist and Web Bot Auth.
Kept: the side-effect definition of "rejected", the S1–S9 attack scenarios, open-loop load with CORE/EXT milestones.
Changed: the plan said the key directories could run over plain HTTP on loopback. The M1 test failed because `web-bot-auth` 0.3.0 rejects a non-`https:` `Signature-Agent`; directories now run over HTTPS with a self-signed lab certificate.
Rejected: —
By hand: the question and metrics (from the brief and the lecturer), the scope decisions (CORE + EXT + demo, Redis in Docker bound to 127.0.0.1, local commits only).

## 2026-12-14 — lab implementation (M1–M3)
Tool: Claude Code.
Asked for: origin server, key directories, UA/IP/WBA auth modules, nonce store, security experiment A.
Kept: the Fastify origin, the auth modules, the nonce check placed after signature verification.
Changed: it called `jwkToKeyID(jwk)` with one argument — the exported function needs a hash and an encoding argument (runtime error); wrote `keyIdOf()`. Directory responses got `; charset=utf-8` appended by Fastify, failing the exact media-type check; JWKS now served as a Buffer.
Rejected: —
By hand: reviewed the 9 scenarios against the threat model and the per-scenario rejection reasons in `results/rejection_by_scenario.md`.

## 2026-12-14 — latency benchmark (M4–M7)
Tool: Claude Code.
Asked for: open-loop load generator, calibration, CORE/EXT/ladder matrix, reproducibility check.
Kept: pre-signed requests, server-side `hrtime` timing, median and min–max of runs.
Changed: the benchmark would have measured the wrong thing twice. (1) The plan's load, 50% of the no-auth saturation (14,000 req/s), was above Web Bot Auth's saturation (9,800 req/s), so it would have measured queueing; R set to 4,900 req/s. (2) The key-fetch client had 16 connections, capping the cold-cache config near 800 req/s; raised to 128. Also: it pinned the server to CPUs 0 and 1, which `lscpu` showed are SMT siblings of one core; pinning is now by physical core.
Rejected: `hdr-histogram-js` for percentiles — bucketed values; exact nearest-rank percentiles are computed from all samples instead.
By hand: the decision to report the M7 re-run as UNSTABLE rather than re-run until it passed.

## 2026-12-14 — analysis, figures, demo (M6, M8)
Tool: Claude Code.
Asked for: `analysis/analyze.py` with tables, checks and figures; three short demo scripts.
Kept: the 43 consistency checks; the five figures.
Changed: tables printed sub-microsecond latencies as `0.000`, making three mechanisms look identical; now 2 significant figures. Demo 1 sent the legitimate request twice to one server, so its side-effect count was off by one. `run-all.sh` ran two test files in parallel and failed with "port in use" on a clean re-run; tests now run sequentially.
Rejected: —
By hand: checked the demo table against Experiment A.

## 2026-12-17 — report, README, measure command
Tool: Claude Code.
Asked for: English report, a demo speaking script, a review of the `npm run measure` wrapper and README, submission prep.
Kept: the English translation (numbers checked against the Vietnamese version by script), the recommendation section.
Changed: the project said "Node ≥ 22", but undici 8.14.1 needs ≥ 22.19.0 — caught in the README review; fixed in `package.json`, lockfile and demo check. Analysis labels hard-coded "3 runs"; they now follow the actual run count. In the sources it gave the Web Bot Auth draft a title that does not exist; corrected after checking the IETF datatracker.
Rejected: a 5-minute live demo (the whole recorded talk is limited to 8 minutes); running the full 5-run measurement before the deadline (about 1.5 h plus redoing every table and slide); measuring reverse DNS / mTLS / API keys (not the baselines the lecturer named; discussed qualitatively only).
By hand: README and the `measure` wrapper (23127487), slides.

<!-- 23127122 and 23127487: add your own entries (threat model, slides, talk) in the same format. -->
