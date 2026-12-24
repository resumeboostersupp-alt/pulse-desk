// audit17: the owner's decisions of 2026-12-24 (weather forward record runs again: a hand clear of its hold; the Nasdaq
// records keep holding and every reader shows them held). No network, no database: a fake sql records what it is sent.
//
//   node --experimental-strip-types --test src/lib/audit17/owner-1224.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clearPlan, holdsOf, readHold, WEATHER_FORWARD_HOSTS } from "./weather-forward-clear.ts";
import { CLEARED_LOG_KEY, weatherForwardClear } from "./weather-forward-clear.server.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(root + p, "utf8");

// The row as weather-forward.server.ts noteRefusal writes it: host -> "<ISO time> status <code>".
const HELD = { "api.open-meteo.com": "2026-12-14T17:03:11.123Z status 429" };

test("the plan reads the stored hold and clears it; an empty row says nothing is held", () => {
  const p = clearPlan(HELD, null);
  assert.ok(!("error" in p));
  if ("error" in p) return;
  assert.deepEqual(p.clear.map((h) => [h.host, h.since, h.status]), [["api.open-meteo.com", "2026-12-14T17:03:11.123Z", 429]]);
  assert.deepEqual(p.after, {});
  assert.match(p.text, /^clears api\.open-meteo\.com \(held since 2026-12-14 17:03 UTC, status 429\)/);
  const none = clearPlan(null, null);
  assert.ok(!("error" in none) && none.clear.length === 0 && /nothing is held/.test(none.text));
  // A jsonb value read back as a string is parsed the same way.
  assert.deepEqual(holdsOf(JSON.stringify(HELD)), HELD);
  assert.equal(readHold("x", "odd").since, null);
});

test("one host can be cleared alone; a host the record does not read is refused; unknown keys are kept", () => {
  const both = { ...HELD, "api.weather.gov": "2026-12-20T18:00:00.000Z status 403", other: "kept" };
  const one = clearPlan(both, "api.weather.gov");
  assert.ok(!("error" in one));
  if ("error" in one) return;
  assert.deepEqual(one.clear.map((h) => h.host), ["api.weather.gov"]);
  assert.deepEqual(Object.keys(one.after).sort(), ["api.open-meteo.com", "other"]);
  const all = clearPlan(both, null);
  assert.ok(!("error" in all) && Object.keys(all.after).join() === "other" && /kept: other/.test(all.text));
  assert.ok("error" in clearPlan(both, "api.nasdaq.com"));
  assert.deepEqual([...WEATHER_FORWARD_HOSTS], ["api.weather.gov", "api.open-meteo.com"]);
});

type Sent = { text: string; values: unknown[] };
function fakeSql(value: unknown) {
  const sent: Sent[] = [];
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    sent.push({ text, values });
    return Promise.resolve(/^select/.test(text.trim()) ? (value == null ? [] : [{ value, at: "2026-12-14T17:03:11.200Z" }]) : []);
  }) as unknown as Parameters<typeof weatherForwardClear>[0];
  return { sql, sent };
}

test("dry reads one row and writes nothing; the write keeps the plan's row and logs what it cleared", async () => {
  const dry = fakeSql(HELD);
  const d = await weatherForwardClear(dry.sql, { dry: true, host: null });
  assert.equal(d.ok, true);
  assert.equal(d.wrote, false);
  assert.equal(dry.sent.length, 1);
  assert.match(dry.sent[0].text, /^select value, at from kv/);
  assert.equal(d.clear?.length, 1);

  const wet = fakeSql(HELD);
  const w = await weatherForwardClear(wet.sql, { dry: false, host: null, now: Date.parse("2026-12-24T05:01:00Z") });
  assert.equal(w.wrote, true);
  assert.equal(wet.sent.length, 3);
  assert.deepEqual(JSON.parse(String(wet.sent[1].values[1])), {});
  assert.equal(wet.sent[2].values[0], CLEARED_LOG_KEY);
  const log = JSON.parse(String(wet.sent[2].values[1]));
  assert.equal(log[0].cleared[0].host, "api.open-meteo.com");
  assert.equal(log[0].at, "2026-12-24T05:01:00.000Z");

  // Nothing held: a write asks once and writes nothing.
  const empty = fakeSql(null);
  const e = await weatherForwardClear(empty.sql, { dry: false, host: null });
  assert.equal(e.wrote, false);
  assert.equal(empty.sent.length, 1);
});

test("the route is window-only, dry unless dry=0, and the stop-on-refusal rule is unchanged", () => {
  const route = read("src/routes/api/collect.ts");
  const at = route.indexOf('"weather-forward-clear"');
  assert.ok(at > 0);
  const block = route.slice(at, at + 700);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /dry: params\.get\("dry"\) !== "0"/);
  const wf = read("src/lib/weather-forward.server.ts");
  assert.match(wf, /const REFUSALS_KEY = "weather-forward-refusals";/);
  assert.match(wf, /if \(before\[host\]\) return;/);
  assert.match(wf, /until someone clears it by hand/);
});
