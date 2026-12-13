// Experiment A — security efficacy.
// For each mechanism (fresh server), sends 100 x L1 from the bot egress and 100 x each spoof
// S1–S9 from each attacker position, sequentially. A request counts as REJECTED iff the
// protected side effect did not happen (side_effect_delta == 0).
// Output: results/correctness_raw.csv, results/correctness_summary.csv
import { writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { RESULTS_DIR, isMain } from "./common.mjs";
import { buildScenario, SPOOF_IDS } from "./scenarios.mjs";
import {
  startDirectories, startOrigin, stopChild, sideEffects, resetOrigin, sendProtected,
  closeAdmin, closeTraffic, loopbackAliasWorks, assertPortsFree,
} from "./lab.mjs";

export const MECHANISMS = [
  { id: "ua", env: { AUTH_MODE: "ua" } },
  { id: "ip", env: { AUTH_MODE: "ip" } },
  { id: "ip-xff-misconfig", env: { AUTH_MODE: "ip", IP_TRUST_XFF: "true" }, ext: true },
  { id: "wba-nonce-off", env: { AUTH_MODE: "wba", NONCE_STORE: "off" } },
  { id: "wba-nonce-memory", env: { AUTH_MODE: "wba", NONCE_STORE: "memory" } },
  { id: "wba-nonce-redis", env: { AUTH_MODE: "wba", NONCE_STORE: "redis" }, ext: true, needsRedis: true },
];
export const POSITIONS = { outside: "127.0.0.2", "shared-egress": "127.0.0.1" };
const LEGIT_ADDR = "127.0.0.1";

async function attempt(headers, localAddress) {
  const before = await sideEffects();
  const r = await sendProtected(headers, { localAddress });
  const delta = (await sideEffects()) - before;
  return { ...r, delta };
}

export async function runCorrectness({ attempts = 100, withRedis = process.env.WITH_REDIS === "1", out = RESULTS_DIR, log = console.log } = {}) {
  mkdirSync(out, { recursive: true });
  const rawFile = path.join(out, "correctness_raw.csv");
  writeFileSync(rawFile, "mechanism,attacker_pos,scenario,attempt,http_status,reason,side_effect_delta,counted\n");
  const rows = [];
  const write = (r) => {
    rows.push(r);
    appendFileSync(rawFile, [r.mechanism, r.attacker_pos, r.scenario, r.attempt, r.http_status, `"${String(r.reason).replace(/"/g, "'")}"`, r.side_effect_delta, r.counted ? 1 : 0].join(",") + "\n");
  };
  const na = [];
  const aliasOk = await loopbackAliasWorks(POSITIONS.outside);
  if (!aliasOk) na.push("attacker position 'outside' (127.0.0.2 cannot be bound on this machine)");

  await assertPortsFree();
  const dirs = await startDirectories();
  try {
    for (const mech of MECHANISMS) {
      if (mech.needsRedis && !withRedis) { na.push(`${mech.id} (Redis not available)`); continue; }
      const origin = await startOrigin({ ...mech.env, LOG: "full" });
      try {
        await resetOrigin();
        // L1: legit acceptance
        for (let i = 1; i <= attempts; i++) {
          const r = await attempt(await buildScenario("L1"), LEGIT_ADDR);
          write({ mechanism: mech.id, attacker_pos: "legit", scenario: "L1", attempt: i, http_status: r.status, reason: r.reason, side_effect_delta: r.delta, counted: true });
        }
        for (const [pos, addr] of Object.entries(POSITIONS)) {
          if (pos === "outside" && !aliasOk) continue;
          for (const sid of SPOOF_IDS) {
            if (sid === "S7") {
              // One accepted L1 from the bot egress, then replayed verbatim 100 times from the attacker position.
              const original = await buildScenario("L1");
              const o = await attempt(original, LEGIT_ADDR);
              write({ mechanism: mech.id, attacker_pos: pos, scenario: "S7", attempt: 0, http_status: o.status, reason: `original: ${o.reason}`, side_effect_delta: o.delta, counted: false });
              for (let i = 1; i <= attempts; i++) {
                const r = await attempt(original, addr);
                write({ mechanism: mech.id, attacker_pos: pos, scenario: "S7", attempt: i, http_status: r.status, reason: r.reason, side_effect_delta: r.delta, counted: true });
              }
              continue;
            }
            for (let i = 1; i <= attempts; i++) {
              const r = await attempt(await buildScenario(sid), addr);
              write({ mechanism: mech.id, attacker_pos: pos, scenario: sid, attempt: i, http_status: r.status, reason: r.reason, side_effect_delta: r.delta, counted: true });
            }
          }
        }
        log(`  ${mech.id}: done`);
      } finally {
        await closeTraffic(); await closeAdmin();
        await stopChild(origin);
      }
    }
  } finally {
    await stopChild(dirs);
  }
  const summary = summarize(rows);
  writeFileSync(path.join(out, "correctness_summary.csv"), toCsv(summary));
  return { rows, summary, na };
}

export function summarize(rows) {
  const out = [];
  const bugs = rows.filter((r) => r.counted && r.http_status === 403 && r.side_effect_delta !== 0);
  if (bugs.length) throw new Error(`BUG: ${bugs.length} requests got 403 but the side effect ran`);
  const group = (keyFn, filter) => {
    const m = new Map();
    for (const r of rows.filter(filter)) {
      const k = keyFn(r);
      const g = m.get(k) ?? { attempted: 0, rejected: 0, status_mismatch: 0 };
      g.attempted++;
      if (r.side_effect_delta === 0) g.rejected++;
      if ((r.side_effect_delta === 0) !== (r.http_status !== 200)) g.status_mismatch++;
      m.set(k, g);
    }
    return m;
  };
  for (const [k, g] of group((r) => r.mechanism, (r) => r.scenario === "L1")) {
    out.push({ level: "legit", mechanism: k, attacker_pos: "legit", scenario: "L1", attempted: g.attempted, rejected: g.rejected, accepted: g.attempted - g.rejected, pct: (100 * (g.attempted - g.rejected)) / g.attempted, status_mismatch: g.status_mismatch });
  }
  for (const [k, g] of group((r) => `${r.mechanism}|${r.attacker_pos}|${r.scenario}`, (r) => r.counted && r.scenario !== "L1")) {
    const [mechanism, attacker_pos, scenario] = k.split("|");
    out.push({ level: "scenario", mechanism, attacker_pos, scenario, attempted: g.attempted, rejected: g.rejected, accepted: g.attempted - g.rejected, pct: (100 * g.rejected) / g.attempted, status_mismatch: g.status_mismatch });
  }
  for (const [k, g] of group((r) => `${r.mechanism}|${r.attacker_pos}`, (r) => r.counted && r.scenario !== "L1")) {
    const [mechanism, attacker_pos] = k.split("|");
    out.push({ level: "aggregate", mechanism, attacker_pos, scenario: "S1-S9", attempted: g.attempted, rejected: g.rejected, accepted: g.attempted - g.rejected, pct: (100 * g.rejected) / g.attempted, status_mismatch: g.status_mismatch });
  }
  return out;
}

function toCsv(rows) {
  const cols = ["level", "mechanism", "attacker_pos", "scenario", "attempted", "rejected", "accepted", "pct", "status_mismatch"];
  return cols.join(",") + "\n" + rows.map((r) => cols.map((c) => (c === "pct" ? r[c].toFixed(2) : r[c])).join(",")).join("\n") + "\n";
}

if (isMain(import.meta.url)) {
  const t0 = Date.now();
  const { rows, summary, na } = await runCorrectness();
  console.log(`wrote ${rows.length} raw rows in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const s of summary.filter((s) => s.level !== "scenario")) {
    console.log(`${s.level.padEnd(9)} ${s.mechanism.padEnd(18)} ${s.attacker_pos.padEnd(14)} ${s.level === "legit" ? "accepted" : "rejected"} ${s.level === "legit" ? s.accepted : s.rejected}/${s.attempted} (${s.pct.toFixed(1)}%)`);
  }
  if (na.length) console.log(`N/A: ${na.join("; ")}`);
  process.exit(0);
}
