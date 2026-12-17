# Self-assessment — Seminar E1: Web Bot Auth

Submitted by:

- 23127122 — Nguyen Duy Thinh
- 23127357 — Le Anh Duy
- 23127487 — Thoi Dang Truong Tho

**Total we claim: 80 / 100**

| Criterion | Max | We claim | Evidence |
|---|---:|---:|---|
| The question and the baseline | 15 | 13 | [REPORT §1](REPORT.md#1-question-metrics-and-definitions): one question naming the change (Web Bot Auth at the origin) and two metrics with units (% spoofed requests rejected; p95 verification latency in ms). [REPORT §2](REPORT.md#2-environment-and-method): what was held fixed — same machine and CPU pinning, same origin code, same pre-signed load at 4,900 req/s, same 9 scenarios × 100 attempts × 2 attacker positions; only the auth mechanism changes, with a `none` baseline for overhead. |
| The measurement re-runs | 30 | 21 | [README §1–4](README.md): fresh clone → `npm ci` → `npm run measure`. Raw output: `results/correctness_raw.csv` (every security attempt), `results/latency_summary.csv` (every run), `results/latency_raw/` (per-request samples of the core runs). `results/checks.md`: 43/43 checks, main table re-derived from raw data. Median and min–max reported for every configuration. **3 runs, not 5** ([REPORT §2](REPORT.md#2-environment-and-method) says why); the M7 re-run deviates more than ±15% (`results/repro_check.csv`, reported as UNSTABLE). |
| Findings and recommendation | 20 | 17 | [REPORT §3](REPORT.md#3-main-results): UA 0%, IP 100% outside / 0% shared egress, WBA + nonce 100% both; p95 0.494 ms [0.322–0.550] vs 0.0057 / 0.00088 ms. [§4](REPORT.md#4-analysis): costs — crypto at the median, event-loop tail, key cache (1.9 ms without), Redis +0.11 ms, throughput −2.9×, replay without nonce. [§5](REPORT.md#5-recommendation): when to use and when not to. [§6](REPORT.md#6-limitations): limits of the measurement. |
| The talk | 15 | 12 | [TALK.md](TALK.md): recording. Opens with the question, shows the security demo and the latency run, headline number with spread, ends with the recommendation; every member presents. |
| Sources and facts | 10 | 8 | [REPORT §8](REPORT.md#8-sources): RFC 9421, the Web Bot Auth draft (draft-01), npm pages for `web-bot-auth` 0.3.0 and `http-message-sig` 0.4.0, all accessed 2026-12-17; exact versions in `results/env.json` and `package-lock.json`. Few sources overall. |
| AI-LOG.md | 10 | 9 | [AI-LOG.md](AI-LOG.md): dated entries with Kept / Changed / Rejected / By hand; two benchmarks that measured the wrong thing (load above WBA saturation; 16-connection key-fetch cap) and three wrong facts (an API signature, the Node version, a draft title), each with how it was caught. |
| **Total** | **100** | **80** | **13 + 21 + 17 + 12 + 8 + 9 = 80.** |

## What we did not manage

We ran 3 repetitions per configuration, not the 5 the brief asks for. The matrix was designed for 3 runs, and a full 5-run re-measurement (`npm run measure`, about 1.5 hours) plus re-deriving every table, figure and slide did not fit before the deadline. The reproducibility re-run moved p95 by −34% (B1, about 2 µs absolute) and −16.5% (W1), outside our ±15% threshold, so the p95 is best read as a range (0.3–0.55 ms) rather than a constant. REPORT.md is longer than three pages. Everything ran on one laptop over loopback with one library implementation.

## What we would do differently

Read the brief's run-count and page limits before fixing the experiment plan. Five runs per configuration from the start would have cost about 30 more minutes of machine time, much less than retrofitting it at the end.
