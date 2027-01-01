// Shows which keys are set in .env WITHOUT printing their values.
// Usage (from the repo root): node scripts/check-env.mjs [--live]
//   --live  also checks that GEMINI_API_KEY works and every GEMINI_*MODEL* name exists.
import { readFileSync, existsSync } from "node:fs";

const REQUIRED = [
  "DATABASE_URL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL_LIGHT",
  "GEMINI_MODEL_MEDIUM",
  "GEMINI_MODEL_HEAVY",
];

function parse(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

if (!existsSync(".env")) {
  console.log("No .env file here. Run this from the repo root, or copy .env.example to .env and fill it in.");
  process.exit(1);
}

const env = parse(".env");
const names = [...new Set([...REQUIRED, ...Object.keys(parse(".env.example")), ...Object.keys(env)])];
let failed = false;

for (const name of names) {
  const value = env[name] ?? "";
  const required = REQUIRED.includes(name);
  const placeholder = /\[YOUR-PASSWORD\]|USER:PASSWORD@/.test(value);
  const ok = value !== "" && !placeholder;
  if (required && !ok) failed = true;
  const state = placeholder ? "PLACEHOLDER NOT REPLACED" : ok ? "set" : "MISSING";
  console.log(`${name.padEnd(28)} ${state}${required ? "" : " (optional)"}`);
}

for (const name of names) {
  if (name.startsWith("VITE_") && /SECRET|KEY|TOKEN|PASSWORD|GEMINI|DATABASE/i.test(name)) {
    console.log(`DANGER: ${name} would be public in the browser. Remove the VITE_ prefix.`);
    failed = true;
  }
}

if (process.argv.includes("--live") && env.GEMINI_API_KEY) {
  const modelVars = names.filter((n) => /^GEMINI_.*MODEL/.test(n) && env[n]);
  for (const name of modelVars) {
    const model = env[name].replace(/^models\//, "");
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
        { headers: { "x-goog-api-key": env.GEMINI_API_KEY }, signal: AbortSignal.timeout(15000) }
      );
      console.log(`Live check ${name.padEnd(24)} ${res.ok ? "OK" : `FAILED (HTTP ${res.status}): check the key and model name`}`);
      if (!res.ok) failed = true;
    } catch (err) {
      console.log(`Live check ${name.padEnd(24)} FAILED (${err.name}): check your internet connection`);
      failed = true;
    }
  }
}

console.log(failed ? "\nNOT READY" : "\nREADY");
process.exitCode = failed ? 1 : 0;
