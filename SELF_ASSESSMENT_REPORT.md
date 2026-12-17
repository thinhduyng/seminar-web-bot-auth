# Self-assessment

Team: 23127122 Lê Anh Duy · 23127357 Nguyễn Duy Thịnh · 23127487 Thôi Đặng Trường Thọ
Topic: E1 — Web Bot Auth: verifying signed bot requests at your own server
Repository: https://github.com/thinhduyng/seminar-web-bot-auth

| # | Criterion | Max | Claimed | Evidence |
|---|---|---|---|---|
| 1 | The question and the baseline | 15 | 13 | `REPORT.md` §1 (one question; metrics with units: % spoofed requests rejected, p95 verification latency in ms); §2 (what was held fixed: same machine, CPU pinning, load R = 4,900 req/s, pre-signed requests, same origin code; only the auth mechanism changes; `none` baseline for overhead). |
| 2 | The measurement re-runs | 30 | 21 | `README.md` §1–4 (fresh clone → `npm ci` → `npm run measure`); `results/latency_summary.csv` and `results/latency_raw/` (raw per-request samples of every reported core run), `results/correctness_raw.csv` (every security attempt); `results/checks.md` (43/43 checks, main table re-derived from raw data). **3 runs per configuration, not 5** (reason in `REPORT.md` §2); median and min–max reported everywhere; reproducibility re-run flagged UNSTABLE in `results/repro_check.csv`. |
| 3 | Findings and recommendation | 20 | 17 | `REPORT.md` §3 (headline numbers with spread), §4 (where the cost comes from: crypto, event-loop tail, key cache, nonce store, throughput −2.9×), §5 (recommendation and when not to use it), §6 (limitations: one machine, loopback, governor, one library, finite scenarios). |
| 4 | The talk | 15 | _TBD_ | `TALK.md` (link). _Score from the recording: opens with the question, shows the demo/log, headline number with spread, ends with the recommendation, ≤ 8 min, every member presents._ |
| 5 | Sources and facts | 10 | 8 | `REPORT.md` §8 (RFC 9421, the Web Bot Auth draft, npm pages, accessed 2026-12-17); exact versions in `results/env.json` and `package-lock.json`. Few sources overall. |
| 6 | AI-LOG.md | 10 | 9 | `AI-LOG.md`: tools per member, 12 Changed entries (including two benchmarks that measured the wrong thing, #2 and #3, and wrong API/version facts, #5, #8, #10), Rejected entries. |
| | **Total** | **100** | **_68 + talk_** | |

## What we did not manage

- 3 runs per configuration instead of the 5 the brief asks for; a full 5-run re-measurement (`npm run measure`, about 1.5 h) and re-deriving the report and slides did not fit before the deadline.
- `REPORT.md` is longer than three pages; the detailed analysis was not moved to an appendix.
- The reproducibility re-run deviated more than ±15% from the 3-run median for B1 and W1 (reported as UNSTABLE).
- No Internet-scale or multi-machine measurement; one implementation (`web-bot-auth` 0.3.0) only.
