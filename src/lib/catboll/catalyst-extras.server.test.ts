// catboll: the catalyst rows' stores against an in-memory database (options move from the stored summary, run-up from
// stored closes, the verdict) and the earnings date check. No network.
//   node --experimental-strip-types --test src/lib/catboll/catalyst-extras.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { catalystExtras, collectEarningsCheck, EARNINGS_CHECK_KEY } = await import("./catalyst-extras.server.ts");

const NOW = Date.parse("2026-12-19T15:00:00Z");
const row = (symbol: string, date: string, kind = "earnings") => ({ date, sessionsAway: 3, symbol, name: symbol, kind, title: "", confidence: "estimated", source: "t", url: null, price: 100, sector: "Technology", capM: 1000, history: { short: "", long: "", share: null, n: 0, interval: null, tested: "untested" }, setup: null, setupNote: "", readings: [{ key: "drift", label: "Run-up 5 sessions", on: true, value: "+12%", tested: false, note: "" }] }) as never;

test("each row: days until, the stored options move to the first expiry after the event, the run-up since 10 sessions before, NOT A BUY", async () => {
  const sql = await migratedDb();
  const at = new Date(NOW - 3600_000).toISOString();
  await sql`insert into kv (key, value, at) values ('options-chains', ${JSON.stringify({ AAA: { symbol: "AAA", at, asOf: null, spot: 100, calls: 1, puts: 1, contracts: 2, largest: [], move: { expiry: "2027-01-15", strike: 100, straddle: 9, move: 0.09, spot: 100 }, source: "cboe" }, OLD: { symbol: "OLD", at: "2026-12-01T00:00:00Z", spot: 100, calls: 1, puts: 1, contracts: 2, largest: [], move: { expiry: "2027-01-15", strike: 100, straddle: 9, move: 0.09, spot: 100 } } })}::jsonb, now())`;
  await sql`insert into closes_daily (symbol, day, close, adj_factor) values ('AAA', '2026-12-04', 100, 1), ('AAA', '2026-12-18', 112, 1), ('OLD', '2026-12-18', 50, 1)`;
  const rows = [row("AAA", "2026-12-18"), row("OLD", "2026-12-23")] as Array<Record<string, unknown>>;
  // AAA's event 2026-12-18 is "today" in the store's terms here only for the run-up window; the expiry 2027-01-15 is after it.
  const got = await catalystExtras(sql, rows as never, "2026-12-19", "2026-12-18", NOW);
  assert.equal(got.withOptions, 1, "a summary older than 3 days is not used");
  const a = rows[0] as { opt: { move: number; expiry: string } | null; runUp: { from: string; change: number }; v: number; why: string; daysUntil: number };
  assert.ok(Math.abs(a.opt!.move - 0.09) < 1e-12);
  assert.equal(a.opt!.expiry, "2027-01-15");
  assert.equal(a.runUp.from, "2026-12-04");
  assert.ok(Math.abs(a.runUp.change - 0.12) < 1e-12);
  assert.equal(a.v, -6);
  assert.match(a.why, /run-up before the event: not tested yet/);
  assert.equal(a.daysUntil, -1);
  assert.equal((rows[1] as { opt: unknown }).opt, null);
});

test("the earnings date check: stored dates from the forward record against the results filings seen", async () => {
  const sql = await migratedDb();
  assert.match(await collectEarningsCheck(sql, NOW), /nothing past yet/);
  const ins = (sym: string, slot: string) => sql`insert into estimates (kind, subject, slot, due_at, detail) values ('c5-cal', ${sym}, ${slot}, now(), '{}'::jsonb)`;
  await ins("AAA", "2026-12-15:2026-12-16:earnings");
  await ins("BBB", "2026-12-15:2026-12-16:earnings");
  await ins("CCC", "2026-12-15:2026-12-16:earnings");
  await ins("AAA", "2026-12-15:2026-12-30:earnings"); // not past yet: left out
  for (const [id, cik, sym] of [["s1", "1", "AAA"], ["s2", "2", "BBB"], ["s3", "3", "CCC"]]) {
    await sql`insert into securities (security_id, kind, cik, first_seen, last_seen) values (${id}, 's', ${cik}, '2020-01-01', '2026-12-19')`;
    await sql`insert into security_ids (security_id, scheme, value, valid_from) values (${id}, 'yahoo', ${sym}, '2020-01-01')`;
  }
  await sql`insert into sec_filings (cik, accession, form, filed, items) values ('1', 'a1', '8-K', '2026-12-16', '2.02,9.01'), ('2', 'a2', '8-K', '2026-12-29', '2.02')`;
  const note = await collectEarningsCheck(sql, NOW);
  assert.match(note, /1 of 2 stored dates matched/);
  const [k] = await sql<{ value: { checked: number; onDate: number; moved: number; unseen: number } }>`select value from kv where key = ${EARNINGS_CHECK_KEY}`;
  assert.deepEqual([k.value.checked, k.value.onDate, k.value.moved, k.value.unseen], [3, 1, 1, 1]);
});
