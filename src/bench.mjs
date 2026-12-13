// Experiment B orchestrator: calibration, CORE matrix, EXT matrix, ladder, reproducibility check.
//   node src/bench.mjs calibrate|core|ext|ladder|repro|all
// Each run: fresh origin (pinned to server cores) + loadgen child (pinned to client cores).
// Appends to results/latency_summary.csv; raw samples go to results/latency_raw/*.csv.gz.
// Already-finished (phase, config, rate, rep) rows are skipped, so the script can be resumed.
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fork } from "node:child_process";
import { ROOT, RESULTS_DIR, isMain, sleep } from "./common.mjs";
import { startDirectories, startOrigin, stopChild, cpuPlan, canPin, assertPortsFree } from "./lab.mjs";

const SUMMARY = path.join(RESULTS_DIR, "latency_summary.csv");
const CAL_FILE = path.join(RESULTS_DIR, "calibration.json");
const COLS = ["phase", "config", "rep", "rate", "n", "p50_ms", "p95_ms", "p99_ms", "mean_ms", "max_ms",
  "client_p50_ms", "client_p95_ms", "client_p99_ms", "client_max_ms", "errors", "sent", "achieved_rps", "timestamp"];
const DURATION = Number(process.env.BENCH_DURATION ?? 30);
const WARMUP = Number(process.env.BENCH_WARMUP ?? 10);
const REPS = Number(process.env.BENCH_REPS ?? 3);

export const CONFIGS = {
  B0: { env: { AUTH_MODE: "none" } },
  B1: { env: { AUTH_MODE: "ua", UA_ALLOWLIST_SIZE: "50" } },
  B2: { env: { AUTH_MODE: "ip", IP_LIST_SIZE: "100" } },
  W1: { env: { AUTH_MODE: "wba", NONCE_STORE: "memory", KEY_CACHE: "warm" } },
  W2: { env: { AUTH_MODE: "wba", NONCE_STORE: "off", KEY_CACHE: "warm" } },
  W3: { env: { AUTH_MODE: "wba", NONCE_STORE: "redis", KEY_CACHE: "warm" }, needsRedis: true },
  "W4-cold-0ms": { env: { AUTH_MODE: "wba", NONCE_STORE: "memory", KEY_CACHE: "cold" }, dirDelay: 0 },
  "W4-cold-20ms": { env: { AUTH_MODE: "wba", NONCE_STORE: "memory", KEY_CACHE: "cold" }, dirDelay: 20 },
  W5: { env: { AUTH_MODE: "wba", NONCE_STORE: "memory", KEY_CACHE: "warm" }, keyName: "bot-rsapss" },
  "W6-S3": { env: { AUTH_MODE: "wba", NONCE_STORE: "memory" }, scenario: "S3" },
  "W6-S4": { env: { AUTH_MODE: "wba", NONCE_STORE: "memory" }, scenario: "S4" },
  "W6-S6": { env: { AUTH_MODE: "wba", NONCE_STORE: "memory" }, scenario: "S6" },
  "B2x-10": { env: { AUTH_MODE: "ip", IP_LIST_SIZE: "10" } },
  "B2x-1000": { env: { AUTH_MODE: "ip", IP_LIST_SIZE: "1000" } },
  "B2x-10000": { env: { AUTH_MODE: "ip", IP_LIST_SIZE: "10000" } },
};
export const CORE = ["B0", "B1", "B2", "W1"];
export const EXT = ["W2", "W3", "W4-cold-0ms", "W4-cold-20ms", "W5", "W6-S3", "W6-S4", "W6-S6", "B2x-10", "B2x-1000", "B2x-10000"];

const cpus = cpuPlan();
let dirs = null;
let dirDelay = null;

async function ensureDirs(delay = 0) {
  if (dirs && dirDelay === delay) return;
  if (dirs) await stopChild(dirs);
  dirs = await startDirectories({ DIR_DELAY_MS: String(delay) }, cpus.dirs);
  dirDelay = delay;
}

function done() {
  if (!existsSync(SUMMARY)) return new Set();
  return new Set(readFileSync(SUMMARY, "utf8").trim().split("\n").slice(1).map((l) => l.split(",").slice(0, 4).join(",")));
}

function appendRow(row) {
  if (!existsSync(SUMMARY)) writeFileSync(SUMMARY, COLS.join(",") + "\n");
  appendFileSync(SUMMARY, COLS.map((c) => row[c] ?? "").join(",") + "\n");
}

export async function runOne(configId, rate, { duration = DURATION, warmup = WARMUP, rawPrefix = null } = {}) {
  const cfg = CONFIGS[configId];
  await ensureDirs(cfg.dirDelay ?? 0);
  const origin = await startOrigin({ ...cfg.env, LOG: "off" }, cpus.server);
  try {
    await sleep(300);
    return await runLoadChild({ rate, duration, warmup, scenario: cfg.scenario ?? "L1", keyName: cfg.keyName ?? "bot-ed25519", rawPrefix });
  } finally {
    await stopChild(origin);
  }
}

// fork the load generator pinned to the client cores and wait for its result message.
function runLoadChild(params) {
  const opts = { stdio: ["ignore", "inherit", "inherit", "ipc"] };
  if (cpus.client && canPin()) { opts.execPath = "taskset"; opts.execArgv = ["-c", cpus.client, process.execPath, "--max-old-space-size=4096"]; }
  else opts.execArgv = ["--max-old-space-size=4096"];
  const child = fork(path.join(ROOT, "src", "loadgen.mjs"), [JSON.stringify(params)], opts);
  return new Promise((resolve, reject) => {
    let result;
    child.on("message", (m) => { if (m?.result) result = m.result; });
    child.on("exit", (code) => (result ? resolve(result) : reject(new Error(`loadgen exited ${code} without result`))));
  });
}

async function measure(phase, configId, rate, rep, opts = {}) {
  const key = [phase, configId, rep, rate].join(",");
  if (done().has(key)) { console.log(`skip ${key}`); return null; }
  const rawPrefix = opts.noRaw ? null : path.join(RESULTS_DIR, "latency_raw", `${phase}_${configId}_r${rate}_rep${rep}`);
  const t0 = Date.now();
  const r = await runOne(configId, rate, { ...opts, rawPrefix });
  const row = { phase, config: configId, rep, rate, ...r, timestamp: new Date().toISOString() };
  for (const c of COLS) if (typeof row[c] === "number" && !Number.isInteger(row[c])) row[c] = row[c].toFixed(6);
  appendRow(row);
  console.log(`${phase} ${configId} rate=${rate} rep=${rep}: n=${r.n} p50=${r.p50_ms?.toFixed(4)} p95=${r.p95_ms?.toFixed(4)} p99=${r.p99_ms?.toFixed(4)} ms  client p99=${r.client_p99_ms.toFixed(2)} ms  err=${r.errors}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  return r;
}

// ---- calibration ----
const failed = (r) => r.client_p99_ms > 50 || r.errors / r.sent > 0.01 || r.achieved_rps < 0.95 * r.rate;

async function findSat(configId, ladder, log) {
  let lastPass = 0, firstFail = null;
  for (const R of ladder) {
    const r = await runOne(configId, R, { duration: 10, warmup: 3 });
    log.push({ config: configId, rate: R, client_p99_ms: r.client_p99_ms, errors: r.errors, achieved_rps: r.achieved_rps, p95_ms: r.p95_ms, pass: !failed(r) });
    console.log(`calibrate ${configId} R=${R}: client p99=${r.client_p99_ms.toFixed(2)} ms err=${r.errors} achieved=${r.achieved_rps.toFixed(0)} -> ${failed(r) ? "FAIL" : "ok"}`);
    if (failed(r)) { firstFail = R; break; }
    lastPass = R;
  }
  if (firstFail === null) return { R_sat: lastPass, censored: true };
  // refine the boundary by bisection (3 steps, multiples of 100)
  for (let k = 0; k < 3 && firstFail - lastPass > 200; k++) {
    const mid = Math.round((lastPass + firstFail) / 200) * 100;
    const r = await runOne(configId, mid, { duration: 10, warmup: 3 });
    log.push({ config: configId, rate: mid, client_p99_ms: r.client_p99_ms, errors: r.errors, achieved_rps: r.achieved_rps, p95_ms: r.p95_ms, pass: !failed(r) });
    console.log(`calibrate ${configId} R=${mid}: client p99=${r.client_p99_ms.toFixed(2)} ms err=${r.errors} achieved=${r.achieved_rps.toFixed(0)} -> ${failed(r) ? "FAIL" : "ok"}`);
    if (failed(r)) firstFail = mid; else lastPass = mid;
  }
  return { R_sat: firstFail, lastPass, censored: false };
}

export async function calibrate() {
  const log = [];
  const b0 = await findSat("B0", [200, 500, 1000, 2000, 4000, 8000, 12000, 16000, 24000, 32000, 48000], log);
  const w1 = await findSat("W1", [500, 1000, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 16000], log);
  const floor100 = (x) => Math.max(100, Math.floor(x / 100) * 100);
  const cal = {
    R_sat_B0: b0.R_sat, R_sat_B0_censored: b0.censored, R_sat_W1: w1.R_sat, R_sat_W1_censored: w1.censored,
    R_std_plan: floor100(0.5 * b0.R_sat),
    R_std: floor100(0.5 * Math.min(b0.R_sat, w1.R_sat)),
    R_sat_ref: Math.min(b0.R_sat, w1.R_sat),
    cpu_plan: cpus.note, timestamp: new Date().toISOString(),
  };
  writeFileSync(CAL_FILE, JSON.stringify(cal, null, 2));
  writeFileSync(path.join(RESULTS_DIR, "calibration.csv"), "config,rate,client_p99_ms,errors,achieved_rps,p95_ms,pass\n" +
    log.map((l) => [l.config, l.rate, l.client_p99_ms.toFixed(3), l.errors, l.achieved_rps.toFixed(1), l.p95_ms?.toFixed(6), l.pass].join(",")).join("\n") + "\n");
  console.log(JSON.stringify(cal));
  return cal;
}

function loadCal() {
  if (!existsSync(CAL_FILE)) throw new Error("run calibration first");
  return JSON.parse(readFileSync(CAL_FILE, "utf8"));
}

async function redisUp() {
  try {
    const { createClient } = await import("redis");
    const c = createClient({ url: "redis://127.0.0.1:6379", socket: { connectTimeout: 1000, reconnectStrategy: false } });
    c.on("error", () => {});
    await c.connect(); await c.ping(); await c.quit();
    return true;
  } catch { return false; }
}

export async function main(mode) {
  mkdirSync(path.join(RESULTS_DIR, "latency_raw"), { recursive: true });
  await assertPortsFree();
  console.log(`cpu plan: ${cpus.note}`);
  try {
    if (mode === "calibrate" || mode === "all") await calibrate();
    const cal = loadCal();
    const R = cal.R_std;
    if (mode === "core" || mode === "all") for (let rep = 1; rep <= REPS; rep++) for (const c of CORE) await measure("core", c, R, rep);
    if (mode === "ext" || mode === "all") {
      const redis = await redisUp();
      for (const c of EXT) {
        if (CONFIGS[c].needsRedis && !redis) { console.log(`N/A ${c}: Redis not reachable`); continue; }
        for (let rep = 1; rep <= REPS; rep++) await measure("ext", c, R, rep);
      }
    }
    if (mode === "ladder" || mode === "all") {
      for (const frac of [0.25, 0.5, 0.75, 0.9]) {
        const rate = Math.max(100, Math.floor((frac * cal.R_sat_ref) / 100) * 100);
        for (const c of ["B1", "W1"]) for (let rep = 1; rep <= REPS; rep++) await measure(`ladder-${Math.round(frac * 100)}`, c, rate, rep, { noRaw: true });
      }
    }
    if (mode === "repro" || mode === "all") for (const c of ["B1", "W1"]) await measure("repro", c, R, 1);
  } finally {
    await stopChild(dirs);
  }
}

if (isMain(import.meta.url)) {
  await main(process.argv[2] ?? "all");
  process.exit(0);
}
