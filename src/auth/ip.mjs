// IP allowlist: net.BlockList with N CIDRs. Always contains 127.0.0.1/32 (legit bot egress)
// unless includeLoopback=false (demo: simulates an attacker outside the allowlist).
// Source IP = TCP peer address; only with trustXff=true (a MISCONFIGURATION) is the
// first X-Forwarded-For value used instead.
import { BlockList } from "node:net";

// Deterministic PRNG so every run builds the same list.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCidrs(size = 100, { includeLoopback = true, seed = 42 } = {}) {
  const rnd = mulberry32(seed);
  const cidrs = includeLoopback ? [["127.0.0.1", 32]] : [];
  while (cidrs.length < size) {
    const a = 1 + Math.floor(rnd() * 223);
    if (a === 127 || a === 10 || a === 0) continue; // never overlap loopback
    const prefix = 16 + Math.floor(rnd() * 13); // /16 .. /28
    const ipInt = ((a << 24) | (Math.floor(rnd() * 2 ** 24))) >>> 0;
    const masked = (ipInt & (prefix === 0 ? 0 : (~0 << (32 - prefix)))) >>> 0;
    cidrs.push([[masked >>> 24, (masked >>> 16) & 255, (masked >>> 8) & 255, masked & 255].join("."), prefix]);
  }
  return cidrs;
}

export async function createAuth({ ipListSize = 100, trustXff = false, includeLoopback = true } = {}) {
  const list = new BlockList();
  for (const [net, prefix] of buildCidrs(ipListSize, { includeLoopback })) list.addSubnet(net, prefix, "ipv4");
  return {
    name: "ip",
    check(req) {
      let ip = req.raw.socket.remoteAddress;
      if (trustXff) {
        const xff = req.headers["x-forwarded-for"];
        if (typeof xff === "string" && xff.length) ip = xff.split(",")[0].trim();
      }
      if (!ip) return { ok: false, reason: "no-source-ip" };
      if (ip.startsWith("::ffff:")) ip = ip.slice(7);
      let ok;
      try { ok = list.check(ip, "ipv4"); } catch { return { ok: false, reason: "bad-ip" }; }
      return ok ? { ok: true, reason: "ip-allowed" } : { ok: false, reason: "ip-not-allowed" };
    },
    async reset() {},
    async close() {},
  };
}
