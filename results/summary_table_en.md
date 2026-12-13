# Web Bot Auth at the origin: security efficacy vs latency overhead

| Mechanism | % spoofed rejected (attacker outside egress) | % spoofed rejected (attacker on shared egress) | Legit accepted % | p50 (ms) | **p95 verification latency (ms)** | p99 (ms) | p95 overhead vs none (ms) |
|---|---|---|---|---|---|---|---|
| User-Agent allowlist | 0.0% (0/900) | 0.0% (0/900) | 100% (100/100) | 0.0024 | **0.0057** | 0.014 | +0.0056 |
| IP allowlist | 100.0% (900/900) | 0.0% (0/900) | 100% (100/100) | 0.0004 | **0.00088** | 0.0023 | +0.00073 |
| Web Bot Auth (nonce off) | 88.9% (800/900) | 88.9% (800/900) | 100% (100/100) | 0.153 | **0.401** | 1.721 | +0.401 |
| Web Bot Auth (nonce memory) | 100.0% (900/900) | 100.0% (900/900) | 100% (100/100) | 0.162 | **0.494** | 1.694 | +0.494 |

Baseline `none` (B0): p50 6.1e-05 ms, p95 0.00015 ms, p99 0.00028 ms. Load: open-loop 4900 req/s, 30 s × 3 runs per config, server-side timing; latency = median of 3 runs. Rejection: 9 spoof scenarios × 100 attempts per cell; 'rejected' = protected side effect did not run.

**Answer.** Against nine spoofing scenarios (900 attempts per attacker position), the User-Agent allowlist rejected 0% of spoofed requests and the IP allowlist rejected 100% from an outside address but 0% from a shared egress IP. Web Bot Auth with a nonce replay cache rejected 100% / 100% regardless of attacker position (88.9% without the nonce cache, because replays passed), with 100% of legitimate signed requests accepted. The cost is a p95 server-side verification latency of 0.494 ms (+0.494 ms over no check), versus 0.0057 ms for the UA allowlist and 0.00088 ms for the IP allowlist. Run-to-run, the Web Bot Auth p95 ranged 0.32–0.55 ms (median p50 0.162 ms was stable); the conclusion — about two orders of magnitude slower than UA/IP checks, yet under 1 ms — holds across all runs.
