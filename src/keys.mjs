// Generates lab-only test keys (never real keys):
//   bot-ed25519      legitimate bot key, published in the trusted directory
//   attacker-ed25519 attacker key, published only in the attacker directory
//   bot-rsapss       RSA-PSS 2048 / SHA-512 bot key, trusted directory (EXT)
//   tls-cert/tls-key self-signed cert for the HTTPS key directories
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import selfsigned from "selfsigned";
import { KEYS_DIR, isMain } from "./common.mjs";

async function genEd25519(kid) {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { kty: jwk.kty, crv: jwk.crv, alg: "EdDSA", kid, x: jwk.x, d: jwk.d };
}

async function genRsaPss(kid) {
  const kp = await crypto.subtle.generateKey(
    { name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-512" },
    true,
    ["sign", "verify"],
  );
  const { key_ops, ext, ...jwk } = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { ...jwk, alg: "PS512", kid };
}

export async function generateKeys({ force = false, dir = KEYS_DIR } = {}) {
  mkdirSync(dir, { recursive: true });
  const write = (name, data) => {
    const file = path.join(dir, name);
    if (!force && existsSync(file)) return false;
    writeFileSync(file, data, { mode: 0o600 });
    return true;
  };
  const made = [];
  if (force || !existsSync(path.join(dir, "bot-ed25519.json")))
    write("bot-ed25519.json", JSON.stringify(await genEd25519("bot-ed25519"), null, 2)) && made.push("bot-ed25519");
  if (force || !existsSync(path.join(dir, "attacker-ed25519.json")))
    write("attacker-ed25519.json", JSON.stringify(await genEd25519("attacker-ed25519"), null, 2)) && made.push("attacker-ed25519");
  if (force || !existsSync(path.join(dir, "bot-rsapss.json")))
    write("bot-rsapss.json", JSON.stringify(await genRsaPss("bot-rsapss"), null, 2)) && made.push("bot-rsapss");
  if (force || !existsSync(path.join(dir, "tls-cert.pem"))) {
    const pems = await selfsigned.generate([{ name: "commonName", value: "localhost" }], {
      keySize: 2048,
      notAfterDate: new Date(Date.now() + 3 * 365 * 86400_000),
      extensions: [
        { name: "basicConstraints", cA: true },
        { name: "subjectAltName", altNames: [{ type: 2, value: "localhost" }, { type: 7, ip: "127.0.0.1" }, { type: 7, ip: "::1" }] },
      ],
    });
    write("tls-cert.pem", pems.cert);
    write("tls-key.pem", pems.private);
    made.push("tls");
  }
  return made;
}

if (isMain(import.meta.url)) {
  const made = await generateKeys({ force: process.argv.includes("--force") });
  console.log(made.length ? `generated: ${made.join(", ")} in ${KEYS_DIR}` : `keys already present in ${KEYS_DIR}`);
}
