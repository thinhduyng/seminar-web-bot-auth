// Origin server.
//   traffic 127.0.0.1:8080  POST /protected  (auth in onRequest hook, before the handler)
//   admin   127.0.0.1:9090  GET /__stats[?raw=1]  POST /__reset  GET /__sideeffects  GET /__log
// Config via env: AUTH_MODE, UA_ALLOWLIST_SIZE, IP_LIST_SIZE, IP_TRUST_XFF, IP_INCLUDE_LOOPBACK,
// NONCE_STORE, KEY_CACHE, ORIGIN_AUTHORITY, TRUSTED_DIRECTORIES, LOG (full|off), MAX_SAMPLES.
import Fastify from "fastify";
import { HOST, ORIGIN_PORT, ADMIN_PORT, ORIGIN_AUTHORITY_DEFAULT, isMain } from "./common.mjs";
import { DEFAULT_TRUSTED } from "./auth/wba.mjs";

export function configFromEnv(env = process.env) {
  return {
    authMode: env.AUTH_MODE ?? "none",
    uaAllowlistSize: Number(env.UA_ALLOWLIST_SIZE ?? 50),
    ipListSize: Number(env.IP_LIST_SIZE ?? 100),
    trustXff: env.IP_TRUST_XFF === "true",
    includeLoopback: env.IP_INCLUDE_LOOPBACK !== "false",
    nonceStore: env.NONCE_STORE ?? "memory",
    keyCache: env.KEY_CACHE ?? "warm",
    authority: env.ORIGIN_AUTHORITY ?? ORIGIN_AUTHORITY_DEFAULT,
    trustedDirectories: env.TRUSTED_DIRECTORIES ? env.TRUSTED_DIRECTORIES.split(",").map((s) => s.trim()) : DEFAULT_TRUSTED,
    log: env.LOG ?? "off",
    maxSamples: Number(env.MAX_SAMPLES ?? 2_000_000),
    port: Number(env.ORIGIN_PORT ?? ORIGIN_PORT),
    adminPort: Number(env.ADMIN_PORT ?? ADMIN_PORT),
  };
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)); // nearest-rank
  return sorted[idx];
}

export async function startOrigin(cfg = configFromEnv()) {
  const { createAuth } = await import(`./auth/${cfg.authMode}.mjs`);
  const auth = await createAuth(cfg);

  // Pre-allocated sample buffer: no allocation / GC pressure from timing on the hot path.
  const samples = new Float64Array(cfg.maxSamples);
  let n = 0;
  let sideEffectCount = 0;
  const log = [];
  const NS_PER_MS = 1e6;

  const app = Fastify({ logger: false, keepAliveTimeout: 65_000 });
  app.addHook("onRequest", async (req, reply) => {
    const t0 = process.hrtime.bigint();
    let res = auth.check(req);
    if (res instanceof Promise) res = await res;
    const t1 = process.hrtime.bigint();
    if (n < samples.length) samples[n++] = Number(t1 - t0) / NS_PER_MS;
    // --- everything below is outside the timed region ---
    if (cfg.log === "full") log.push({ decision: res.ok ? "accept" : "reject", reason: res.reason });
    if (!res.ok) {
      reply.code(403).send({ ok: false, reason: res.reason });
      return reply;
    }
  });
  app.post("/protected", async () => {
    sideEffectCount++;
    return { ok: true };
  });
  await app.listen({ port: cfg.port, host: HOST });

  const admin = Fastify({ logger: false });
  admin.get("/__stats", async (req) => {
    const arr = Float64Array.from(samples.subarray(0, n)).sort();
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    const out = {
      mode: cfg.authMode, n,
      p50: percentile(arr, 50), p95: percentile(arr, 95), p99: percentile(arr, 99),
      mean: n ? sum / n : null, max: n ? arr[n - 1] : null,
    };
    if (req.query.raw === "1") out.raw = Array.from(samples.subarray(0, n));
    return out;
  });
  admin.post("/__reset", async () => {
    n = 0; sideEffectCount = 0; log.length = 0;
    await auth.reset();
    return { ok: true };
  });
  admin.get("/__sideeffects", async () => ({ sideEffectCount }));
  admin.get("/__log", async () => ({ log }));
  admin.get("/__health", async () => ({ ok: true, mode: cfg.authMode, nonceStore: cfg.nonceStore, keyCache: cfg.keyCache }));
  await admin.listen({ port: cfg.adminPort, host: HOST });

  return {
    async close() { await app.close(); await admin.close(); await auth.close(); },
  };
}

if (isMain(import.meta.url)) {
  const srv = await startOrigin();
  const stop = async () => { await srv.close(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  if (process.send) { process.on("disconnect", stop); process.send("ready"); }
  else console.log("origin ready");
}
