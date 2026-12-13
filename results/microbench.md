In-process `verify()` (no HTTP), 5,000 warm-up + 50,000 measured calls, one CPU core.

| case | nonce_store | n | p50_ms | p95_ms | p99_ms | mean_ms | max_ms |
|---|---|---|---|---|---|---|---|
| ed25519 | memory | 50000 | 0.1590 | 0.1796 | 0.2044 | 0.1649 | 6.40 |
| ed25519-nonce-off | off | 50000 | 0.1503 | 0.1744 | 0.2328 | 0.1565 | 5.89 |
| rsa-pss-sha512 | memory | 50000 | 0.1055 | 0.1653 | 0.2936 | 0.1198 | 50.99 |
