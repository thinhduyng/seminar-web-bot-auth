// M3: checks results/correctness_*.csv produced by src/correctness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const raw = readFileSync(new URL("../results/correctness_raw.csv", import.meta.url), "utf8").trim().split("\n").slice(1);
const sum = readFileSync(new URL("../results/correctness_summary.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((l) => l.split(","));
const mechs = [...new Set(raw.map((l) => l.split(",")[0]))];

test("L1 acceptance is 100% for every mechanism", () => {
  const legit = sum.filter((r) => r[0] === "legit");
  assert.equal(legit.length, mechs.length);
  for (const r of legit) assert.equal(r[6], r[4], `${r[1]}: ${r[6]}/${r[4]}`);
});

test("raw CSV has the expected number of rows", () => {
  // per mechanism: 100 L1 + per position (8 spoofs x 100 + S7: 1 original + 100 replays)
  const positions = new Set(raw.map((l) => l.split(",")[1]).filter((p) => p !== "legit")).size;
  assert.equal(raw.length, mechs.length * (100 + positions * (8 * 100 + 101)));
});

test("no 403 with a side effect", () => {
  for (const l of raw) { const c = l.split(","); if (c[4] === "403") assert.equal(c[c.length - 2], "0"); }
});

test("sanity: wba nonce memory rejects 100% S7, nonce off accepts S7, S8 rejected by wba", () => {
  const get = (m, p, s) => sum.find((r) => r[0] === "scenario" && r[1] === m && r[2] === p && r[3] === s);
  for (const p of ["outside", "shared-egress"]) {
    assert.equal(get("wba-nonce-memory", p, "S7")[5], "100");
    assert.equal(get("wba-nonce-off", p, "S7")[6], "100");
    assert.equal(get("wba-nonce-memory", p, "S8")[5], "100");
    assert.equal(get("wba-nonce-off", p, "S8")[5], "100");
  }
});
