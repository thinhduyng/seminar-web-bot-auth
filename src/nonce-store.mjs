// Replay protection: atomic set-if-absent of a nonce until the signature expires.
//   off    -> no replay check
//   memory -> Map<nonce, expiresMs>, sweep of expired entries every 10 s
//   redis  -> SET nonce 1 NX EXAT <expires>

export async function createNonceStore(kind = "memory", { redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379" } = {}) {
  if (kind === "off") {
    return { kind, async checkAndSet() { return true; }, async clear() {}, size: () => 0, async close() {} };
  }
  if (kind === "memory") {
    const map = new Map();
    const sweep = setInterval(() => {
      const now = Date.now();
      for (const [n, exp] of map) if (exp <= now) map.delete(n);
    }, 10_000);
    sweep.unref();
    return {
      kind,
      // Single-threaded JS: has+set without an await in between is atomic.
      checkAndSet(nonce, expiresMs) {
        const exp = map.get(nonce);
        if (exp !== undefined && exp > Date.now()) return false;
        map.set(nonce, expiresMs);
        return true;
      },
      async clear() { map.clear(); },
      size: () => map.size,
      async close() { clearInterval(sweep); },
    };
  }
  if (kind === "redis") {
    const { createClient } = await import("redis");
    const client = createClient({ url: redisUrl });
    client.on("error", () => {});
    await client.connect();
    return {
      kind,
      async checkAndSet(nonce, expiresMs) {
        const res = await client.set(`wba:nonce:${nonce}`, "1", {
          condition: "NX",
          expiration: { type: "EXAT", value: Math.ceil(expiresMs / 1000) },
        });
        return res === "OK";
      },
      async clear() {
        let cursor = "0";
        do {
          const r = await client.scan(cursor, { MATCH: "wba:nonce:*", COUNT: 1000 });
          cursor = String(r.cursor);
          if (r.keys.length) await client.del(r.keys);
        } while (cursor !== "0");
      },
      size: () => -1,
      async close() { await client.quit(); },
    };
  }
  throw new Error(`unknown NONCE_STORE ${kind}`);
}
