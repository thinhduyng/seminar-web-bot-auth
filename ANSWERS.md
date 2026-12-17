# What the lab can answer

Summary of how the lab results answer the assignment question and the lecturer's metrics. All numbers come from `results/` (see `REPORT.md` (Vietnamese: `REPORT_vi.md`) for full detail).

## The question

> *What is the security efficacy and latency overhead of implementing Web Bot Auth (RFC 9421) at an origin server?*
>
> Lecturer: *Name the metrics: % of spoofed requests rejected, p95 verification latency in ms, against a User-Agent or IP allowlist baseline.*

**Short answer:** Web Bot Auth with a nonce store rejected 100% of spoofed requests, wherever the attacker sat on the network. It costs about 0.5 ms at p95 per request on this machine. That is roughly 100× slower than the allowlists, but still under a millisecond.

Terminology: Web Bot Auth = RFC 9421 HTTP Message Signatures (the base mechanism), profiled by `draft-ietf-webbotauth-httpsig-protocol-01` (`Signature-Agent`, HTTPS key directory, required components, expiry, nonce). The lab uses `web-bot-auth` 0.3.0, which implements that draft.

## The lecturer's metrics, against the baselines

| | UA allowlist | IP allowlist | Web Bot Auth (nonce on) |
|---|---|---|---|
| **% spoofed rejected**, attacker outside | 0% | 100% | **100%** |
| **% spoofed rejected**, attacker on shared IP | 0% | 0% | **100%** |
| **p95 verification latency** | 0.0057 ms | 0.00088 ms | **0.494 ms** (range 0.32–0.55 across 3 runs) |
| Legitimate requests accepted | 100% | 100% | 100% |

Each rejection figure covers 900 attempts (9 scenarios × 100). Each latency figure is the median of 3 runs of 30 s at 4,900 req/s, measured on the server. Source: `results/main_table.md`.

## Points backed by data (useful for Q&A)

- **Why UA fails:** the User-Agent is just a value the client writes about itself, so copying the string is enough.
- **Why IP is conditional:** it checks the network, not the bot. Anyone behind the same NAT, cloud provider or proxy passes. A misconfigured `X-Forwarded-For` also lets attackers through from outside (100% → 88.9% rejected).
- **Why Web Bot Auth holds:** without the private key, every forgery fails at some step: missing signature, tampered signature, wrong key, untrusted directory, expired, replayed, signed for another host, or swapped directory (`results/rejection_by_scenario.md`).
- **Replay is the weak spot:** without a nonce store, replays pass (88.9% rejected instead of 100%). By default the signature covers only the host (`@authority`) and the `signature-agent` header, so the server must keep state (a shared store such as Redis when running multiple instances).
- **Where the time goes:** at the median, almost all the cost is the signature verification itself (about 0.16 ms; micro-benchmark p50 0.159 ms). The p95 tail comes from requests queuing on Node's single event loop.
- **The key cache decides everything:** without caching the bot's public key, p95 rises to about 1.9 ms. With 20 ms of simulated network delay it rises to about 24 ms and the server can't keep up with the load (about 2,895 of 4,900 req/s).
- **Throughput:** maximum load on one Node process drops from 28,000 to 9,800 req/s, about 2.9× lower.
- **DoS angle:** a forged signature that names a valid key costs a full verification (p95 0.517 ms), while unknown-key or expired requests are about 7× cheaper. Rate limiting in front of the server is still needed.

## What we can't claim

- **Exact numbers in general.** Everything ran on one laptop over loopback, with the CPU's power-saving governor on and one library (`web-bot-auth` 0.3.0). The p95 is a range (0.3–0.55 ms), not a constant, and the reproducibility re-run (M7) was flagged UNSTABLE.
- **Internet-scale security.** We tested 9 attack scenarios, not every possible attacker. A stolen private key is out of scope.
- **Behaviour at the 14,000 req/s load the plan named.** We measured at 4,900 req/s instead, because Web Bot Auth saturates at 9,800 req/s on this machine (`results/DECISIONS.md`).
- **Whether the bot is well-behaved.** Web Bot Auth tells you who the operator is, not whether the bot behaves well. It also does nothing about bots that don't sign at all; those still need bot detection.
- **Comparisons beyond UA and IP.** Reverse DNS, mTLS and API keys weren't measured, only discussed.

## Note on the plan

The plan assumed the key directories would run over plain HTTP. They actually run over HTTPS (lab self-signed certificate), because the library requires an `https:` `Signature-Agent`. The lab is therefore closer to the draft than planned.
