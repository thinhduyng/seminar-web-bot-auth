// Entry wrapper for the demos: checks Node version and dependencies BEFORE loading anything,
// so the presenter sees a one-line error + hint instead of a stack trace.
//   node demo/run.mjs setup|headers|security|latency|all [--step] [--rate N]
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const red = (s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[1;31m${s}\x1b[0m` : s);
const yellow = (s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[1;33m${s}\x1b[0m` : s);
function fail(msg, hint) {
  console.error(red(`ERROR: ${msg}`));
  console.error(yellow(`hint:  ${hint}`));
  process.exit(1);
}

const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
if (nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 19)) fail(`Node ${process.versions.node} is too old`, "install Node.js 22.19 or newer (https://nodejs.org)");
for (const dep of ["fastify", "undici", "web-bot-auth", "selfsigned"]) {
  if (!existsSync(path.join(here, "..", "node_modules", dep, "package.json"))) fail(`dependency '${dep}' is not installed`, "run `npm install` in the wba-lab folder");
}

const SCRIPTS = { setup: "setup.mjs", headers: "show-headers.mjs", security: "security-demo.mjs", latency: "latency-demo.mjs" };
const which = process.argv[2];
const list = which === "all" ? ["setup", "headers", "security", "latency"] : [which];
if (!list.every((n) => SCRIPTS[n])) fail(`unknown demo '${which}'`, "use one of: setup, headers, security, latency, all");

if (list.length === 1) {
  await import(pathToFileURL(path.join(here, SCRIPTS[which])).href);
} else {
  // run each demo in its own process so ports are fully released between demos
  const { spawnSync } = await import("node:child_process");
  for (const n of list) {
    const r = spawnSync(process.execPath, [path.join(here, SCRIPTS[n]), ...process.argv.slice(3)], { stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}
