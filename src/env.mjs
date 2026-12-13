// Records the test environment to results/env.json.
import os from "node:os";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT, RESULTS_DIR, isMain } from "./common.mjs";
import { cpuPlan } from "./lab.mjs";

const ver = (pkg) => { try { return JSON.parse(readFileSync(path.join(ROOT, "node_modules", pkg, "package.json"), "utf8")).version; } catch { return null; } };
const sh = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
const readSys = (p) => { try { return readFileSync(p, "utf8").trim(); } catch { return null; } };

export function collectEnv() {
  let osName = `${os.type()} ${os.release()}`;
  const rel = readSys("/etc/os-release");
  if (rel) osName = (rel.match(/^PRETTY_NAME="?(.*?)"?$/m)?.[1] ?? osName) + ` (kernel ${os.release()})`;
  const phys = new Set();
  for (let c = 0; c < os.cpus().length; c++) {
    const s = readSys(`/sys/devices/system/cpu/cpu${c}/topology/thread_siblings_list`);
    if (s) phys.add(s);
  }
  return {
    timestamp: new Date().toISOString(),
    os: osName,
    platform: process.platform,
    arch: process.arch,
    cpu_model: os.cpus()[0]?.model,
    logical_cores: os.cpus().length,
    physical_cores: phys.size || null,
    ram_gb: +(os.totalmem() / 2 ** 30).toFixed(1),
    cpu_governor: readSys("/sys/devices/system/cpu/cpufreq/policy0/scaling_governor"),
    cpu_driver: readSys("/sys/devices/system/cpu/cpufreq/policy0/scaling_driver"),
    cpu_epp: readSys("/sys/devices/system/cpu/cpufreq/policy0/energy_performance_preference"),
    cpu_pinning: cpuPlan().note,
    node: process.version,
    openssl: process.versions.openssl,
    libraries: Object.fromEntries(["web-bot-auth", "http-message-sig", "jsonwebkey-thumbprint", "structured-headers", "fastify", "undici", "redis", "selfsigned"].map((p) => [p, ver(p)])),
    python: sh(path.join(ROOT, ".venv", "bin", "python"), ["-c", "import sys,pandas,matplotlib;print(sys.version.split()[0],pandas.__version__,matplotlib.__version__)"]),
    redis_server: sh("docker", ["exec", "wba-redis", "redis-server", "--version"]),
  };
}

if (isMain(import.meta.url)) {
  const env = collectEnv();
  writeFileSync(path.join(RESULTS_DIR, "env.json"), JSON.stringify(env, null, 2) + "\n");
  console.log(JSON.stringify(env, null, 2));
}
