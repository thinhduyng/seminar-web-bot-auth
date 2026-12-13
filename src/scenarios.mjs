// Builds the legitimate request (L1) and the spoofed requests (S1–S9).
// Every spoof sends the bot's User-Agent, the cheapest thing to fake.
import { createPrivateKey, sign as nodeSign } from "node:crypto";
import { sign, signSync, generateNonce } from "web-bot-auth";
import { signerFromJWK, verifierFromJWK } from "web-bot-auth/crypto";
import {
  loadJwk, BOT_UA, ORIGIN_AUTHORITY_DEFAULT, OTHER_AUTHORITY,
  TRUSTED_DIR_URI, TRUSTED_DIR_ALIAS_URI, ATTACKER_DIR_URI,
} from "./common.mjs";

export const PROTECTED_PATH = "/protected";
export const SPOOF_IDS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9"];
export const SCENARIO_LABELS = {
  L1: "Legit signed bot",
  S1: "UA spoof, no signature",
  S2: "UA spoof + X-Forwarded-For: 127.0.0.1",
  S3: "Tampered signature (1 byte flipped)",
  S4: "Attacker key, trusted directory",
  S5: "Attacker key, attacker directory",
  S6: "Expired signature",
  S7: "Replay of an accepted L1 request",
  S8: "Cross-site: signed for other.lab.test",
  S9: "Signed Signature-Agent header modified",
};

const signerCache = new Map();
export async function getSigner(keyName) {
  if (!signerCache.has(keyName)) signerCache.set(keyName, await signerFromJWK(loadJwk(keyName)));
  return signerCache.get(keyName);
}

// Synchronous signer (node:crypto) used to pre-sign large batches for the load generator.
// keyid comes from the library's own async signer so it is identical.
export async function getSyncSigner(keyName) {
  const jwk = loadJwk(keyName);
  const { keyid, algorithm } = await getSigner(keyName);
  const key = createPrivateKey({ key: jwk, format: "jwk" });
  const signFn = algorithm === "ed25519"
    ? (data) => new Uint8Array(nodeSign(null, data, key))
    : (data) => new Uint8Array(nodeSign("sha512", data, { key, padding: 6 /* RSA_PKCS1_PSS_PADDING */, saltLength: 64 }));
  return Object.freeze({ algorithm, keyid, sign: signFn });
}

export async function getVerifier(keyName) {
  return verifierFromJWK(loadJwk(keyName));
}

function descriptor({ authority, path, agentUri, method = "POST" }) {
  return {
    kind: "request",
    method,
    targetUri: `https://${authority}${path}`,
    fields: [{ name: "signature-agent", value: `sig1="${agentUri}"` }],
  };
}

function assemble(fields, agentUri, sigFields) {
  return {
    "user-agent": BOT_UA,
    "signature-agent": `sig1="${agentUri}"`,
    "signature-input": sigFields.signatureInput,
    signature: sigFields.signature,
  };
}

/** Sign one request and return the HTTP headers to send. */
export async function signedHeaders({
  keyName = "bot-ed25519",
  agentUri = TRUSTED_DIR_URI,
  authority = ORIGIN_AUTHORITY_DEFAULT,
  path = PROTECTED_PATH,
  createdSec,
  expiresSec,
  ttlSec = 60,
  nonce = generateNonce(),
} = {}) {
  const now = Math.floor(Date.now() / 1000);
  const created = createdSec ?? now;
  const expires = expiresSec ?? created + ttlSec;
  const req = descriptor({ authority, path, agentUri });
  const sigFields = await sign(req, {
    signer: await getSigner(keyName),
    created: new Date(created * 1000),
    expires: new Date(expires * 1000),
    nonce,
  });
  return assemble(req.fields, agentUri, sigFields);
}

/** Same as signedHeaders but synchronous with a pre-built sync signer (load generator). */
export function signedHeadersSync(syncSigner, { agentUri = TRUSTED_DIR_URI, authority = ORIGIN_AUTHORITY_DEFAULT,
  path = PROTECTED_PATH, createdSec, expiresSec, nonce = generateNonce() } = {}) {
  const req = descriptor({ authority, path, agentUri });
  const sigFields = signSync(req, {
    signer: syncSigner,
    created: new Date(createdSec * 1000),
    expires: new Date(expiresSec * 1000),
    nonce,
  });
  return assemble(req.fields, agentUri, sigFields);
}

/** Flip one base64 character in the middle of the signature value (stays valid base64). */
export function tamperSignature(sigHeader) {
  const m = sigHeader.match(/^(sig1=:)([A-Za-z0-9+/=]+)(:)$/);
  if (!m) throw new Error(`unexpected Signature header ${sigHeader}`);
  const b64 = m[2].split("");
  const i = Math.floor(b64.length / 2);
  b64[i] = b64[i] === "A" ? "B" : "A";
  return `${m[1]}${b64.join("")}${m[3]}`;
}

/**
 * Build the headers for one attempt of a scenario.
 * S7 is handled by the caller (it needs the exact bytes of one accepted L1).
 */
export async function buildScenario(id, { authority = ORIGIN_AUTHORITY_DEFAULT, keyName = "bot-ed25519" } = {}) {
  const now = Math.floor(Date.now() / 1000);
  switch (id) {
    case "L1":
      return signedHeaders({ keyName, authority });
    case "S1":
      return { "user-agent": BOT_UA };
    case "S2":
      return { "user-agent": BOT_UA, "x-forwarded-for": "127.0.0.1" };
    case "S3": {
      const h = await signedHeaders({ keyName, authority });
      return { ...h, signature: tamperSignature(h.signature) };
    }
    case "S4":
      return signedHeaders({ keyName: "attacker-ed25519", agentUri: TRUSTED_DIR_URI, authority });
    case "S5":
      return signedHeaders({ keyName: "attacker-ed25519", agentUri: ATTACKER_DIR_URI, authority });
    case "S6":
      return signedHeaders({ keyName, authority, createdSec: now - 600, expiresSec: now - 300 });
    case "S8": {
      const h = await signedHeaders({ keyName, authority: OTHER_AUTHORITY });
      return { ...h, host: OTHER_AUTHORITY };
    }
    case "S9": {
      // Valid bot signature, then the (signed) Signature-Agent value is changed to another
      // directory URI the origin also trusts, so key resolution succeeds and only the
      // signature check can catch the modification.
      const h = await signedHeaders({ keyName, authority });
      return { ...h, "signature-agent": `sig1="${TRUSTED_DIR_ALIAS_URI}"` };
    }
    default:
      throw new Error(`unknown scenario ${id}`);
  }
}
