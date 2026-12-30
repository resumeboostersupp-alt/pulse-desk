// Small-company deals, the forward test's store parts end to end against an in-memory Postgres (PGlite) with every
// migration (smalldeals-4). No request anywhere: SYNTHETIC deals, closes and lists (made-up symbols).
//   node --experimental-strip-types --test src/lib/smalldeals/forward.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { sessionsAfter, VERDICT_KEY } from "./forward.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const F = await import("./forward.server.ts");
const R = await import("./reader.server.ts");
const V = await import("./view.server.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}
const { sql, skipped } = await memoryDb();
const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

async function addDeal(accession: string, symbol: string, cls: string, acceptedAt: string, priorClose = 1.2, confidence = "firm") {
  await sql`insert into small_deals (accession, symbol, cik, form, filed, accepted_at, items, cls, confidence, prior_close, benchmark, rules)
    values (${accession}, ${symbol}, '1', '8-K', ${acceptedAt.slice(0, 10)}::date, ${acceptedAt}::timestamptz, '1.01,3.02', ${cls}, ${confidence}, ${priorClose}, 'IWM', 'smalldeals-rules-1')`;
}

test("the migrations load, 0128 included", () => {
  assert.ok(!skipped.includes("0128_small_deal_entries.sql"), `skipped: ${skipped.join(", ")}`);
});

// Tuesday 2026-12-15, 23:00Z (18:00 New York): that session's closes are final.
const DAY1 = "2026-12-15";
const NOW1 = Date.parse("2026-12-15T23:00:00Z");

test("entries: written once the entry session's close is stored; before-start and outside-band rows say why; nothing rewritten", async () => {
  await addDeal("0000000001-26-000100", "ACME", "strategic", "2026-12-15T15:00:00Z"); // 10:00 New York: enters at that day's close
  await addDeal("0000000001-26-000101", "BETA", "financing", "2026-12-15T22:00:00Z"); // after the close: enters 12-16
  // earn3: noon in New York, its column mended. The record goes on by the late reading it was registered with: 17:00.
  await sql`update small_deals set accepted_raw = '2026-12-15T17:00:00.000Z', accepted_at = '2026-12-15T17:00:00Z' where accession = '0000000001-26-000101'`;
  await addDeal("0000000001-26-000099", "OLDY", "financing", "2026-12-14T15:00:00Z"); // before the test began
  await addDeal("0000000001-26-000102", "PRCY", "financing", "2026-12-15T15:00:00Z", 6.1); // outside the band
  await kv("under10-wide-view", { day: DAY1, rows: [{ s: "ACME", p: 1.3, dv: 400_000, sec: "" }, { s: "BETA", p: 0.8, dv: 100_000, sec: "" }, { s: "OLDY", p: 2, sec: "" }, { s: "PRCY", p: 6, sec: "" }] });
  await sql`insert into closes_daily (symbol, day, close) values ('IWM', ${DAY1}::date, 230)`;
  const note = await F.writeEntries(sql, NOW1);
  assert.match(note, /3 written \(1 entered\), 1 waiting/);
  const rows = await sql<{ accession: string; status: string; arm: string | null; entry_day: string; entry_close: number | null; entry_source: string | null; bench_close: number | null; dollar_volume: number | null }>`
    select accession, status, arm, entry_day::text as entry_day, entry_close, entry_source, bench_close, dollar_volume from small_deal_entries order by accession`;
  assert.deepEqual(rows.map((r) => [r.accession.slice(-3), r.status, r.arm]), [["099", "before-start", "F"], ["100", "entered", "S-possible"], ["102", "out-of-band", "F"]]);
  const acme = rows.find((r) => r.accession.endsWith("100"))!;
  assert.deepEqual([acme.entry_day, acme.entry_close, acme.entry_source, acme.bench_close, acme.dollar_volume], [DAY1, 1.3, "under10-wide", 230, 400_000]);
  // A second call writes nothing new and rewrites nothing.
  await sql`update small_deal_entries set entry_close = entry_close where false`;
  assert.match(await F.writeEntries(sql, NOW1 + 60_000), /nothing new \(1 waiting/);
});

test("earn4 draft: off, the second record writes nothing; begun, it enters the noon deal that same day, and the first record is as it was", async () => {
  const before = await sql`select * from small_deal_entries order by accession`;
  assert.equal(F.RIGHT.from, null, "a draft: not begun");
  assert.equal(await F.writeEntries(sql, NOW1, F.RIGHT), "");
  const begun = { ...F.RIGHT, from: "2026-12-15T05:00:00Z" };
  assert.match(await F.writeEntries(sql, NOW1, begun), /4 written \(2 entered\), 0 waiting/);
  const rows = await sql<{ a: string; day: string; status: string }>`select right(accession, 3) as a, entry_day::text as day, status from small_deal_entries_right order by accession`;
  assert.deepEqual(rows.find((r) => r.a === "101"), { a: "101", day: DAY1, status: "entered" });
  assert.match(await F.writeEntries(sql, NOW1 + 60_000, begun), /nothing new/);
  assert.deepEqual(await sql`select * from small_deal_entries order by accession`, before);
  await sql`delete from small_deal_entries_right`;
});

test("prices: the step writes entries first, keeps pricing open entries, and prices a stock off the wide list from universe_names", async () => {
  const day2 = "2026-12-16";
  await kv("under10-wide-view", { day: day2, rows: [{ s: "ACME", p: 1.35, dv: 300_000, sec: "" }, { s: "BETA", p: 0.82, dv: 120_000, sec: "" }] });
  await sql`insert into closes_daily (symbol, day, close) values ('IWM', ${day2}::date, 231)`;
  const now2 = Date.parse("2026-12-16T23:00:00Z");
  const note = await R.runSmallDealPrices(sql, { now: now2 });
  assert.match(note, /forward entries: 1 written \(1 entered\)/, note);
  assert.match(note, /new closes for 2026-12-16/);
  // ACME rises past $10 and leaves the wide list: universe_names still prices it.
  const day3 = "2026-12-17";
  await kv("under10-wide-view", { day: day3, rows: [{ s: "BETA", p: 0.81, sec: "" }] });
  await sql`insert into universe_names (symbol, ms_symbol, venue, price, price_day, price_source) values ('ACME', 'ACME', 'NASDAQ', 11.5, ${day3}::date, 'yahoo')`;
  await sql`insert into closes_daily (symbol, day, close) values ('IWM', ${day3}::date, 232)`;
  const note3 = await R.runSmallDealPrices(sql, { now: Date.parse("2026-12-17T23:00:00Z") });
  assert.match(note3, /4 deal stocks, 1 funds of 12; 1 priced off the wide list, 2 with no close/, note3);
  const [p] = await sql<{ close: number; source: string }>`select close, source from small_deal_prices where symbol = 'ACME' and day = ${day3}::date`;
  assert.deepEqual([p.close, p.source], [11.5, "universe_names"]);
});

test("the tab's read carries counts only; the judge waits for the register's point and then writes once", async () => {
  const load = await F.loadForward(sql, Date.parse("2026-12-17T23:00:00Z"));
  assert.deepEqual(load.progress.entered, { S: 0, F: 1, "S-possible": 1 });
  assert.equal(load.verdict, null);
  assert.ok(!/excess|stock"/.test(JSON.stringify(load.progress)), "no return in the progress");
  const d = await V.loadDeals(sql);
  assert.ok(d.forward && d.forward.progress.entered.F === 1, "the tab's load carries the forward counts");
  const j = await F.judgeForward(sql, Date.parse("2026-12-17T23:00:00Z"));
  assert.deepEqual([j.judged, /not yet: at 120 sessions 0 strategic and 0 financing/.test(j.note)], [false, true], j.note);
  // On the deadline it is judged once (too few to tell here), and a second call does not rewrite it.
  const late = Date.parse("2027-12-31T23:00:00Z");
  const first = await F.judgeForward(sql, late);
  assert.equal(first.judged, true, first.note);
  assert.match(first.note, /too few to tell/);
  await sql`update kv set value = jsonb_set(value, '{note}', '"kept"'::jsonb) where key = ${VERDICT_KEY}`;
  const again = await F.judgeForward(sql, late + 86_400_000);
  assert.equal(again.judged, false);
  const [kept] = await sql<{ value: { note: string } }>`select value from kv where key = ${VERDICT_KEY}`;
  assert.equal(kept.value.note, "kept", "the stored verdict is never rewritten");
  await sql`delete from kv where key = ${VERDICT_KEY}`;
});

test("the company block: a band company with no deal says why; one outside the band gets nothing", async () => {
  await kv("under10-wide-view", { day: "2026-12-17", rows: [{ s: "NODL", p: 0.5, sec: "" }, { s: "BIGG", p: 8, sec: "" }] });
  await kv("sec-tickers", { at: Date.now(), map: { NODL: "777" } });
  await sql`insert into small_deal_checks (accession, cik, form, filed, why) values ('0000000777-26-000001', '777', '8-K', '2026-11-03', 'no deal words'), ('0000000777-26-000002', '777', '8-K', '2026-08-10', 'no deal words')`;
  const nodl = await V.loadCompanyDeals(sql, "NODL");
  assert.deepEqual(nodl.rows, []);
  assert.match(nodl.empty ?? "", /checked 2 of its filings back to 2026-08-10/);
  assert.deepEqual(await V.loadCompanyDeals(sql, "BIGG"), { rows: [], empty: null });
  const acme = await V.loadCompanyDeals(sql, "ACME");
  assert.equal(acme.rows.length, 1);
  assert.equal(acme.empty, null);
  assert.equal(sessionsAfter("2026-12-15", 1), "2026-12-16");
});
