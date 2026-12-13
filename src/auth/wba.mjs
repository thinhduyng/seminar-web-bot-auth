// Web Bot Auth (RFC 9421 HTTP Message Signatures, draft-ietf-webbotauth-httpsig-protocol-01)
// verification with web-bot-auth@0.3.0.
import { Agent, request } from "undici";
import { verify, jwkToKeyID, validateNonce } from "web-bot-auth";
import { verifierFromJWK } from "web-bot-auth/crypto";
import { createNonceStore } from "../nonce-store.mjs";
import { tlsMaterial, DIRECTORY_PATH, ORIGIN_AUTHORITY_DEFAULT, TRUSTED_DIR_URI, TRUSTED_DIR_ALIAS_URI } from "../common.mjs";

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const sha256 = (data) => crypto.subtle.digest("SHA-256", data);
// The exported jwkToKeyID is the raw thumbprint function: it needs a hash and an encoder.
export const keyIdOf = (jwk) => jwkToKeyID(jwk, sha256, b64url);

export const DEFAULT_TRUSTED = [TRUSTED_DIR_URI, TRUSTED_DIR_ALIAS_URI];

export async function createAuth({
  authority = ORIGIN_AUTHORITY_DEFAULT,
  trustedDirectories = DEFAULT_TRUSTED,
  keyCache = "warm",
  nonceStore = "memory",
  maxAge = 300,
  clockSkew = 5,
  cacheTtlMs = 3600_000,
} = {}) {
  const trusted = new Set(trustedDirectories);
  const store = await createNonceStore(nonceStore);
  // The lab directories use a self-signed cert: trust exactly that cert, keep connections alive.
  const dispatcher = new Agent({ connect: { ca: tlsMaterial().cert }, keepAliveTimeout: 60_000, connections: 128 });
  const cache = new Map(); // dirUri -> { expiresAt, verifiers: Map<keyid, Promise<verifier>> } | Promise

  async function fetchJwks(dirUri) {
    const { statusCode, body } = await request(new URL(DIRECTORY_PATH, dirUri), { dispatcher });
    if (statusCode !== 200) { await body.dump(); throw new Error(`directory HTTP ${statusCode}`); }
    const jwks = await body.json();
    if (!jwks || !Array.isArray(jwks.keys)) throw new Error("directory is not a JWKS");
    return jwks.keys;
  }

  async function loadDirectory(dirUri) {
    const keys = await fetchJwks(dirUri);
    const verifiers = new Map();
    for (const jwk of keys) {
      try { verifiers.set(await keyIdOf(jwk), await verifierFromJWK(jwk)); } catch { /* skip unusable key */ }
    }
    return { expiresAt: Date.now() + cacheTtlMs, verifiers };
  }

  async function resolveWarm(dirUri, keyid) {
    let entry = cache.get(dirUri);
    if (entry instanceof Promise) entry = await entry;
    if (!entry || entry.expiresAt <= Date.now()) {
      const p = loadDirectory(dirUri);
      cache.set(dirUri, p);
      try { entry = await p; } catch (e) { cache.delete(dirUri); throw e; }
      cache.set(dirUri, entry);
    }
    return entry.verifiers.get(keyid);
  }

  async function resolveCold(dirUri, keyid) {
    const keys = await fetchJwks(dirUri);
    for (const jwk of keys) {
      if ((await keyIdOf(jwk)) === keyid) return verifierFromJWK(jwk);
    }
    return undefined;
  }

  const resolver = async (candidate) => {
    const uri = candidate.signatureAgent?.uri;
    // Never fetch keys from a directory the request itself names unless the operator trusts it.
    if (uri === undefined || !trusted.has(uri)) return undefined;
    return keyCache === "cold" ? resolveCold(uri, candidate.keyid) : resolveWarm(uri, candidate.keyid);
  };

  const validate = async (verified) => {
    if (store.kind === "off") return true;
    if (!validateNonce(verified.nonce)) return false;
    // Only reached after the signature verified, so an attacker cannot burn nonces.
    const ttlMs = verified.expires.getTime() + clockSkew * 1000;
    return store.checkAndSet(verified.nonce, ttlMs);
  };

  return {
    name: "wba",
    store,
    async check(req) {
      const fields = [];
      const raw = req.raw.rawHeaders;
      for (let i = 0; i < raw.length; i += 2) fields.push({ name: raw[i].toLowerCase(), value: raw[i + 1] });
      // Authority comes from configuration, never from the Host header.
      const descriptor = { kind: "request", method: req.method, targetUri: `https://${authority}${req.url}`, fields };
      try {
        await verify(descriptor, { resolver, requiredComponents: ["@authority"], maxAge, clockSkew, validate });
        return { ok: true, reason: "wba-verified" };
      } catch (err) {
        return { ok: false, reason: errorReason(err) };
      }
    },
    async reset() { await store.clear(); },
    async close() { await store.close(); await dispatcher.close(); },
  };
}

export function errorReason(err) {
  const code = err?.code ?? err?.name ?? "Error";
  let msg = err?.cause?.message ?? err?.message ?? String(err);
  if (/^unknown key /.test(msg)) msg = "unknown key";
  return `${code}: ${msg}`.replace(/[\r\n,]+/g, " ").slice(0, 120);
}
