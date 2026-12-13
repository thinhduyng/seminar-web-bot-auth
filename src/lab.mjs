// Process + HTTP helpers shared by correctness, loadgen, bench and the demos.
import { fork, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "undici";
import { ROOT, HOST, ORIGIN_PORT, ADMIN_PORT, TRUSTED_DIR_PORT, ATTACKER_DIR_PORT, sleep } from "./common.mjs";
import { PROTECTED_PATH } from "./scenarios.mjs";

export function portFree(port, host = HOST) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
}

export async function assertPortsFree(ports = [ORIGIN_PORT, ADMIN_PORT, TRUSTED_DIR_PORT, ATTACKER_DIR_PORT]) {
  const busy = [];
  for (const p of ports) if (!(await portFree(p))) busy.push(p);
  if (busy.length) {
    const e = new Error(`port(s) busy: ${busy.join(", ")}`);
    e.code = "EPORTBUSY"; e.ports = busy;
    throw e;
  }
}

export function canPin() {
  if (process.platform !== "linux") return false;
  try { execFileSync("taskset", ["-V"], { stdio: "ignore" }); return true; } catch { return false; }
}

// fork() a Node script, optionally pinned with taskset, and wait for its "ready" IPC message.
export function forkReady(script, { env = {}, cpus = null, args = [], timeoutMs = 15_000, silent = true } = {}) {
  const scriptPath = path.join(ROOT, "src", script);
  const opts = { env: { ...process.env, ...env }, stdio: silent ? ["ignore", "ignore", "pipe", "ipc"] : ["ignore", "inherit", "inherit", "ipc"] };
  let child;
  if (cpus && canPin()) {
    opts.execPath = "taskset";
    opts.execArgv = ["-c", cpus, process.execPath];
  }
  child = fork(scriptPath, args, opts);
  let stderr = "";
  child.stderr?.on("data", (d) => { stderr += d; });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`${script} not ready after ${timeoutMs} ms: ${stderr.slice(-300)}`)); }, timeoutMs);
    child.once("message", (m) => {
      if (m === "ready") { clearTimeout(timer); resolve(child); }
    });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`${script} exited (${code}): ${stderr.trim().split("\n").slice(-3).join(" | ")}`)); });
  });
}

export async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  await Promise.race([done, sleep(3000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

export const startDirectories = (env = {}, cpus = null) => forkReady("directory-proc.mjs", { env, cpus });
export const startOrigin = (env = {}, cpus = null) => forkReady("origin.mjs", { env, cpus });

// ---- admin API ----
let adminClient;
function admin() {
  adminClient ??= new Client(`http://${HOST}:${ADMIN_PORT}`);
  return adminClient;
}
export async function adminCall(method, p) {
  const r = await admin().request({ method, path: p });
  const body = await r.body.json();
  if (r.statusCode !== 200) throw new Error(`admin ${p} HTTP ${r.statusCode}`);
  return body;
}
export const sideEffects = async () => (await adminCall("GET", "/__sideeffects")).sideEffectCount;
export const resetOrigin = () => adminCall("POST", "/__reset");
export const stats = (raw = false) => adminCall("GET", `/__stats${raw ? "?raw=1" : ""}`);
export async function closeAdmin() { if (adminClient) { await adminClient.close(); adminClient = undefined; } }

// ---- traffic clients, one per source address ----
const trafficClients = new Map();
export function trafficClient(localAddress = "127.0.0.1") {
  if (!trafficClients.has(localAddress)) {
    trafficClients.set(localAddress, new Client(`http://${HOST}:${ORIGIN_PORT}`, { localAddress }));
  }
  return trafficClients.get(localAddress);
}
export async function closeTraffic() {
  for (const c of trafficClients.values()) await c.close();
  trafficClients.clear();
}

export async function sendProtected(headers, { localAddress = "127.0.0.1" } = {}) {
  const r = await trafficClient(localAddress).request({ method: "POST", path: PROTECTED_PATH, headers });
  let body;
  try { body = await r.body.json(); } catch { body = {}; }
  return { status: r.statusCode, reason: body.reason ?? (body.ok ? "accepted" : "") };
}

export function loopbackAliasWorks(addr = "127.0.0.2") {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(0, addr, () => s.close(() => resolve(true)));
  });
}

// One logical CPU per physical core (Linux sysfs), so SMT siblings are never shared.
function physicalCores() {
  const seen = new Set(), firsts = [];
  for (let c = 0; c < os.cpus().length; c++) {
    let sib;
    try { sib = readFileSync(`/sys/devices/system/cpu/cpu${c}/topology/thread_siblings_list`, "utf8").trim(); } catch { return null; }
    if (!seen.has(sib)) { seen.add(sib); firsts.push(c); }
  }
  return firsts;
}

export function cpuPlan() {
  const n = os.cpus().length;
  if (!canPin() || n < 2) return { server: null, client: null, dirs: null, note: "no pinning" };
  const phys = physicalCores();
  if (phys && phys.length >= 5 && phys.length < n) {
    const [a, b, c, d, e] = phys;
    return { server: `${a},${b}`, client: `${c},${d}`, dirs: `${e}`, redis: `${phys[5] ?? e}`,
      note: `server CPUs ${a},${b} / client CPUs ${c},${d} / directories CPU ${e} (each on a distinct physical core; SMT siblings left idle)` };
  }
  if (n >= 6) return { server: "0,1", client: "2,3", dirs: "4", note: "server cores 0-1, client cores 2-3, directories core 4" };
  if (n >= 4) return { server: "0,1", client: "2,3", dirs: "2,3", note: "server cores 0-1, client cores 2-3" };
  return { server: "0", client: "1", dirs: "1", note: "server core 0, client core 1" };
}
