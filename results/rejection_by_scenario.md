Rejected/attempted (%). A request is *rejected* iff the protected side effect did not run.

| Scenario | ua / outside | ua / shared-egress | ip / outside | ip / shared-egress | ip-xff-misconfig / outside | ip-xff-misconfig / shared-egress | wba-nonce-off / outside | wba-nonce-off / shared-egress | wba-nonce-memory / outside | wba-nonce-memory / shared-egress | wba-nonce-redis / outside | wba-nonce-redis / shared-egress |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| S1 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S2 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S3 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S4 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S5 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S6 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S7 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S8 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| S9 | 0/100 (0%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 0/100 (0%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) | 100/100 (100%) |
| **S1–S9** | **0/900 (0.0%)** | **0/900 (0.0%)** | **900/900 (100.0%)** | **0/900 (0.0%)** | **800/900 (88.9%)** | **0/900 (0.0%)** | **800/900 (88.9%)** | **800/900 (88.9%)** | **900/900 (100.0%)** | **900/900 (100.0%)** | **900/900 (100.0%)** | **900/900 (100.0%)** |

Reject reasons logged by the origin (Web Bot Auth):

| Mechanism | Scenario | Most common reject reason |
|---|---|---|
| wba-nonce-off | S1 | MissingField: Missing field signature |
| wba-nonce-off | S2 | MissingField: Missing field signature |
| wba-nonce-off | S3 | VerificationFailed: Signature verification failed |
| wba-nonce-off | S4 | ResolverFailed: unknown key |
| wba-nonce-off | S5 | ResolverFailed: unknown key |
| wba-nonce-off | S6 | PolicyViolation: Signature has expired |
| wba-nonce-off | S7 | — (accepted) |
| wba-nonce-off | S8 | VerificationFailed: Signature verification failed |
| wba-nonce-off | S9 | VerificationFailed: Signature verification failed |
| wba-nonce-memory | S1 | MissingField: Missing field signature |
| wba-nonce-memory | S2 | MissingField: Missing field signature |
| wba-nonce-memory | S3 | VerificationFailed: Signature verification failed |
| wba-nonce-memory | S4 | ResolverFailed: unknown key |
| wba-nonce-memory | S5 | ResolverFailed: unknown key |
| wba-nonce-memory | S6 | PolicyViolation: Signature has expired |
| wba-nonce-memory | S7 | PolicyViolation: signature rejected by profile validation |
| wba-nonce-memory | S8 | VerificationFailed: Signature verification failed |
| wba-nonce-memory | S9 | VerificationFailed: Signature verification failed |
