// Copies the runtime settings from .env.production (written by the deploy workflow) into every
// Vercel function of the prebuilt output, so the deployment carries its own configuration.
// Run after `vercel build`, before `vercel deploy --prebuilt`.
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";

const env = Object.fromEntries(Object.entries(parse(readFileSync(".env.production"))).filter(([, value]) => value !== ""));

function configs(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === ".vc-config.json") return [path];
    // Route aliases are symlinks to the same function; only real folders are visited.
    return lstatSync(path).isDirectory() ? configs(path) : [];
  });
}

const files = configs(".vercel/output/functions");
for (const file of files) {
  const config = JSON.parse(readFileSync(file, "utf8"));
  config.environment = { ...config.environment, ...env };
  writeFileSync(file, JSON.stringify(config, null, 2));
}
console.log(`Runtime settings (${Object.keys(env).length}) added to ${files.length} function(s).`);
