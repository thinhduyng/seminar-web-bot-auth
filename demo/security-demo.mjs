// Demo 1: the same 7 requests sent to 4 origins at once, one per defence.
// Columns: UA allowlist | IP allowlist, attacker outside* | IP allowlist, shared egress | WBA (nonce on)
// * outside attacker simulated: that origin's IP allowlist does not contain 127.0.0.1.
import {
  title, bold, dim, green, red, yellow, pad, pause, requirePorts, startChild, ensureKeys, runDemo, Origin,
} from "./lib.mjs";

const SERVERS = [
  { key: "ua", head: "UA list", env: { AUTH_MODE: "ua" }, port: 8080, admin: 9090 },
  { key: "ipout", head: "IP:outside*", env: { AUTH_MODE: "ip", IP_INCLUDE_LOOPBACK: "false" }, port: 8180, admin: 9190 },
  { key: "ipshared", head: "IP:shared", env: { AUTH_MODE: "ip" }, port: 8280, admin: 9290 },
  { key: "wba", head: "WBA+nonce", env: { AUTH_MODE: "wba", NONCE_STORE: "memory" }, port: 8380, admin: 9390 },
];
const COL = 14, FIRST = 22; // 22 + 3*14 + last column (<= 15) <= 80 chars

function short(reason) {
  if (!reason || reason === "accepted") return "";
  if (/Missing field signature/.test(reason)) return "no sig";
  if (/VerificationFailed/.test(reason)) return "bad sig";
  if (/expired/.test(reason)) return "expired";
  if (/unknown key/.test(reason)) return "unk.key";
  if (/profile validation/.test(reason)) return "replay";
  if (/ip-not-allowed/.test(reason)) return "bad IP";
  if (/ua-not-allowed/.test(reason)) return "bad UA";
  return reason.slice(0, 8);
}
function cell(r) {
  if (r.status === 200) return green("ACCEPT");
  return `${red("REJECT")} ${dim(short(r.reason))}`.trimEnd();
}

await runDemo(async () => {
  await ensureKeys();
  await requirePorts([8081, 8082, ...SERVERS.flatMap((s) => [s.port, s.admin])]);
  const { buildScenario } = await import("../src/scenarios.mjs");

  await startChild("directory-proc.mjs");
  await Promise.all(SERVERS.map((s) => startChild("origin.mjs", { ...s.env, ORIGIN_PORT: String(s.port), ADMIN_PORT: String(s.admin) })));
  const origins = SERVERS.map((s) => new Origin(s.key, s.port, s.admin));

  title("Demo 1 - who stops a spoofed bot?");
  console.log(dim("Every request below claims User-Agent: LabBot/1.0 (the real bot's)."));
  console.log(dim("* attacker outside the allowlist: simulated with an allowlist that"));
  console.log(dim("  excludes 127.0.0.1 (lab runs on one machine)."));
  console.log("");
  const row = (first, cells) => pad(first, FIRST) + cells.slice(0, -1).map((c) => pad(c, COL)).join("") + cells[cells.length - 1];
  const RULE = dim("-".repeat(78));
  console.log(bold(row("Request", SERVERS.map((s) => s.head))));
  console.log(RULE);

  const legit = await buildScenario("L1");
  const rows = [
    ["1 Legit bot, signed", legit, true],
    ["2 Fake UA, no sig", await buildScenario("S1")],
    ["3 Fake UA + XFF hdr", await buildScenario("S2")],
    ["4 Tampered signature", await buildScenario("S3")],
    ["5 Expired signature", await buildScenario("S6")],
    ["6 Replay of request 1", legit],
    ["7 Attacker's own key", await buildScenario("S5")],
  ];
  for (const [label, headers, isLegit] of rows) {
    const results = [];
    for (let i = 0; i < origins.length; i++) {
      // The legit bot always sends from its own allowlisted egress, so in the simulated-outside
      // column we show the IP allowlist's answer for the bot egress (column 3), not a second request.
      if (isLegit && SERVERS[i].key === "ipout") { results.push(null); continue; }
      results.push(await origins[i].send(headers));
    }
    if (isLegit) results[1] = results[2];
    console.log(row(label, results.map(cell)));
    await pause();
  }
  console.log(RULE);
  const fx = [];
  for (const o of origins) fx.push(await o.sideEffects());
  // origin[1] never saw the legit request (sent to origin[2]); count spoofs only there.
  console.log(bold(row("side effects executed", fx.map(String))));
  console.log(dim(row("  ...by attackers", fx.map((n, i) => String(i === 1 ? n : n - 1)))));
  console.log("");
  console.log(yellow("UA list trusts a header anyone can type. IP list depends on where"));
  console.log(yellow("the attacker sits. WBA checks a signature + nonce: only the real bot"));
  console.log(yellow("gets through, once."));
  for (const o of origins) await o.close();
});
