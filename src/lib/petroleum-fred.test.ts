// sources3 (2026-12-20): EIA's weekly petroleum through FRED as the Commodities tab's backup (outside/petroleum-fred.ts,
// commodities.server.ts loadPetroleumBest).
//
//   node --experimental-strip-types --test src/lib/petroleum-fred.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { eiaOwnCurrent, fredObservationsUrl, parseFredWeekly, PETROLEUM_FRED } from "./outside/petroleum-fred.ts";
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

// commodities4 (2026-12-20): loadPetroleumBest no longer asks FRED. FRED carries none of WCESTUS1, WGTSTUS1, WDISTUS1
// or WPULEUS3 (the server's own key answered "missing" for all four), so the backup filled nothing; the tab now reads
// the Macro tab's kept copy of EIA's API instead (petroleum-kept.ts; its tests are in commodities4.test.ts).
test("while EIA's page refuses, FRED is never asked, even with a key", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/www\.eia\.gov/, () => new Response("Access Denied", { status: 403 })]]);
  const v = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.data, null);
  assert.ok(!ff.calls.some((c) => /stlouisfed/.test(c.url)));
});
