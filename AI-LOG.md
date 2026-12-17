# AI-LOG

## Tools

| Tool | Used by | For which part |
|---|---|---|
| Claude Code (Claude Opus 5.5) | 23127357 Nguyễn Duy Thịnh | Experiment plan review, lab implementation (origin, key directories, auth modules, nonce store), load generator and benchmark runner, analysis script and figures, REPORT drafts and translation, demo scripts, README fixes |
| _to fill in_ | 23127122 Lê Anh Duy | _threat model / attack scenarios / security findings_ |
| _to fill in_ | 23127487 Thôi Đặng Trường Thọ | _protocol explanation / slides / README / `measure` wrapper_ |

How we checked the assistant's output: every milestone had a test that had to pass before moving on (`test/m1`–`m5`), `analysis/analyze.py` re-derives every reported number from the raw CSVs and runs 43 consistency checks, the whole pipeline was re-run from a clean copy, and teammates reviewed the README and commands.

## Changed (the assistant was wrong, or measured the wrong thing)

| # | What the assistant produced | How we caught it | What we changed |
|---|---|---|---|
| 1 | The plan said the key directories could be served over plain HTTP on loopback. | M1 test failed: `web-bot-auth` 0.3.0 rejects any `Signature-Agent` that is not `https:`. | Directories run over HTTPS with a lab-generated self-signed certificate (`src/directory.mjs`, `results/DECISIONS.md`). |
| 2 | **Benchmark measured the wrong thing:** the plan set the load at 50% of the no-auth saturation rate, 14,000 req/s. | Calibration showed Web Bot Auth saturates at 9,800 req/s, so at 14,000 req/s the WBA numbers would be queueing time, not verification time. | Load set to 4,900 req/s (50% of the lower saturation point) for every config; logged in `DECISIONS.md`. |
| 3 | **Benchmark measured the wrong thing:** the key-fetch HTTP client allowed only 16 connections. | The cold-cache config (fetch keys on every request, +20 ms delay) would have been capped near 800 req/s by the pool, not by fetch cost. | Pool raised to 128 connections (`src/auth/wba.mjs`). |
| 4 | Pinned the server to CPUs 0 and 1. | `lscpu` showed 0 and 1 are SMT siblings of one physical core, so server threads competed with each other. | Topology-aware pinning by physical core (`cpuPlan()` in `src/lab.mjs`). |
| 5 | Wrong API fact: called `jwkToKeyID(jwk)` with one argument. | Runtime error; the exported function needs a hash and an encoding argument. | Wrote `keyIdOf()` with the right arguments. |
| 6 | Directory responses had the content type `application/http-message-signatures-directory+json; charset=utf-8`. | M1 test compares the exact media type. | Served the JWKS as a Buffer so the header is exact. |
| 7 | `run-all.sh` ran the M1 and M2 tests in parallel. | Re-running the pipeline from a clean copy failed with "port in use". | `--test-concurrency=1`. |
| 8 | Wrong version fact: the project and demo required "Node ≥ 22". | Teammate's README review: undici 8.14.1 declares `node >= 22.19.0`. | Raised to 22.19.0 in `package.json`, lockfile, demo preflight and docs. |
| 9 | Analysis labels and checks hard-coded "3 runs". | Teammate added `npm run measure` with 5 runs; labels would have been wrong. | Labels and checks follow the actual run count. |
| 10 | Wrong fact in a citation: gave the Web Bot Auth draft a title that does not exist. | Checked the title on the IETF datatracker. | Corrected to *HTTP Message Signatures for automated traffic*. |
| 11 | Tables printed sub-microsecond latencies as `0.000`. | Reading `latency_table.md`: three mechanisms looked identical. | Two significant figures below 0.01 ms. |
| 12 | Demo 1 sent the legitimate request twice to the shared-IP server, so its side-effect count was off by one. | Comparing the demo's counts with Experiment A. | The legit row reuses one result. |

## Rejected

| What the assistant suggested | Why we rejected it |
|---|---|
| `hdr-histogram-js` for latency percentiles | Bucketed values; we wanted exact nearest-rank percentiles from all samples, so the analysis computes them from raw data. |
| Running the full 5-run measurement right before the deadline | About 1.5 hours, and every table, figure and slide would have to be redone; we report 3 runs with their spread and keep `npm run measure` for 5. |
| A 5-minute live demo | The recorded talk is limited to 8 minutes for the whole team; the demo was cut to the security table and a short latency run. |
| Comparing against reverse DNS, mTLS and API keys by measurement | Out of scope for the question (UA and IP allowlists are the baselines the lecturer named); discussed qualitatively only. |
