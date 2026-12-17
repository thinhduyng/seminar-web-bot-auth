// M4/M5: checks results/latency_summary.csv produced by src/bench.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const lines = readFileSync(new URL("../results/latency_summary.csv", import.meta.url), "utf8").trim().split("\n");
const cols = lines[0].split(",");
const rows = lines.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], isNaN(+v) ? v : +v])));

test("M4: B0 runs have < 1% errors and n ≈ R × 30", () => {
  const b0 = rows.filter((r) => r.phase === "core" && r.config === "B0");
  assert.ok(b0.length >= 1);
  for (const r of b0) {
    assert.ok(r.errors / r.sent < 0.01);
    assert.ok(Math.abs(r.n - r.rate * 30) <= r.rate * 30 * 0.01, `n=${r.n}`);
  }
});

test("M5: every config has the same number of runs (at least 3)", () => {
  const count = {};
  for (const r of rows.filter((r) => r.phase === "core" || r.phase === "ext")) count[r.config] = (count[r.config] ?? 0) + 1;
  const runs = count.B0;
  assert.ok(runs >= 3, `B0 has ${runs} runs`);
  for (const c of ["B0", "B1", "B2", "W1"]) assert.equal(count[c], runs, c);
  for (const [c, n] of Object.entries(count)) assert.equal(n, runs, c);
});

test("raw samples exist for CORE runs", () => {
  for (const r of rows.filter((r) => r.phase === "core")) {
    assert.ok(existsSync(new URL(`../results/latency_raw/core_${r.config}_r${r.rate}_rep${r.rep}_server.csv.gz`, import.meta.url)));
  }
});
