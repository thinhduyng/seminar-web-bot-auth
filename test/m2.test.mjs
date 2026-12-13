// M2: origin in each auth mode: L1 -> 200 and +1 side effect; in wba, S1 -> 403 and no side effect.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeys } from "../src/keys.mjs";
import { buildScenario } from "../src/scenarios.mjs";
import { startDirectories, startOrigin, stopChild, sideEffects, resetOrigin, sendProtected, closeAdmin, closeTraffic, assertPortsFree } from "../src/lab.mjs";

let dirs;
before(async () => { await generateKeys(); await assertPortsFree(); dirs = await startDirectories(); });
after(async () => { await closeAdmin(); await closeTraffic(); await stopChild(dirs); });

for (const mode of ["none", "ua", "ip", "wba"]) {
  test(`mode ${mode}`, async () => {
    const origin = await startOrigin({ AUTH_MODE: mode });
    try {
      await resetOrigin();
      const before = await sideEffects();
      const r = await sendProtected(await buildScenario("L1"));
      assert.equal(r.status, 200, `L1 status in ${mode}: ${r.reason}`);
      assert.equal((await sideEffects()) - before, 1);
      if (mode === "wba") {
        const b2 = await sideEffects();
        const s1 = await sendProtected(await buildScenario("S1"));
        assert.equal(s1.status, 403);
        assert.equal((await sideEffects()) - b2, 0);
        console.log(`  wba S1 reason: ${s1.reason}`);
      }
    } finally {
      await closeTraffic(); await closeAdmin();
      await stopChild(origin);
    }
  });
}
