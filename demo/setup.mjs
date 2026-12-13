// Demo setup: `npm install` already installed everything; this only creates lab test keys.
import { checkNode, ensureKeys, green, runDemo } from "./lib.mjs";

checkNode();
await runDemo(async () => {
  const made = await ensureKeys();
  console.log(made.length
    ? green(`created lab test keys: ${made.join(", ")} (folder keys/)`)
    : green("lab test keys already exist (folder keys/) - nothing to do"));
  console.log("next: npm run demo:all");
});
