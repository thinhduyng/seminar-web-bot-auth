// Shared constants and helpers for the Web Bot Auth lab.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const KEYS_DIR = process.env.KEYS_DIR ?? path.join(ROOT, "keys");
export const RESULTS_DIR = process.env.RESULTS_DIR ?? path.join(ROOT, "results");

export const HOST = "127.0.0.1";
export const ORIGIN_PORT = Number(process.env.ORIGIN_PORT ?? 8080);
export const ADMIN_PORT = Number(process.env.ADMIN_PORT ?? 9090);
export const TRUSTED_DIR_PORT = Number(process.env.TRUSTED_DIR_PORT ?? 8081);
export const ATTACKER_DIR_PORT = Number(process.env.ATTACKER_DIR_PORT ?? 8082);

export const BOT_UA = "LabBot/1.0 (+https://bot.lab.test)";
export const ORIGIN_AUTHORITY_DEFAULT = "origin.lab.test";
export const OTHER_AUTHORITY = "other.lab.test";

// web-bot-auth 0.3.0 only accepts https: Signature-Agent URIs, so the
// directories are served over HTTPS with a self-signed lab certificate.
export const TRUSTED_DIR_URI = `https://127.0.0.1:${TRUSTED_DIR_PORT}`;
// Same trusted directory reached through another configured name; used by S9.
export const TRUSTED_DIR_ALIAS_URI = `https://localhost:${TRUSTED_DIR_PORT}`;
export const ATTACKER_DIR_URI = `https://127.0.0.1:${ATTACKER_DIR_PORT}`;

export const DIRECTORY_PATH = "/.well-known/http-message-signatures-directory";
export const DIRECTORY_CT = "application/http-message-signatures-directory+json";

export function loadJwk(name) {
  return JSON.parse(readFileSync(path.join(KEYS_DIR, `${name}.json`), "utf8"));
}

export function keysExist() {
  return ["bot-ed25519", "attacker-ed25519", "bot-rsapss", "tls-cert", "tls-key"].every((n) =>
    existsSync(path.join(KEYS_DIR, n.startsWith("tls") ? `${n}.pem` : `${n}.json`)),
  );
}

export function tlsMaterial() {
  return {
    cert: readFileSync(path.join(KEYS_DIR, "tls-cert.pem"), "utf8"),
    key: readFileSync(path.join(KEYS_DIR, "tls-key.pem"), "utf8"),
  };
}

export function publicJwk(jwk) {
  const { d, p, q, dp, dq, qi, priv, key_ops, ext, ...pub } = jwk;
  return pub;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

import { pathToFileURL } from "node:url";
// True when the module is run directly (works on Windows too).
export function isMain(metaUrl) {
  return process.argv[1] !== undefined && metaUrl === pathToFileURL(path.resolve(process.argv[1])).href;
}
