// M1: keys + directory + sign -> verify roundtrip with RequestDescriptor.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Agent, request } from "undici";
import { verify } from "web-bot-auth";
import { verifierFromJWK } from "web-bot-auth/crypto";
import { generateKeys } from "../src/keys.mjs";
import { startDirectory } from "../src/directory.mjs";
import { buildScenario } from "../src/scenarios.mjs";
import { keyIdOf } from "../src/auth/wba.mjs";
import { tlsMaterial, DIRECTORY_PATH, TRUSTED_DIR_URI, ATTACKER_DIR_URI, DIRECTORY_CT } from "../src/common.mjs";

let dirs = [];
let dispatcher;
before(async () => {
  await generateKeys();
  dirs = [await startDirectory("trusted"), await startDirectory("attacker")];
  dispatcher = new Agent({ connect: { ca: tlsMaterial().cert } });
});
after(async () => { for (const d of dirs) await d.close(); await dispatcher.close(); });

async function jwks(uri) {
  const r = await request(new URL(DIRECTORY_PATH, uri), { dispatcher });
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers["content-type"], DIRECTORY_CT);
  return (await r.body.json()).keys;
}

function toDescriptor(headers, authority = "origin.lab.test") {
  return { kind: "request", method: "POST", targetUri: `https://${authority}/protected`,
    fields: Object.entries(headers).map(([name, value]) => ({ name, value })) };
}

async function resolverFor(uri) {
  const keys = await jwks(uri);
  const m = new Map();
  for (const k of keys) m.set(await keyIdOf(k), await verifierFromJWK(k));
  return (c) => (c.signatureAgent?.uri === TRUSTED_DIR_URI ? m.get(c.keyid) : undefined);
}

const opts = (resolver) => ({ resolver, requiredComponents: ["@authority"], maxAge: 300, clockSkew: 5 });

test("directories publish public keys only", async () => {
  const t = await jwks(TRUSTED_DIR_URI);
  const a = await jwks(ATTACKER_DIR_URI);
  assert.equal(t.length, 2);
  assert.equal(a.length, 1);
  for (const k of [...t, ...a]) assert.equal(k.d, undefined);
});

test("L1 verifies", async () => {
  const r = await verify(toDescriptor(await buildScenario("L1")), opts(await resolverFor(TRUSTED_DIR_URI)));
  assert.equal(r.tag, "web-bot-auth");
  assert.equal(r.signatureAgent.uri, TRUSTED_DIR_URI);
  assert.ok(r.nonce);
});

for (const id of ["S3", "S4", "S6"]) {
  test(`${id} throws`, async () => {
    const resolver = await resolverFor(TRUSTED_DIR_URI);
    await assert.rejects(verify(toDescriptor(await buildScenario(id)), opts(resolver)), (e) => { console.log(`  ${id}: ${e.code} ${e.cause?.message ?? e.message}`); return true; });
  });
}
