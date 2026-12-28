#!/usr/bin/env node
// weak46 (2026-12-28): the last step of a production build. Writes the coins' half-hourly prices and the futures'
// settlements, as stored, into the release as /day-bases.json, so a server that starts between two database windows can
// measure a day's change (src/lib/weak46/stored-prices.ts). Two kv rows, read while the build's migrations have the
// database awake anyway; public prices only. It can never fail a build: without the file the site does what it did.
//   node --test scripts/weak46-suite.test.mjs
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrateDecision } from "./migrate-gate.mjs";

/** kv key -> the file's field (coin-day-base.server.ts COIN_SAMPLES_KEY, futures-session-prev.server.ts SESSION_PREV_KEY). */
export const PARTS = { "coin-day-samples:v1": "coins", "futures-session-prev:v1": "futures" };
export const FILE = "day-bases.json";

/** The file's content from the kv rows, or null when neither holds anything. */
export function fileOf(rows, now) {
  const out = { v: 1, at: now };
  for (const { key, value } of rows) {
    const v = typeof value === "string" ? JSON.parse(value) : value;
    if (PARTS[key] && v?.rows && typeof v.rows === "object" && !Array.isArray(v.rows) && Object.keys(v.rows).length) out[PARTS[key]] = v.rows;
  }
  return out.coins || out.futures ? out : null;
}

async function main() {
  const decision = migrateDecision(process.env);
  const dir = resolve(process.argv[2] || ".vercel/output/static");
  if (!decision.run) return console.log(`[day-bases] ${decision.note}`);
  if (!existsSync(dir)) return console.log("[day-bases] no build output folder: nothing written");
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000, query_timeout: 10_000 });
  try {
    await client.connect();
    const { rows } = await client.query("select key, value from kv where key = any($1)", [Object.keys(PARTS)]);
    const file = fileOf(rows, Date.now());
    if (!file) return console.log("[day-bases] nothing stored yet: nothing written");
    const text = JSON.stringify(file);
    writeFileSync(join(dir, FILE), text);
    console.log(`[day-bases] ${Object.keys(file.coins ?? {}).length} coins, ${Object.keys(file.futures ?? {}).length} futures, ${text.length} bytes`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => console.log(`[day-bases] not written: ${e?.message || e}`)).finally(() => process.exit(0));
}
