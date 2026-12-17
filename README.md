# Web Bot Authentication — Topic E1

**CSC13114 · 23KTPM1 · AWAD Seminar**

This repository investigates the security benefits and verification cost of Web Bot Auth, built on HTTP Message Signatures (RFC 9421), at an origin server. The lab is implemented in Node.js with Fastify and compares cryptographic bot authentication against traditional User-Agent and IP allowlists.

## Research question

How does Web Bot Auth (RFC 9421-based) compare with User-Agent and IP allowlists in spoofed-request rejection (%) and p95 verification latency (ms) at an origin server?

- **Security metric:** percentage of spoofed requests rejected, measured by whether the protected side effect occurs.
- **Performance metric:** server-side p95 verification latency (ms), measured from the beginning of the authentication hook to the accept/reject decision; this excludes client-side signing and response serialization.
- **Baselines:** User-Agent allowlist, IP allowlist, and no authentication for the latency reference.

## Team members

| Student ID | Full name | Responsibility |
|---|---|---|
| 23127122 | Lê Anh Duy | Member 2 — Security evaluation: threat model, attack scenarios, result interpretation and security findings. |
| 23127357 | Nguyễn Duy Thịnh | Member 3 — Implementation, benchmark and code demo: lab infrastructure, performance measurements, result analysis and reproducibility. |
| 23127487 | Thôi Đặng Trường Thọ | Member 1 — Protocol and implementation explanation: RFC 9421, trusted key discovery, origin verification, integrated slides and presentation preparation. |

## 1. Prerequisites

For the **full measurement**, use a Linux machine (preferably Debian/Ubuntu on bare metal). The benchmark uses Bash, local loopback addresses and Linux CPU affinity where available.

| Requirement | Details |
|---|---|
| Git | To clone the repository. |
| Node.js and npm | Node.js **22.19.0 or newer**; the original experiment recorded Node.js v26.15.0. The lockfile's undici dependency requires at least 22.19.0. |
| Python 3 and venv | For the analysis pipeline; pandas and matplotlib are installed into a local virtual environment by the runner. |
| Bash and taskset | Linux shell and CPU affinity tools (taskset is normally supplied by util-linux). |
| Docker Engine | Required for the full Redis configurations; without a working Docker daemon, those configurations are skipped. |
| Internet connection | Needed for installing dependencies and pulling the Redis image if it is not cached. |

On Debian/Ubuntu, install the standard system tools if missing:

```bash
sudo apt update
sudo apt install -y git python3 python3-venv util-linux
```

Install Node.js and Docker using the platform's normal installation method if they are not already available. Make sure your normal user can access Docker. Check the environment:

```bash
git --version
node --version
npm --version
python3 --version
taskset -V
docker info
```

Before measuring, ensure ports **8080, 8081, 8082, 9090 and 6379** are available (6379 is used for Redis), and that the Linux host supports binding to both 127.0.0.1 and 127.0.0.2. Avoid running other CPU-intensive workloads. A restricted VM/container may have incompatible CPU affinity; use a compatible Linux host for the complete benchmark.

## 2. Clone the repository

```bash
git clone https://github.com/thinhduyng/seminar-web-bot-auth.git
cd seminar-web-bot-auth
```

Run all commands below from this repository root.

## 3. Install dependencies

```bash
npm ci
```

The locked JavaScript dependencies include Fastify 5.12.9, web-bot-auth 0.3.0, undici 8.14.1 and redis 6.4.0. The measurement runner creates its own Python virtual environment, generates local test keys and starts/stops the lab services.

To check that the basic implementation works before the benchmark:

```bash
npm run demo:setup
npm test
```

## 4. Run the measurement

```bash
npm run measure                  # asks for confirmation first
npm run measure -- --keep-R      # reuse the archived calibration, so the load R stays the same
npm run measure -- --yes         # no confirmation prompt (also skipped when not run from a terminal)
```

This invokes the existing full measurement pipeline in `src/run-all.sh`, with five latency repetitions per main/extended/ladder configuration, 10 seconds of warm-up and 30 seconds of measurement for each benchmark run. It:

1. Saves the previous results so a new measurement does not destroy the archived evidence.
2. Prepares dependencies, test keys and Redis (Docker).
3. Runs protocol and nonce-store tests and records the environment.
4. Executes Experiment A (security efficacy), checking nine spoofing scenarios across two attacker positions and legitimate control requests.
5. Runs the microbenchmark and calibrates a common offered load, using half the lower estimated saturation rate of B0 and W1.
6. Executes Experiment B (latency) across baseline and WBA configurations, including key caching and replay-protection variants, the load ladder and a separate reproducibility check.
7. Generates result tables, checks and figures.
8. Prints progress to the terminal and saves a full run log under `results/runs/<run-id>/measure.log`.
9. Prints the old and new p95 of every latency configuration side by side.

Allow about 1.5 hours of uninterrupted time on the reference machine; duration varies with the machine and number of configurations. Do not confuse the short demo commands or the separate single reproducibility check with the five main repetitions.

The run removes previous latency summaries and per-request latency outputs, and also the calibration unless `--keep-R` is given, so the load R may change. Security files are also regenerated. The previous results stay in `results/runs/<run-id>/before/`, which is not tracked by git. After a run, REPORT.md, REPORT_en.md, ANSWERS.md and slides.pdf still quote the previous numbers and must be updated.

## 5. Read and verify the results

The newest outputs are written to `results/`.

| File | Contents |
|---|---|
| `env.json` | Hardware, OS, software and runtime configuration. |
| `correctness_raw.csv` | Individual security attempts, HTTP status, reason and protected side effect. |
| `correctness_summary.csv` | Aggregated security outcomes. |
| `rejection_by_scenario.md` | Rejection rates by scenario and attacker position. |
| `calibration.csv`, `calibration.json` | Calibration samples and selected workload. |
| `latency_summary.csv` | Per-run latency percentiles, throughput, errors and timestamps. |
| `latency_raw/` | Compressed per-request server/client latency files for configurations where raw sampling is enabled. |
| `latency_table.csv`, `latency_table.md` | Per-configuration latency median and min–max spread. |
| `main_table.md` | Combined security and performance comparison. |
| `microbench.csv`, `microbench.md` | In-process verification measurements. |
| `ladder_table.csv` | Latency across different load levels. |
| `repro_check.csv` | Separate reproducibility checks against the benchmark median. |
| `checks.md` | Sanity and consistency checks. |
| `runs/<run-id>/measure.log` | Terminal output from the added measure wrapper. |
| `runs/<run-id>/before/` | Snapshot of the preceding results, before the new run. |

To read the main outputs:

```bash
cat results/main_table.md
cat results/latency_table.md
cat results/checks.md
cat results/repro_check.csv
```

To independently calculate the number of repetitions, median p95 and min–max from the latest per-run CSV (excluding the separate repro phase):

```bash
python3 - <<'PY'
import csv
from collections import defaultdict
from statistics import median

groups = defaultdict(list)
with open("results/latency_summary.csv", newline="") as f:
    for row in csv.DictReader(f):
        if row["phase"] == "repro":
            continue
        key = (row["phase"], row["config"], row["rate"])
        groups[key].append((row["rep"], float(row["p95_ms"])))

if not groups:
    raise SystemExit("No benchmark results found")

for (phase, config, rate), runs in sorted(groups.items()):
    values = [v for _, v in runs]
    n = len({rep for rep, _ in runs})
    state = "OK" if n >= 5 and n == len(runs) else "CHECK"
    print(f"{phase:12} {config:18} {rate:>6} req/s | "
          f"n={n} | median={median(values):.6f} ms | "
          f"min-max={min(values):.6f}-{max(values):.6f} ms | {state}")
PY
```

Check every configuration, ensure none intended for the report is missing (including Redis), and investigate any failed checks, errors or unstable re-runs. A different CPU, runtime, load or network topology can change the numbers; report the actual new results and their spread rather than expecting identical values.

### Original reference measurement

The archived experiment recorded 4,900 requests/s, 100 attempts per spoofing scenario and attacker position, and 3 latency repetitions per configuration. In that experiment, WBA with memory nonce tracking rejected 900/900 spoofed requests in each attacker position and accepted 100/100 legitimate requests. Its server-side p95 median was 0.494 ms (min–max: 0.322–0.550 ms).

These are the original reference results, not the results of a newly run five-repetition experiment. Update this section, REPORT.md and slides.pdf together after the final benchmark is verified.

## 6. Run the short demonstration (optional)

These commands demonstrate the implementation without running the full benchmark:

```bash
npm run demo:setup
npm run demo:headers
npm run demo:security
npm run demo:latency
```

- `demo:headers`: displays signed HTTP request headers and the public-key directory.
- `demo:security`: compares the acceptance and rejection behavior of the authentication mechanisms.
- `demo:latency`: runs a short illustrative latency experiment.

See [demo/DEMO.md](demo/DEMO.md). Demo measurements must not replace results from the complete benchmark.

## 7. Repository structure

```text
seminar-web-bot-auth/
├── src/                 # Origin, signing, authentication, benchmark, nonce store
├── test/                # Protocol and security correctness tests
├── demo/                # Short seminar demonstrations
├── analysis/            # Result aggregation and figure generation
├── results/             # Measurement outputs and logs
├── package.json         # Project dependencies and commands
├── package-lock.json    # Locked JavaScript dependencies
├── REPORT.md            # Research report (Vietnamese)
├── REPORT_en.md         # Research report (English translation)
├── ANSWERS.md           # Short answers to the research question, for Q&A
├── slides.pdf           # Seminar slides
└── README.md            # Setup and reproduction instructions
```

Final submission materials also include slides.pdf, TALK.md, AI-LOG.md and SELF_ASSESSMENT_REPORT.md.

## 8. Limitations and references

Results come from a local loopback lab, not an Internet-scale deployment. WBA relies on trusted keys and only protects signed HTTP components; it requires additional replay protection and separate authorization decisions. The security conclusions apply to the tested scenarios, not every potential attack.

- [RFC 9421 — HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421.html)
- [IETF — Web Bot Auth HTTP Message Signatures protocol draft](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/)
- [REPORT.md](REPORT.md) — experiment design, results and limitations.
- [results/DECISIONS.md](results/DECISIONS.md) — measurement decisions and deviations from the original plan.

The tested lab uses web-bot-auth 0.3.0; RFC 9421 defines HTTP Message Signatures, not a completed Web Bot Auth RFC.

## 9. Maintainer checklist before submission

This section is for the repository maintainers, not graders.

Done:
- `src/measure.sh` and `npm run measure` (with `--keep-R` and `--yes`, an archive of previous results and an old/new comparison).
- `analysis/analyze.py` labels, checks and `repro_check.csv` follow the actual number of runs, and `test/m4m5.test.mjs` accepts any equal number of runs (at least 3).
- `results/runs/` is excluded from git.

Still open:
1. Run `npm run measure` from a fresh clone or test copy and verify the logs and `results/checks.md`. A complete fresh-clone five-run benchmark has not yet been run.
2. If the ladder per-request samples are reported as raw evidence, remove the `noRaw: true` option for ladder runs in `src/bench.mjs` and rerun them. The current ladder records per-run summaries but skips per-request files.
3. `.gitignore` excludes `results/latency_raw/` (about 18 MB). If the raw evidence must be submitted, include it in the submission archive or track it explicitly after checking its size. Never include generated private keys, virtual environments or node_modules.
4. After a new run, update REPORT.md, REPORT_en.md, ANSWERS.md, slides.pdf and the self-assessment from the verified results and actual spread. Do not merge the preliminary three-run outputs with new-machine results as though they were one consistent benchmark.
