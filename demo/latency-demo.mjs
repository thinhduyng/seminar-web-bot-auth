// Demo 2: quick open-loop latency comparison (default 300 req/s, 10 s per mechanism).
import { title, bold, dim, yellow, pad, argValue, requirePorts, startChild, stopAll, ensureKeys, runDemo, pause } from "./lib.mjs";

const RATE = Number(argValue("--rate", 300));
const MODES = [
  ["none", "none (no check)", {}],
  ["ua", "UA allowlist", {}],
  ["ip", "IP allowlist", {}],
  ["wba", "Web Bot Auth", { NONCE_STORE: "memory" }],
];

await runDemo(async () => {
  if (!(RATE > 0 && RATE <= 5000)) throw new Error("--rate must be between 1 and 5000");
  await ensureKeys();
  await requirePorts([8080, 9090, 8081, 8082]);
  const { runLoad } = await import("../src/loadgen.mjs");

  title(`Demo 2 - verification latency, open-loop ${RATE} req/s`);
  console.log(dim("Server-side time to decide accept/reject (t_auth), legit traffic."));
  console.log(dim("Each mechanism: 2 s warm-up + 8 s measured."));
  await startChild("directory-proc.mjs");
  const res = [];
  for (const [mode, label, env] of MODES) {
    process.stdout.write(`  measuring ${pad(label, 18)}`);
    const origin = await startChild("origin.mjs", { AUTH_MODE: mode, ...env });
    const r = await runLoad({ rate: RATE, warmup: 2, duration: 8 });
    origin.kill("SIGTERM");
    await new Promise((ok) => origin.once("exit", ok));
    res.push({ label, ...r });
    console.log(dim(`n=${r.n}  errors=${r.errors}`));
  }
  await pause();
  const base = res[0].p95_ms;
  const fmt = (x) => (x < 0.01 ? x.toFixed(4) : x.toFixed(3));
  console.log("");
  console.log(bold(pad("Mechanism", 20) + pad("p50 ms", 10) + pad("p95 ms", 10) + pad("p99 ms", 10) + "p95 overhead"));
  console.log(dim("-".repeat(64)));
  for (const r of res) {
    const ov = r === res[0] ? "-" : `+${fmt(r.p95_ms - base)} ms`;
    console.log(pad(r.label, 20) + pad(fmt(r.p50_ms), 10) + pad(fmt(r.p95_ms), 10) + pad(fmt(r.p99_ms), 10) + ov);
  }
  console.log("");
  console.log(yellow("Quick numbers for illustration; official numbers: see REPORT.md"));
  await stopAll();
});
