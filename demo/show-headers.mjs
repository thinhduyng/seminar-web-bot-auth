// Demo 0: what a Web Bot Auth signed request looks like, and the key directory it points to.
import { Agent, request } from "undici";
import { title, bold, cyan, dim, green, yellow, pause, requirePorts, startChild, ensureKeys, runDemo } from "./lib.mjs";

await runDemo(async () => {
  await ensureKeys();
  await requirePorts([8081, 8082]);
  const { buildScenario } = await import("../src/scenarios.mjs");
  const { tlsMaterial, TRUSTED_DIR_URI, DIRECTORY_PATH } = await import("../src/common.mjs");
  await startChild("directory-proc.mjs");

  title("Demo 0 - a signed bot request (Web Bot Auth / RFC 9421)");
  const h = await buildScenario("L1");
  console.log(`${bold("POST")} https://origin.lab.test/protected`);
  console.log(`${cyan("User-Agent:")}      ${h["user-agent"]}`);
  console.log(`${cyan("Signature-Agent:")} ${h["signature-agent"]}`);
  console.log(dim("                 -> where the origin can fetch the bot's public keys"));
  await pause();

  const m = h["signature-input"].match(/^(\w+)=\(([^)]*)\);(.*)$/);
  console.log(`${cyan("Signature-Input:")} ${m[1]}=(...)`);
  console.log(`  ${yellow("covered")}   ${m[2]}`);
  for (const part of m[3].split(";")) {
    const [k, v] = part.split("=");
    let note = "";
    const t = Number(v);
    if (k === "created" || k === "expires") note = dim(` (${new Date(t * 1000).toISOString().slice(11, 19)} UTC)`);
    if (k === "keyid") note = dim(" (JWK thumbprint)");
    let val = v ?? "";
    if (val.length > 40) val = val.slice(0, 37) + "...\"";
    console.log(`  ${yellow(k.padEnd(9))} ${val}${note}`);
  }
  await pause();

  const sig = h.signature;
  console.log(`${cyan("Signature:")}       ${sig.slice(0, 30)}...${sig.slice(-8)}`);
  console.log(dim(`                 (${sig.length - 7} base64 chars, Ed25519 over the covered parts)`));
  await pause();

  title("Key directory (JWKS) published by the bot operator");
  const dispatcher = new Agent({ connect: { ca: tlsMaterial().cert } });
  const r = await request(new URL(DIRECTORY_PATH, TRUSTED_DIR_URI), { dispatcher });
  console.log(`${bold("GET")} ${TRUSTED_DIR_URI}`);
  console.log(`    ${DIRECTORY_PATH}`);
  console.log(`${cyan("Content-Type:")} ${r.headers["content-type"]}`);
  const jwks = await r.body.json();
  for (const k of jwks.keys) {
    const pub = k.x ?? k.n;
    console.log(`  ${green("key")} kty=${k.kty} ${k.crv ? `crv=${k.crv} ` : ""}alg=${k.alg}  ${dim(`${pub.slice(0, 18)}...`)}`);
  }
  console.log(dim("Only public keys are published; the private key never leaves the bot."));
  await dispatcher.close();
});
