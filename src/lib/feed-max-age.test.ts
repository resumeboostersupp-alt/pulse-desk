// Staleness rule per feed (sweep 3, 2026-12-06): every kept-copy feed a tab shows must have a max-age rule in
// source-watch.ts FEED_MAX_AGE_HOURS, so the daily check can call it stale by its own cadence. This walks the source
// files (the tab components and the loaders they call) for "feed:<name>" keys and fails on any without a rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { FEED_MAX_AGE_HOURS, feedMaxAgeHours } from "./source-watch.ts";

const ROOT = new URL("..", import.meta.url).pathname;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "source-watch.ts") out.push(p);
  }
  return out;
}

function feedKeysInCode(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const f of files(ROOT)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/["'`](feed:[a-z0-9][a-z0-9-]*)["'`]/g)) if (!keys.has(m[1])) keys.set(m[1], f.slice(ROOT.length));
  }
  return keys;
}

test("every feed key in the code has a max-age rule in source-watch.ts", () => {
  const keys = feedKeysInCode();
  assert.ok(keys.size >= 40, `expected the walk to find the feeds, found ${keys.size}`);
  const missing = [...keys].filter(([k]) => feedMaxAgeHours(k) == null).map(([k, f]) => `${k} (${f})`);
  assert.deepEqual(missing, [], `feeds without a max-age rule: ${missing.join(", ")}`);
});

test("no rule names a feed the code no longer has, and every rule is between a day and six weeks", () => {
  const keys = feedKeysInCode();
  const orphan = Object.keys(FEED_MAX_AGE_HOURS).filter((k) => !keys.has(k));
  assert.deepEqual(orphan, []);
  for (const [k, h] of Object.entries(FEED_MAX_AGE_HOURS)) assert.ok(h >= 24 && h <= 42 * 24, `${k}: ${h} hours`);
});
