#!/usr/bin/env node
/**
 * Compares an env file with its template. Prints variable NAMES only, never values.
 *
 *   npm run env:check
 *   npm run env:check -- deploy/.env.production deploy/production.env.example
 *
 * Exit code 1 when a template variable is missing from the env file.
 */
import fs from "node:fs";

const envPath = process.argv[2] || ".env";
const templatePath = process.argv[3] || ".env.example";

/** Variable names in file order. Commented-out lines are ignored. */
function readKeys(file) {
  if (!fs.existsSync(file)) {
    console.error(`File not found: ${file}`);
    process.exit(2);
  }
  const keys = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match) keys.push(match[1]);
  }
  return keys;
}

const env = readKeys(envPath);
const template = readKeys(templatePath);
const inEnv = new Set(env);
const inTemplate = new Set(template);

const missing = template.filter((key) => !inEnv.has(key));
const extra = env.filter((key) => !inTemplate.has(key));
const duplicates = env.filter((key, index) => env.indexOf(key) !== index);
const common = env.filter((key) => inTemplate.has(key));
const expectedOrder = template.filter((key) => inEnv.has(key));
const sameOrder = common.every((key, index) => key === expectedOrder[index]);

console.log(`${envPath}  vs  ${templatePath}`);
console.log(`  ${env.length} variables in the env file, ${template.length} in the template\n`);

if (missing.length) {
  console.log(`MISSING (in the template, not in your file) — ${missing.length}`);
  for (const key of missing) console.log(`  + ${key}`);
  console.log("");
}
if (extra.length) {
  console.log(`NOT IN THE TEMPLATE (unused or removed — safe to delete) — ${extra.length}`);
  for (const key of extra) console.log(`  - ${key}`);
  console.log("");
}
if (duplicates.length) {
  console.log(`DUPLICATED in your file (the last one wins) — ${duplicates.length}`);
  for (const key of [...new Set(duplicates)]) console.log(`  ! ${key}`);
  console.log("");
}
if (!sameOrder) {
  console.log("ORDER differs from the template (harmless; reorder to match for easy comparison).\n");
}

if (!missing.length && !extra.length && !duplicates.length && sameOrder) {
  console.log("OK: same variables, same order.");
}
process.exit(missing.length ? 1 : 0);
