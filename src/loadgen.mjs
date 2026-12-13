// Open-loop fixed-rate load generator (undici Pool).
// Request i is scheduled at t_i = t0 + i/R; client latency = completion - SCHEDULED time
// (avoids coordinated omission). All requests are pre-signed before the run (unique nonce,
// expires = now + 600 s), so signing cost is not in the measurement.
// Protocol: reset -> warm-up -> drain -> reset -> measure -> drain -> /__stats?raw=1.
// Run as a child (params via argv JSON, result via IPC) or from the CLI:
//   node src/loadgen.mjs '{"rate":1000,"duration":30,"warmup":10,"scenario":"L1"}'
import { gzipSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { Pool } from "undici";
import { HOST, ORIGIN_PORT, ORIGIN_AUTHORITY_DEFAULT, OTHER_AUTHORITY, ATTACKER_DIR_URI, TRUSTED_DIR_URI, isMain } from "./common.mjs";
import { getSyncSigner, signedHeadersSync, tamperSignature, PROTECTED_PATH } from "./scenarios.mjs";
import { percentile } from "./origin.mjs";
import { resetOrigin, stats, closeAdmin } from "./lab.mjs";

async function presign(n, { scenario = "L1", keyName = "bot-ed25519" }) {
  const now = Math.floor(Date.now() / 1000);
  const signerKey = scenario === "S4" ? "attacker-ed25519" : keyName;
  const signer = await getSyncSigner(signerKey);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let h;
    if (scenario === "S6") h = signedHeadersSync(signer, { createdSec: now - 600, expiresSec: now - 300 });
    else h = signedHeadersSync(signer, { createdSec: now, expiresSec: now + 600, agentUri: TRUSTED_DIR_URI, authority: ORIGIN_AUTHORITY_DEFAULT });
    if (scenario === "S3") h.signature = tamperSignature(h.signature);
    out[i] = h;
  }
  return out;
}

function phase(pool, headersList, offset, count, rate, record, timeoutMs) {
  return new Promise((resolve) => {
    const intervalMs = 1000 / rate;
    const lat = record ? new Float64Array(count) : null;
    let sent = 0, done = 0, errors = 0, unexpected = 0;
    const statuses = {};
    const t0 = performance.now() + 5;
    const fire = (i, scheduled) => {
      pool.request({ method: "POST", path: PROTECTED_PATH, headers: headersList[offset + i], headersTimeout: timeoutMs, bodyTimeout: timeoutMs })
        .then(async (r) => {
          await r.body.dump();
          statuses[r.statusCode] = (statuses[r.statusCode] ?? 0) + 1;
          return r.statusCode;
        }, () => { errors++; return -1; })
        .then((code) => {
          if (lat) lat[i] = performance.now() - scheduled;
          if (code !== -1 && code !== phase.expectStatus) unexpected++;
          if (++done === count) resolve({ lat, errors, unexpected, statuses, elapsedMs: performance.now() - t0 });
        });
    };
    const tick = () => {
      const now = performance.now();
      while (sent < count) {
        const scheduled = t0 + sent * intervalMs;
        if (scheduled > now) break;
        fire(sent, scheduled);
        sent++;
      }
      if (sent < count) setImmediate(tick);
    };
    setImmediate(tick);
  });
}
phase.expectStatus = 200;

export async function runLoad({ rate, duration = 30, warmup = 10, scenario = "L1", keyName = "bot-ed25519",
  connections = 64, rawPrefix = null, timeoutMs = 10_000, expectStatus = scenario === "L1" ? 200 : 403 } = {}) {
  phase.expectStatus = expectStatus;
  const nWarm = Math.round(rate * warmup), nMeas = Math.round(rate * duration);
  const headers = await presign(nWarm + nMeas, { scenario, keyName });
  const pool = new Pool(`http://${HOST}:${ORIGIN_PORT}`, { connections, pipelining: 1, keepAliveTimeout: 60_000 });
  try {
    await resetOrigin();
    if (nWarm) await phase(pool, headers, 0, nWarm, rate, false, timeoutMs);
    await resetOrigin();
    const m = await phase(pool, headers, nWarm, nMeas, rate, true, timeoutMs);
    const s = await stats(true);
    const lat = m.lat.sort();
    const raw = Float64Array.from(s.raw);
    if (rawPrefix) {
      mkdirSync(path.dirname(rawPrefix), { recursive: true });
      writeFileSync(`${rawPrefix}_server.csv.gz`, gzipSync("t_auth_ms\n" + s.raw.map((x) => x.toFixed(6)).join("\n") + "\n"));
      writeFileSync(`${rawPrefix}_client.csv.gz`, gzipSync("latency_ms\n" + Array.from(m.lat, (x) => x.toFixed(4)).join("\n") + "\n"));
    }
    let sum = 0; for (const x of raw) sum += x;
    return {
      rate, n: s.n, sent: nMeas,
      p50_ms: s.p50, p95_ms: s.p95, p99_ms: s.p99, mean_ms: s.mean, max_ms: s.max,
      client_p50_ms: percentile(lat, 50), client_p95_ms: percentile(lat, 95), client_p99_ms: percentile(lat, 99), client_max_ms: lat[lat.length - 1],
      errors: m.errors + m.unexpected, transport_errors: m.errors, unexpected_status: m.unexpected,
      achieved_rps: nMeas / (m.elapsedMs / 1000), statuses: m.statuses,
    };
  } finally {
    await pool.close();
    await closeAdmin();
  }
}

if (isMain(import.meta.url)) {
  const params = JSON.parse(process.argv[2] ?? "{}");
  const res = await runLoad(params);
  if (process.send) process.send({ result: res }, () => process.exit(0));
  else { console.log(JSON.stringify(res)); process.exit(0); }
}
