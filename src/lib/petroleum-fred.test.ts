// sources3 (2026-12-20): EIA's weekly petroleum through FRED as the Commodities tab's backup (outside/petroleum-fred.ts,
// commodities.server.ts loadPetroleumBest).
//
//   node --experimental-strip-types --test src/lib/petroleum-fred.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { eiaOwnCurrent, fredObservationsUrl, parseFredWeekly, PETROLEUM_FRED, PETROLEUM_FRED_SOURCE } from "./outside/petroleum-fred.ts";
import { loadPetroleumBest } from "./commodities.server.ts";
import { fakeFetch, memory } from "./__fixtures__/free-feeds/kit.ts";

const DAY = 86_400_000;
// A fixed Thursday (2026-12-17), so the six-year window and the week dates never move.
const NOW = Date.parse("2026-12-17T18:00:00Z");

/** Six years of weekly Fridays ending the week before NOW, value from `f`. */
function weeks(f: (i: number) => number | "."): Array<{ date: string; value: string }> {
  const out: Array<{ date: string; value: string }> = [];
  const last = Date.parse("2026-12-11T00:00:00Z");
  for (let i = 0; i < 6 * 52 + 2; i++) {
    const v = f(i);
    out.unshift({ date: new Date(last - i * 7 * DAY).toISOString().slice(0, 10), value: v === "." ? "." : String(v) });
  }
  return out;
}

test("FRED's weekly observations parse oldest first; '.' is skipped; a reading out of bounds turns the series away", () => {
  const b = PETROLEUM_FRED[0];
  const pts = parseFredWeekly({ observations: [{ date: "2026-12-11", value: "430100" }, { date: "2026-12-04", value: "." }, { date: "2026-11-27", value: "431000" }] }, b)!;
  assert.deepEqual(pts.map((p) => p.date), ["2026-11-27", "2026-12-11"]);
  assert.equal(parseFredWeekly({ observations: [{ date: "2026-12-11", value: "4301000" }] }, b), null, "ten times too big: not kept");
  assert.equal(parseFredWeekly({ error_code: 400 }, b), null);
  assert.equal(parseFredWeekly(null, b), null);
  assert.match(fredObservationsUrl("WCESTUS1", NOW), /series_id=WCESTUS1&file_type=json&observation_start=2020-1[12]-\d\d&sort_order=asc$/);
  assert.doesNotMatch(fredObservationsUrl("WCESTUS1", NOW), /api_key/);
});

test("EIA's own copy is current while it holds a week ending within ten days", () => {
  assert.equal(eiaOwnCurrent({ crude: { date: "2026-12-11" } }, NOW), true);
  assert.equal(eiaOwnCurrent({ crude: { date: "2026-12-04" } }, NOW), false);
  assert.equal(eiaOwnCurrent(null, NOW), false);
});

const eiaRefuses = (): [RegExp, (u: string) => Response] => [/www\.eia\.gov/, () => new Response("Access Denied", { status: 403 })];
const fredAnswers = (): [RegExp, (u: string) => Response] => [
  /api\.stlouisfed\.org\/fred\/series\/observations/,
  (u: string) => {
    const id = /series_id=([A-Z0-9_]+)/.exec(u)![1];
    const base = id === "WPULEUS3" ? 90 : id === "WCESTUS1" ? 420_000 : id === "WGTSTUS1" ? 220_000 : 120_000;
    return new Response(JSON.stringify({ observations: weeks((i) => (i === 3 ? "." : base + (i % 5))) }), { status: 200 });
  },
];

test("while EIA's page refuses, the block shows EIA's series through FRED, says so, and never keeps the key", async () => {
  const sql = await memory();
  const ff = fakeFetch([eiaRefuses(), fredAnswers()]);
  const v = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW, env: { FRED_API_KEY: "k-87654321" } });
  assert.equal(v.source, PETROLEUM_FRED_SOURCE);
  assert.deepEqual(Object.keys(v.data!).sort(), ["crude", "distillate", "gasoline", "refinery"], "Cushing has no FRED copy and is left out");
  assert.equal(v.data!.crude!.date, "2026-12-11");
  assert.ok(v.data!.crude!.avg5 != null, "six years give the five-year comparison");
  assert.match(v.note ?? "", /FRED republishes them .* not endorsed or certified/);
  assert.equal(ff.calls.filter((c) => /www\.eia\.gov/.test(c.url)).length, 1, "EIA's refusal is asked once, then paused");
  assert.equal(ff.calls.filter((c) => /stlouisfed/.test(c.url)).length, 4);
  assert.ok(ff.calls.filter((c) => /stlouisfed/.test(c.url)).every((c) => /api_key=k-87654321/.test(c.url)));
  assert.doesNotMatch(JSON.stringify(await (sql as unknown as (s: TemplateStringsArray) => Promise<unknown[]>)`select value from kv`), /k-87654321/);
  // The next view an hour later asks neither host: EIA is paused for a day, FRED's copy is fresh.
  const n = ff.calls.length;
  const again = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW + 3600_000, env: { FRED_API_KEY: "k-87654321" } });
  assert.equal(again.source, PETROLEUM_FRED_SOURCE);
  assert.equal(ff.calls.length, n);
});

test("a current EIA copy is shown as it is and FRED is not asked; with no FRED key, EIA's own note stands", async () => {
  const sql = await memory();
  const leaf = "<tr><td class='B6'>&nbsp;&nbsp;2026-Dec</td><td class='B5'>12/04&nbsp;</td><td class='B3'>431,000</td><td class='B5'>12/11&nbsp;</td><td class='B3'>430,000</td></tr>";
  const ff = fakeFetch([[/www\.eia\.gov/, leaf], fredAnswers()]);
  const v = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW, env: { FRED_API_KEY: "k-87654321" } });
  assert.notEqual(v.source, PETROLEUM_FRED_SOURCE);
  assert.equal(v.data!.crude!.value, 430_000);
  assert.ok(!ff.calls.some((c) => /stlouisfed/.test(c.url)));
  const sql2 = await memory();
  const ff2 = fakeFetch([eiaRefuses(), fredAnswers()]);
  const none = await loadPetroleumBest({ sql: sql2, fetch: ff2.fetch, now: NOW, env: {} });
  assert.notEqual(none.source, PETROLEUM_FRED_SOURCE);
  assert.equal(none.data, null);
  assert.match(none.note ?? "", /turned a request down/);
  assert.ok(!ff2.calls.some((c) => /stlouisfed/.test(c.url)), "no key, no request");
});
