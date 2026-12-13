// In-process micro-benchmark of web-bot-auth verify(): no HTTP, no network.
// warm-up 5,000 + measured 50,000 calls per case. Each call verifies a distinct pre-signed request.
//   ed25519 / rsa-pss-sha512, with the same options as the origin (warm verifier, memory nonce store)
//   ed25519-nonce-off: verify only, no replay check
// Output: results/microbench.csv
import { writeFileSync } from "node:fs";
import path from "node:path";
import { verify, validateNonce } from "web-bot-auth";
import { RESULTS_DIR, TRUSTED_DIR_URI, isMain } from "./common.mjs";
import { getSyncSigner, getVerifier, signedHeadersSync } from "./scenarios.mjs";
import { percentile } from "./origin.mjs";
import { createNonceStore } from "./nonce-store.mjs";

const WARMUP = Number(process.env.MB_WARMUP ?? 5000);
const ITER = Number(process.env.MB_ITER ?? 50000);

async function runCase(name, keyName, nonceKind) {
  const signer = await getSyncSigner(keyName);
  const verifier = await getVerifier(keyName);
  const store = await createNonceStore(nonceKind);
  const total = WARMUP + ITER;
  const now = Math.floor(Date.now() / 1000);
  const reqs = new Array(total);
  for (let i = 0; i < total; i++) {
    const h = signedHeadersSync(signer, { createdSec: now, expiresSec: now + 600 });
    reqs[i] = {
      kind: "request", method: "POST", targetUri: "https://origin.lab.test/protected",
      fields: Object.entries(h).map(([n, v]) => ({ name: n, value: v })),
    };
  }
  const resolver = (c) => (c.signatureAgent?.uri === TRUSTED_DIR_URI && c.keyid === verifier.keyid ? verifier : undefined);
  const validate = async (v) => (store.kind === "off" ? true : validateNonce(v.nonce) && store.checkAndSet(v.nonce, v.expires.getTime() + 5000));
  const opts = { resolver, requiredComponents: ["@authority"], maxAge: 300, clockSkew: 5, validate };
  const samples = new Float64Array(ITER);
  for (let i = 0; i < total; i++) {
    const t0 = process.hrtime.bigint();
    await verify(reqs[i], opts);
    const t1 = process.hrtime.bigint();
    if (i >= WARMUP) samples[i - WARMUP] = Number(t1 - t0) / 1e6;
  }
  await store.close();
  samples.sort();
  const mean = samples.reduce((a, b) => a + b, 0) / ITER;
  return { case: name, algorithm: signer.algorithm, nonce_store: nonceKind, n: ITER,
    p50_ms: percentile(samples, 50), p95_ms: percentile(samples, 95), p99_ms: percentile(samples, 99), mean_ms: mean, max_ms: samples[ITER - 1] };
}

export async function runMicrobench(out = RESULTS_DIR) {
  const results = [];
  for (const [name, key, nonce] of [["ed25519", "bot-ed25519", "memory"], ["ed25519-nonce-off", "bot-ed25519", "off"], ["rsa-pss-sha512", "bot-rsapss", "memory"]]) {
    results.push(await runCase(name, key, nonce));
  }
  const cols = Object.keys(results[0]);
  writeFileSync(path.join(out, "microbench.csv"), cols.join(",") + "\n" + results.map((r) => cols.map((c) => r[c]).join(",")).join("\n") + "\n");
  return results;
}

if (isMain(import.meta.url)) {
  for (const r of await runMicrobench()) {
    console.log(`${r.case.padEnd(18)} n=${r.n} p50=${r.p50_ms.toFixed(4)} p95=${r.p95_ms.toFixed(4)} p99=${r.p99_ms.toFixed(4)} mean=${r.mean_ms.toFixed(4)} max=${r.max_ms.toFixed(3)} ms`);
  }
}
