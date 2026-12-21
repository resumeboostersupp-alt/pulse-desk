// pipeline10 b: which payments a dividend list is said to lack, on the stored lists of 17 payers read on 2026-12-21
// (data/fixtures/pipeline10/dividends.json: Yahoo's last 14 payments and Marketstack's last 12), and the "Screen
// everything" copy that outlived a repair. No outside host.
//   node --experimental-strip-types --test src/lib/pipeline10/pipeline10-b.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { previousSession } from "../nyse-calendar.ts";
import { rhythm, trapText, withMissing, type DivRow } from "../dividends.ts";
import { missingPayments, offRhythm } from "../pipeline9/dividend-lists.ts";

aliasImports({ "@/lib/db": DB_STUB });
const LISTS = JSON.parse(readFileSync(new URL("../../../data/fixtures/pipeline10/dividends.json", import.meta.url), "utf8")) as Record<string, { ours: Array<[string, number]>; theirs: Array<[string, number]> }>;
// The day each list was read is not in the file: 12-18, or 12-10 for the payers whose mid-December payment was still to come.
const missingOf = (s: string, asOf = "2026-12-18") => {
  const list = (x: Array<[string, number]>) => x.map(([day, amount]) => ({ day, amount }));
  const ours = list(LISTS[s].ours);
  return missingPayments(ours, list(LISTS[s].theirs), asOf, rhythm(ours));
};

test("a missing payment is named when its amount and its day are the payer's own", () => {
  const want: Record<string, string[]> = { ACN: ["2026-01-13"], CBU: ["2026-12-15"], HRI: ["2026-12-14"], GTN: ["2026-12-15"], SCCO: ["2026-11-03"], GFL: ["2026-01-13"] };
  for (const [s, days] of Object.entries(want)) assert.deepEqual(missingOf(s), { days }, s);
});

test("a preferred share's dividend, a spin-off or a one-off beside a full list is not (failing first: all nine were flagged)", () => {
  for (const s of ["ETR", "AIZ", "BYD", "CMS", "F", "APO", "CIM", "HON", "NRP"]) assert.equal(missingOf(s, s === "NRP" ? undefined : "2026-12-10"), null, s);
});

test("a payer whose whole list is short gets its own flag and sentence", () => {
  assert.deepEqual(missingOf("HMC"), { days: ["2026-03-30", "2026-09-30"], short: { ours: 0, both: 2 } });
  assert.equal(missingOf("GAIN")!.short!.ours, 1);
  const row = { lastDay: "2025-03-28", traps: ["late", "cut"] } as unknown as DivRow;
  const got = withMissing(row, missingOf("HMC"));
  assert.deepEqual(got.traps, ["short-list", "cut"], "the dividend was not stopped");
  assert.match(trapText("short-list", got), /^Yahoo's list holds none of about 2 payments of the last twelve months; Marketstack's stored list holds the rest\./);
  assert.equal(withMissing(row, null), row);
});

test("the rhythm: a slot between two payments or after the newest, never beside one", () => {
  const q = ["2026-02-09", "2026-05-01", "2026-08-13"];
  assert.equal(offRhythm(q, 91, "2026-06-30"), null, "ETR: between two regular quarterly days");
  assert.ok(offRhythm(q, 91, "2026-11-13")! < 0.05);
  assert.equal(offRhythm(q, 91, "2026-08-30"), null);
  assert.ok(offRhythm(["2026-02-09", "2026-08-13"], 91, "2026-05-05") != null);
  assert.equal(offRhythm(q, null, "2026-11-13"), null);
  assert.equal(offRhythm([], 91, "2026-11-13"), null);
});

test("Screen everything: a scan row measured again is shown at the next build, and a copy of the old rule is dropped (failing first: +5.76% stayed)", async () => {
  const { historyFields, HISTORY_KEY } = await import("../screen-all.server.ts");
  const { runPipeline7 } = await import("../pipeline7/run.server.ts");
  const sql = await migratedDb();
  const DAY = "2026-12-18";
  // VSH's own closes from 11-30 (stored rows); 11-18 and 11-19 from the two figures; the rest level.
  const real: Record<string, number> = { "2026-12-18": 26.64, "2026-12-17": 26.45, "2026-12-16": 24.38, "2026-12-15": 22.65, "2026-12-14": 22.77, "2026-12-11": 23.52, "2026-12-10": 23.17, "2026-12-09": 24.77, "2026-12-08": 23.7, "2026-12-07": 23.39, "2026-12-04": 24.68, "2026-12-03": 26.07, "2026-12-02": 25.27, "2026-12-01": 26.87, "2026-11-30": 25.18, "2026-11-27": 23.97, "2026-11-19": 25.05, "2026-11-18": 25.19 };
  const days = [DAY];
  while (days.length < 90) days.unshift(previousSession(days[0]));
  for (const s of ["VSH", "AAA", "BBB"]) await sql.query("insert into closes_daily (symbol, day, close, source) select $1, t.d::date, t.c, 'yahoo-spark' from unnest($2::text[], $3::float8[]) as t(d, c)", [s, days, days.map((d, k) => real[d] ?? 24 + (k % 3) * 0.1)]);
  await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('VSH', $1::date, 26.64, 0.00718, 0.1327, 0.05756, null, false, false, false, false)", [DAY]);
  const now = Date.parse("2026-12-21T12:35:00Z");
  const shown = async () => Math.round((await historyFields(sql, now)).rows.VSH.ret20! * 1e4) / 1e4;
  assert.equal(await shown(), 0.0576);
  const run = (await runPipeline7(sql, new URLSearchParams("step=remeasure&apply=1"), () => now)) as { remeasure: { written: number } };
  assert.equal(run.remeasure.written, 1);
  assert.equal(await shown(), 0.0635);
  await sql.query("update kv set value = (value - 'rule') || '{\"rows\":{\"VSH\":{\"ret20\":0.05756}}}'::jsonb where key = $1", [HISTORY_KEY]);
  assert.equal(await shown(), 0.0635, "a copy from before this change is worked out again once");
});
