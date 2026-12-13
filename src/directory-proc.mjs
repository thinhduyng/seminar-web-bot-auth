// Child-process entry: starts the trusted and attacker directories, reports "ready" over IPC.
import { startDirectory } from "./directory.mjs";

const apps = [await startDirectory("trusted"), await startDirectory("attacker")];
const stop = async () => { for (const a of apps) await a.close(); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
process.on("disconnect", stop);
process.send?.("ready");
