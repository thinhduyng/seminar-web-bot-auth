// Baseline: accept everything.
export async function createAuth() {
  const ACCEPT = { ok: true, reason: "none" };
  return { name: "none", check() { return ACCEPT; }, async reset() {}, async close() {} };
}
