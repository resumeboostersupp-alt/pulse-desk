// The quota lines' key names (datafound stage A, defect D13). A quota line says "no key set" when none of its env
// names is set, so a name no reader uses makes the line lie: Alpaca's line looked for ALPACA_KEY while both Alpaca
// readers read ALPACA_KEY_ID, so it said "no key set" with the key in place.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { judgeQuotas, KEYED_SOURCES } from "./api-quotas.ts";

/** Every .ts source under src/lib except tests, this list itself and the sign-up catalogue (which only names keys). */
function readerSources(): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name) && name !== "api-quotas.ts" && name !== "connections.ts") out.push(readFileSync(path, "utf8"));
    }
  };
  walk(new URL(".", import.meta.url).pathname);
  return out.join("\n");
}

test("every env name a quota line looks for is one a reader reads", () => {
  const code = readerSources();
  const unread = KEYED_SOURCES.flatMap((s) => s.env.filter((name) => !new RegExp(`\\b${name}\\b`).test(code)).map((name) => `${s.id}: ${name}`));
  assert.deepEqual(unread, [], "a quota line looks for a key name no reader uses, so it says 'no key set' when the key is there");
});

test("Alpaca's line finds the key the Alpaca readers use", () => {
  const alpaca = KEYED_SOURCES.find((s) => s.id === "alpaca");
  assert.ok(alpaca);
  const [line] = judgeQuotas({ hour: {}, day: {}, month: {} }, (env) => env.includes("ALPACA_KEY_ID"), new Map(), 0).filter((q) => q.id === "alpaca");
  assert.equal(line.keySet, true, "with ALPACA_KEY_ID set the line said 'no key set'");
});
