// Key directory server: serves a JWKS (public keys only) at
// /.well-known/http-message-signatures-directory over HTTPS (self-signed lab cert).
//   node src/directory.mjs trusted    -> :8081 bot-ed25519 + bot-rsapss
//   node src/directory.mjs attacker   -> :8082 attacker-ed25519
// Env: DIR_DELAY_MS (default 0) adds artificial latency to each fetch.
import Fastify from "fastify";
import {
  loadJwk, publicJwk, tlsMaterial, sleep, DIRECTORY_PATH, DIRECTORY_CT,
  TRUSTED_DIR_PORT, ATTACKER_DIR_PORT, isMain,
} from "./common.mjs";

export const DIRECTORIES = {
  trusted: { port: TRUSTED_DIR_PORT, keys: ["bot-ed25519", "bot-rsapss"], host: "localhost" },
  attacker: { port: ATTACKER_DIR_PORT, keys: ["attacker-ed25519"], host: "127.0.0.1" },
};

export async function startDirectory(kind, { delayMs = Number(process.env.DIR_DELAY_MS ?? 0) } = {}) {
  const cfg = DIRECTORIES[kind];
  if (!cfg) throw new Error(`unknown directory kind ${kind}`);
  const jwks = Buffer.from(JSON.stringify({ keys: cfg.keys.map((k) => publicJwk(loadJwk(k))) }));
  const app = Fastify({ https: tlsMaterial(), logger: false });
  app.get(DIRECTORY_PATH, async (req, reply) => {
    if (delayMs > 0) await sleep(delayMs);
    reply.header("content-type", DIRECTORY_CT).header("cache-control", "max-age=3600");
    return jwks;
  });
  // "localhost" makes Fastify bind every loopback address it resolves to (127.0.0.1 and ::1),
  // so both https://127.0.0.1:8081 and https://localhost:8081 reach the trusted directory.
  await app.listen({ port: cfg.port, host: cfg.host });
  return app;
}

if (isMain(import.meta.url)) {
  const kinds = process.argv.slice(2).length ? process.argv.slice(2) : ["trusted", "attacker"];
  const apps = [];
  for (const k of kinds) apps.push(await startDirectory(k));
  console.log(`directories up: ${kinds.join(", ")}`);
  const stop = async () => { for (const a of apps) await a.close(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
