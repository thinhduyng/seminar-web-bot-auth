// Shared helpers for the demo scripts: colors, --step pauses, server lifecycle, friendly errors.
import { fork } from "node:child_process";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { Client } from "undici";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const useColor = process.stdout.isTTY && !process.env.NO_COLOR || process.env.FORCE_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const green = paint("1;32"), red = paint("1;31"), yellow = paint("1;33"), cyan = paint("1;36"), bold = paint("1"), dim = paint("2");
export const visibleLen = (s) => s.replace(/\x1b\[[0-9;]*m/g, "").length;
export const pad = (s, n) => s + " ".repeat(Math.max(0, n - visibleLen(s)));

export const STEP = process.argv.includes("--step");
export function argValue(name, def) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

export async function pause(msg = "Enter to continue") {
  if (!STEP) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise((r) => rl.question(dim(`  [${msg}] `), () => { rl.close(); r(); }));
}

export function title(s) {
  console.log("");
  console.log(cyan("=".repeat(Math.min(78, s.length + 4))));
  console.log(cyan(`  ${s}`));
  console.log(cyan("=".repeat(Math.min(78, s.length + 4))));
}

// One-line error + hint, never a stack trace.
export function fail(msg, hint) {
  console.error(red(`ERROR: ${msg}`));
  if (hint) console.error(yellow(`hint:  ${hint}`));
  process.exit(1);
}

export function checkNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) fail(`Node ${process.versions.node} is too old`, "install Node.js 22.19 or newer (https://nodejs.org)");
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

export async function requirePorts(ports) {
  const busy = [];
  for (const p of ports) if (!(await portFree(p))) busy.push(p);
  if (busy.length) fail(`port(s) ${busy.join(", ")} already in use`, "close the other demo/server, or wait a few seconds and retry");
}

const children = new Set();
export function startChild(script, env = {}) {
  const child = fork(path.join(ROOT, "src", script), [], { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  children.add(child);
  let err = "";
  child.stderr.on("data", (d) => { err += d; });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${script} did not start`)), 15000);
    child.once("message", (m) => { if (m === "ready") { clearTimeout(t); resolve(child); } });
    child.once("exit", (c) => { clearTimeout(t); children.delete(child); reject(new Error(`${script} exited (${c}): ${err.trim().split("\n").pop()}`)); });
  });
}

export async function stopAll() {
  await Promise.all([...children].map((c) => new Promise((r) => {
    if (c.exitCode !== null) return r();
    c.once("exit", r);
    c.kill("SIGTERM");
    setTimeout(() => { try { c.kill("SIGKILL"); } catch {} r(); }, 2000);
  })));
  children.clear();
}
process.on("SIGINT", async () => { await stopAll(); process.exit(130); });

export class Origin {
  constructor(name, port, adminPort) {
    this.name = name;
    this.traffic = new Client(`http://127.0.0.1:${port}`);
    this.admin = new Client(`http://127.0.0.1:${adminPort}`);
  }
  async send(headers) {
    const r = await this.traffic.request({ method: "POST", path: "/protected", headers });
    const body = await r.body.json().catch(() => ({}));
    return { status: r.statusCode, reason: body.reason ?? "" };
  }
  async sideEffects() {
    const r = await this.admin.request({ method: "GET", path: "/__sideeffects" });
    return (await r.body.json()).sideEffectCount;
  }
  async close() { await this.traffic.close(); await this.admin.close(); }
}

export async function ensureKeys() {
  const { generateKeys } = await import("../src/keys.mjs");
  return generateKeys();
}

// Wrap a demo's main(): friendly one-line errors and guaranteed cleanup.
export async function runDemo(main) {
  checkNode();
  try {
    await main();
    await stopAll();
    process.exit(0);
  } catch (e) {
    await stopAll();
    fail(e.message.split("\n")[0], "run `npm run demo:setup`, then retry; see demo/DEMO.md (Troubleshooting)");
  }
}
