// The catalyst size step and its forward record (register 2026-12-07-catalyst-size-forward) against an in-memory
// database; and the catalysts collector's one FDA read (saved fda.gov answer). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { migratedDb } from "./test-pglite.ts";
import { collectCatalystSize, gradeCatalystSize, impliedFor, loadSizeTally, movesFor, SIZE_FORWARD_KEY, SIZE_KEY } from "./catalyst-size.server.ts";
import { collectCatalysts, FDA_ADCOMM_URL, loadCatalystIndex, loadStockCatalysts, MACRO_KEY } from "./catalysts.server.ts";
import type { ForwardRow } from "./catalyst-size.ts";
import { previousSession } from "./nyse-calendar.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const NOW = Date.parse("2026-12-07T23:00:00Z");
const HISTORY = { asOf: "2026-11-29", c: 2, moves: { ABC: ["2026-10-29", [400, 500, 600, 300, 800]] as [string, number[]], DEF: ["2026-11-02", [100, 200]] as [string, number[]] } };

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>) {
  await sql`insert into kv (key, value, at) values ('catalysts-next', ${JSON.stringify({ at: "2026-12-07T20:00:00Z", day: "2026-12-07", recs: { ABC: { e: ["2026-12-08", "a", 1] }, DEF: { e: ["2026-12-15", "b", 0] }, OLD: { e: ["2026-12-01", "b", 0] } }, read: ["ABC", "DEF"], refused: false })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('options-chains', ${JSON.stringify({ ABC: { at: "2026-12-07T19:00:00Z", move: { expiry: "2026-12-18", straddle: 5, spot: 100 } }, DEF: { at: "2026-11-01T19:00:00Z", move: { expiry: "2026-12-18", straddle: 5, spot: 100 } } })}::jsonb, now())`;
  let d = "2026-12-07";
  const days: string[] = [];
  for (let i = 0; i < 22; i++) {
    days.unshift(d);
    d = previousSession(d);
  }
  for (const [i, day] of days.entries()) await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('ABC', ${day}::date, ${i % 2 ? 101 : 99}, 0, 0, 0, false, false, false, false)`;
}

test("the size step: one row per stock with a report ahead; the forward row for the next session's report, written once", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const note = await collectCatalystSize(sql, NOW, { history: HISTORY });
  assert.match(note, /2 stocks with a report ahead, 2 sized; forward: wrote 1 rows for 2026-12-08/);
  const [st] = await sql<{ value: { day: string; rows: Record<string, unknown[]> } }>`select value from kv where key = ${SIZE_KEY}`;
  assert.equal(st.value.day, "2026-12-07");
  const abc = st.value.rows.ABC as [number, number, number, number, string, number, number, string];
  assert.equal(abc[0], 0.05, "median of the 5 stored moves");
  assert.equal(abc[1], 5);
  assert.ok(abc[2] > 0.019 && abc[2] < 0.021, "20-day volatility from the stored closes");
  assert.ok(Math.abs(abc[3] - Math.log(1.05)) < 1e-12, "straddle / spot");
  assert.equal(abc[4], "2026-12-18");
  assert.equal(abc[6], 101, "the last stored close");
  const def = st.value.rows.DEF;
  assert.equal(def[2], null, "no stored closes: no volatility");
  assert.equal(def[3], null, "an options summary older than three days is not used");
  assert.ok(!("OLD" in st.value.rows), "a report already past is left out");
  assert.match(await collectCatalystSize(sql, NOW + 60_000, { history: HISTORY }), /already built/);
  const [fw] = await sql<{ value: { rows: ForwardRow[]; days: string[] } }>`select value from kv where key = ${SIZE_FORWARD_KEY}`;
  assert.deepEqual(fw.value.days, ["2026-12-07"]);
  assert.equal(fw.value.rows.length, 1);
  assert.equal(fw.value.rows[0].symbol, "ABC");
  assert.equal(fw.value.rows[0].confirmed, true);
  assert.equal(fw.value.rows[0].move, undefined, "no outcome at write time");

  // Grading: the close after the report day (2026-12-09) against the close of the session written (2026-12-07).
  assert.match(await gradeCatalystSize(sql, Date.parse("2026-12-08T23:00:00Z")), /nothing due/);
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('ABC', '2026-12-09', 110, 0, 0, 0, false, false, false, false)`;
  assert.match(await gradeCatalystSize(sql, Date.parse("2026-12-09T23:00:00Z")), /graded 1 of 1/);
  const [fw2] = await sql<{ value: { rows: ForwardRow[] } }>`select value from kv where key = ${SIZE_FORWARD_KEY}`;
  assert.ok(Math.abs((fw2.value.rows[0].move as number) - Math.log(110 / 101)) < 1e-12);
  const tally = await loadSizeTally(sql, Date.parse("2026-12-10T12:00:00Z"));
  assert.equal(tally?.graded, 1);
  assert.equal(tally?.status, "running");
  // The graded report joins the stock's history for the next size.
  assert.equal(movesFor("ABC", HISTORY.moves, fw2.value.rows).length, 6);

  // The list pages' index and the stock page carry the size.
  const idx = await loadCatalystIndex(sql, NOW);
  assert.ok(idx.sizes.ABC);
  assert.equal(idx.sizeDay, "2026-12-07");
});

test("implied move: only a fresh summary whose expiry is on or after the session after the report", () => {
  const sum = { at: new Date(NOW - 3600_000).toISOString(), move: { expiry: "2026-12-11", straddle: 4, spot: 80 } };
  assert.ok(Math.abs(impliedFor(sum, "2026-12-10", NOW)!.move - Math.log(1.05)) < 1e-12);
  assert.equal(impliedFor(sum, "2026-12-11", NOW), null, "expires before the reaction session");
  assert.equal(impliedFor({ ...sum, at: "2026-11-01T00:00:00Z" }, "2026-12-10", NOW), null);
  assert.equal(impliedFor(null, "2026-12-10", NOW), null);
});

test("the catalysts collector reads the FDA calendar once a day and keeps meetings ahead; a refusal pauses only fda.gov", async () => {
  const fixture = readFileSync(`${root}data/fixtures/fda-adcomm/calendar-2026-12-07.json`, "utf8");
  const sql = await migratedDb();
  const calls: string[] = [];
  const f = (refuse: boolean) => async (url: string) => {
    calls.push(url);
    if (url === FDA_ADCOMM_URL) return refuse ? new Response("<html>no</html>", { status: 403, headers: { "content-type": "text/html" } }) : new Response(fixture, { status: 200, headers: { "content-type": "application/json" } });
    return new Response("null", { status: 404, headers: { "content-type": "application/json" } });
  };
  await collectCatalysts(sql, { fetch: f(false), now: NOW, gapMs: 0, listed: [], finnhubKey: null });
  assert.equal(calls.filter((u) => u === FDA_ADCOMM_URL).length, 1);
  const [m] = await sql<{ value: { fda: Array<{ date: string; center: string }>; paused: Record<string, string> } }>`select value from kv where key = ${MACRO_KEY}`;
  assert.deepEqual(m.value.fda.map((x) => x.date), ["2027-01-21"]);
  const idx = await loadCatalystIndex(sql, NOW);
  assert.equal(idx.fda.length, 1);
  // A day later fda.gov refuses: paused for the day, yesterday's list kept.
  await collectCatalysts(sql, { fetch: f(true), now: NOW + 86400_000, gapMs: 0, listed: [], finnhubKey: null });
  const [m2] = await sql<{ value: { fda: unknown[]; paused: Record<string, string> } }>`select value from kv where key = ${MACRO_KEY}`;
  assert.equal(m2.value.fda.length, 1);
  assert.ok(m2.value.paused["www.fda.gov"]);
  // A tobacco name's page shows the meeting as a sector date.
  const view = await loadStockCatalysts(sql, "AIIR", Date.parse("2027-01-05T15:00:00Z"), async () => new Response("null", { status: 404, headers: { "content-type": "application/json" } }));
  assert.match(view.sector ?? "", /Tobacco/);
  assert.deepEqual(view.list.filter((c) => c.kind === "fda-adcomm").map((c) => c.date), ["2027-01-21"]);
});
