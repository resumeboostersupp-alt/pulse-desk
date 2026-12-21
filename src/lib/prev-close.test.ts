// pipeline9: a day change is measured from the session before, never from an older close. The three real rows of session
// 2026-12-18 (TK, HL, NWL), the store that settles a missing session, the copies in every-stock and the repair by hand.
//   node --experimental-strip-types --test src/lib/prev-close.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { DAY_QUOTES_KEY, buildDayListing, sparkDayQuotes, type DayQuotes } from "./day-listing.ts";
import { collectQuotes, noteDayQuotes } from "./day-listing.server.ts";
import type { DayQuote } from "./day-listing.ts";
import { barRead, boardRow } from "./explosive-board.ts";
import { parseSpark } from "./live-now.ts";
import { measureOn } from "./symbol-master.ts";
import { addDays, isSession } from "./nyse-calendar.ts";
import { gapOf, prevFrom, prevNoteText, settleGap } from "./prev-close.ts";
import { judgePrev } from "./pipeline9/prev-repair.ts";
import { readMidpoints } from "./pipeline9/midpoints.ts";
import { runPipeline7 } from "./pipeline7/run.server.ts";
import { copyScanCloses, listingRow } from "./universe-wide.server.ts";
import { parseSparkDaily } from "./universe-wide.ts";

aliasImports({ "@/lib/db": DB_STUB });

const DAY = "2026-12-18";
const at = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000;
/** Stored closes_daily rows read on 2026-12-21 (audit1 symbols): 12-15, 12-16, 12-17, 12-18. */
const REAL: Record<string, [number, number, number, number]> = { TK: [12.13, 12.55, 12.96, 13.37], HL: [11.68, 11.36, 11.53, 11.7], NWL: [4.95, 5.17, 5.21, 5.25] };
const SESS = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
/** Yahoo's answer shape with the 12-17 close left out: a null in its place, or no bar at all. */
const answer = (how: "null" | "absent", symbols = Object.keys(REAL)) => ({ spark: { result: symbols.map((s) => {
  const keep = SESS.map((d, k) => ({ d, c: k === 2 ? null : REAL[s][k] })).filter((x) => how === "null" || x.c != null);
  return { symbol: s, response: [{ meta: { regularMarketTime: Date.parse(`${DAY}T21:00:02Z`) / 1000, regularMarketVolume: 2_000_000 }, timestamp: keep.map((x) => at(x.d)), indicators: { quote: [{ close: keep.map((x) => x.c) }] } }] };
}) } });
type Db = Awaited<ReturnType<typeof migratedDb>>;
const putCloses = async (sql: Db, s: string, rows: ReadonlyArray<[string, number]>, factor = 1) => {
  for (const [d, c] of rows) await sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) values ($1, $2::date, $3, $4, 'yahoo-spark')", [s, d, c, factor]);
};
const quotesOf = async (sql: Db) => (await sql.query<{ value: DayQuotes }>("select value from kv where key = $1", [DAY_QUOTES_KEY]))[0].value;

test("TK, HL and NWL (failing first: prev read 12.55, 11.36 and 5.17 of 12-16): a session missing from the answer is a gap, never an older close", () => {
  for (const how of ["null", "absent"] as const) {
    const q = sparkDayQuotes(answer(how), DAY);
    for (const s of Object.keys(REAL)) {
      assert.equal(q.get(s)![0], REAL[s][3]);
      assert.equal(q.get(s)![1], null, `${s} ${how}`);
      assert.deepEqual(gapOf(q.get(s)![3]), { want: "2026-12-17", had: { day: "2026-12-16", close: REAL[s][1] } });
    }
  }
});

test("a complete answer, a Monday, a holiday and a first session read as before, with no note", () => {
  assert.deepEqual(prevFrom("2026-12-21", { day: "2026-12-18", close: 5 }), { prev: 5, note: null });
  assert.deepEqual(prevFrom("2026-11-27", { day: "2026-11-25", close: 5 }), { prev: 5, note: null }, "Thanksgiving is no session");
  assert.deepEqual(prevFrom(DAY, null), { prev: null, note: null });
  assert.equal(prevFrom("2026-12-21", { day: "2026-12-17", close: 5 }).prev, null, "Friday is missing");
});

test("a gap is settled only from a store on the same share basis, the first store first, and the words name the store", () => {
  const gap = { want: "2026-12-17", had: { day: "2026-12-16", close: 12.55 } };
  const closes = new Map([["2026-12-16", 12.55], ["2026-12-17", 12.96]]);
  assert.deepEqual(settleGap(gap, [{ store: "closes_daily", closes }]), { prev: 12.96, note: "closes_daily:2026-12-17" });
  assert.deepEqual(settleGap(gap, [{ store: "closes_daily", closes: new Map() }, { store: "universe_bars", closes }]), { prev: 12.96, note: "universe_bars:2026-12-17" });
  assert.deepEqual(settleGap(gap, [{ store: "closes_daily", closes: new Map([["2026-12-16", 25.1], ["2026-12-17", 25.92]]) }]), { prev: null, note: "basis:2026-12-17" }, "a 2-for-1 split between the two reads");
  assert.deepEqual(settleGap(gap, [{ store: "closes_daily", closes: new Map([["2026-12-17", 12.96]]) }]), { prev: null, note: "none:2026-12-17" }, "nothing to check the basis on");
  assert.match(prevNoteText("closes_daily:2026-12-17")!, /2026-12-17 close in the site's stored daily closes/);
  assert.match(prevNoteText("none:2026-12-17")!, /^No day change: .*2026-12-17, the session before/);
  assert.equal(prevNoteText(null), null);
  assert.equal(prevNoteText(undefined), null);
});

test("on the database: the scans' quotes take the stored close and name it; every stock's copy and the listing follow; no store, no change shown", async () => {
  const sql = await migratedDb();
  for (const s of ["TK", "HL"]) await putCloses(sql, s, SESS.map((d, k) => [d, REAL[s][k]]));
  const got = new Map<string, DayQuote>();
  collectQuotes(got, answer("null"), DAY);
  await noteDayQuotes(sql, DAY, got, "t1");
  const q = await quotesOf(sql);
  assert.deepEqual(q.rows, { TK: [13.37, 12.96, 2_000_000, "closes_daily:2026-12-17"], HL: [11.7, 11.53, 2_000_000, "closes_daily:2026-12-17"], NWL: [5.25, null, 2_000_000, "none:2026-12-17"] });
  const names = new Map(Object.keys(REAL).map((s) => [s, { name: s, kind: "s", etf: false }]));
  const l = buildDayListing(q, names, new Map());
  assert.ok(Math.abs(l.get("TK")!.chg! - (13.37 / 12.96 - 1)) < 1e-12);
  assert.match(l.get("TK")!.chgNote!, /stored daily closes/);
  assert.equal(l.get("NWL")!.chg, null);
  assert.match(l.get("NWL")!.chgNote!, /^No day change/);
  for (const s of Object.keys(REAL)) await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo) values ($1, $1, $1, 'XNYS', 'listed', $1)", [s]);
  assert.equal(await copyScanCloses(sql), 3);
  assert.equal(await copyScanCloses(sql), 0, "the same rows are not written twice");
  const now = Date.parse("2026-12-19T02:00:00Z");
  const tk = (await listingRow(sql, "TK", now))!;
  assert.ok(Math.abs(tk.change! - (13.37 / 12.96 - 1)) < 1e-12);
  assert.match(tk.fresh, /Close of 2026-12-18 .* Day change measured from the 2026-12-17 close/);
  const nwl = (await listingRow(sql, "NWL", now))!;
  assert.equal(nwl.change, null);
  assert.match(nwl.changeNote!, /No day change/);
});

test("the every-stock read: a US listing's gap is named; outside the US a blank day in between leaves the change out, a holiday does not", () => {
  const row = (symbol: string, days: string[], close: Array<number | null>) => ({ symbol, response: [{ timestamp: days.map(at), indicators: { quote: [{ close }] } }] });
  const got = parseSparkDaily({ spark: { result: [
    row("TK", SESS.slice(1), [12.55, null, 13.37]), row("TCEHY", SESS.slice(2), [44, 44.77]),
    row("SAP.DE", SESS.slice(1), [210, null, 212]), row("SHEL.L", ["2026-12-16", "2026-12-18"], [27, 28]),
  ] } }, Date.parse("2026-12-19T00:00:00Z"));
  assert.equal(got.get("TK")!.prev, null);
  assert.deepEqual(gapOf(got.get("TK")!.note), { want: "2026-12-17", had: { day: "2026-12-16", close: 12.55 } });
  assert.deepEqual(got.get("TCEHY"), { close: 44.77, prev: 44, day: DAY });
  assert.deepEqual(got.get("SAP.DE"), { close: 212, prev: null, day: DAY, note: "outside:2026-12-17" });
  assert.equal(got.get("SHEL.L")!.prev, 27);
});

const RUN: string[] = [];
for (let d = DAY; RUN.length < 90; d = addDays(d, -1)) if (isSession(d)) RUN.unshift(d);

test("the wider scan and the sector strip count sessions, not bars", () => {
  const closes = RUN.map((_, k) => 10 + (k % 4) * 0.05);
  assert.ok(measureOn(closes, RUN, DAY));
  const cut = (xs: readonly unknown[]) => xs.filter((_, k) => k !== RUN.length - 2);
  assert.equal(measureOn(cut(closes) as number[], cut(RUN) as string[], DAY), null, "the session before is missing: no two-session move");
  const spark = (close: Array<number | null>) => parseSpark({ spark: { result: [{ symbol: "XLE", response: [{ timestamp: RUN.slice(-7).map(at), indicators: { quote: [{ close }] } }] }] } }).get("XLE")!;
  assert.ok(Math.abs(spark([1, 2, 3, 4, 5, 6, 9]).today! - 0.5) < 1e-12);
  assert.ok(Math.abs(spark([1, 2, 3, 4, 5, 6, 9]).five! - 3.5) < 1e-12);
  assert.equal(spark([1, 2, 3, 4, 5, null, 9]).today, null);
});

test("the board's chart: with the session before missing its day change and gap are empty and the listing's change is shown", () => {
  const bars = (days: string[]) => ({ days, open: days.map(() => 10.6), high: days.map(() => 11), low: days.map(() => 9), close: days.map((_, k) => (k === days.length - 1 ? 11 : 10)), volume: days.map(() => 1e6) });
  const whole = barRead("TK", "Teekay", bars(RUN), DAY, null)!;
  assert.ok(Math.abs(whole.chg! - 0.1) < 1e-12 && Math.abs(whole.gap! - 0.06) < 1e-12);
  const short = barRead("TK", "Teekay", bars(RUN.filter((d) => d !== "2026-12-17")), DAY, null)!;
  assert.deepEqual([short.chg, short.gap], [null, null]);
  const listing = { s: "TK", price: 11, chg: 0.03, vol: 1e6, cap: null, sec: "", ind: "", name: "Teekay", chgNote: "from the store" };
  const input = { s: "TK", name: "Teekay", sec: "", ind: "", listing, band: "10-50" as never, day: DAY, storedRvol: null, dtc: null, siDate: null, siChange: null, regSho: null, earningsDate: null, options: null, media: null, health: null };
  assert.deepEqual([boardRow({ ...input, bar: short }).chg, boardRow({ ...input, bar: short }).chgNote], [0.03, "from the store"]);
  assert.equal(boardRow({ ...input, bar: whole }).chgNote, undefined);
});

test("the repair calls a row wrong only on proof, and leaves the rest", () => {
  const closes = new Map(SESS.map((d, k) => [d, REAL.TK[k]]));
  const row = (prev: number) => ({ symbol: "TK", day: DAY, close: 13.37, prev });
  assert.deepEqual(judgePrev(row(12.55), [{ store: "closes_daily", closes }]), { is: "wrong", want: "2026-12-17", prev: 12.96, from: "2026-12-16", store: "closes_daily" });
  assert.deepEqual(judgePrev(row(12.96), [{ store: "closes_daily", closes }]), { is: "right" });
  assert.equal(judgePrev(row(12.7), [{ store: "closes_daily", closes }]).is, "apart");
  assert.deepEqual(judgePrev(row(12.55), [{ store: "closes_daily", closes: new Map([["2026-12-16", 12.55]]) }]), { is: "unchecked", older: true });
  assert.deepEqual(judgePrev(row(12.55), [{ store: "closes_daily", closes: new Map() }]), { is: "unchecked", older: false });
});

test("on the database: the dry run lists the three rows and writes nothing; apply=1 puts both stores right, once", async () => {
  const sql = await migratedDb();
  for (const s of Object.keys(REAL)) {
    await putCloses(sql, s, SESS.map((d, k) => [d, REAL[s][k]]));
    await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ($1, $1, $1, 'XNYS', 'listed', $1, $2, $3, $4::date, 'yahoo-scan')", [s, REAL[s][3], REAL[s][1], DAY]);
  }
  await putCloses(sql, "KO", SESS.map((d, k) => [d, 70 + k]));
  const rows = { ...Object.fromEntries(Object.keys(REAL).map((s) => [s, [REAL[s][3], REAL[s][1], 1000]])), KO: [73, 72, 1000], ZED: [5, 4, null] };
  await sql.query("insert into kv (key, value, at) values ('day-quotes', $1::jsonb, now())", [JSON.stringify({ day: DAY, at: "t0", rows })]);
  await sql.query("insert into kv (key, value, at) values ('pipeline7-scan-repair', $1::jsonb, now()), ('explosive-board-listing', $2::jsonb, now())", [
    JSON.stringify({ changes: [{ symbol: "TK", day: DAY, why: "measured by NYSE session", old: { ret1: 13.37 / 12.55 - 1 }, now: { ret1: 13.37 / 12.96 - 1 } }] }), JSON.stringify({ day: DAY, rows: { TK: [13.37, 13.37 / 12.55 - 1, 1] } })]);
  const now = () => Date.parse("2026-12-21T16:05:00Z");
  type R = { dayQuotes: { rows: number; right: number; wrong: number; unchecked: number; fixes: Array<{ symbol: string; prev: number; now: number }> }; everyStock: { wrong: number }; wrote: { dayQuotes: number; everyStock: number }; alsoShown: { boardListing: unknown[]; scanBefore: Array<{ symbol: string; ret1_first: number }> } };
  const run = async (q: string, t = now) => (await runPipeline7(sql, new URLSearchParams(q), t)) as R;
  const dry = await run("step=prev-close");
  assert.deepEqual([dry.dayQuotes.rows, dry.dayQuotes.right, dry.dayQuotes.wrong, dry.dayQuotes.unchecked], [5, 1, 3, 1]);
  assert.deepEqual(dry.dayQuotes.fixes.map((f) => [f.symbol, f.prev, f.now]).sort(), [["HL", 11.36, 11.53], ["NWL", 5.17, 5.21], ["TK", 12.55, 12.96]]);
  assert.deepEqual(dry.wrote, { dayQuotes: 0, everyStock: 0 });
  assert.equal(dry.everyStock.wrong, 3);
  assert.equal(dry.alsoShown.boardListing.length, 1);
  assert.deepEqual(dry.alsoShown.scanBefore.map((x) => [x.symbol, Number(x.ret1_first)]), [["TK", 13.37 / 12.55 - 1]]);
  assert.equal((await quotesOf(sql)).rows.TK[1], 12.55);
  const shut = (await run("step=prev-close&apply=1", () => Date.parse("2026-12-21T16:15:00Z"))) as unknown as { error?: string };
  assert.match(shut.error!, /minutes 00-09/);
  const done = await run("step=prev-close&apply=1");
  assert.equal(done.wrote.dayQuotes, 3);
  assert.deepEqual((await quotesOf(sql)).rows.TK, [13.37, 12.96, 1000, "closes_daily:2026-12-17"]);
  assert.deepEqual((await quotesOf(sql)).rows.KO, [73, 72, 1000]);
  assert.equal(done.wrote.everyStock, 3);
  const [u] = await sql.query<{ prev_close: number; prev_note: string }>("select prev_close, prev_note from universe_names where symbol = 'TK'");
  assert.deepEqual([Number(u.prev_close), u.prev_note], [12.96, "closes_daily:2026-12-17"]);
  const again = await run("step=prev-close");
  assert.deepEqual([again.dayQuotes.right, again.dayQuotes.wrong], [4, 0]);
});

test("halfway closes: counted against the cents beside them and Marketstack's bar, on sessions of the database's own clock", async () => {
  const sql = await migratedDb();
  const [{ today }] = await sql.query<{ today: string }>("select current_date::text as today");
  const days: string[] = [];
  for (let d = addDays(today, -1); days.length < 10; d = addDays(d, -1)) if (isSession(d)) days.unshift(d);
  // A up 2% a day; the 5th close exactly halfway, on a stock whose bar agrees. B's 5th close is one cent off halfway.
  const series = (mid: number) => days.map((_, k) => (k < 4 ? 10 : k === 4 ? mid : 10.4));
  await putCloses(sql, "AAA", days.map((d, k) => [d, series(10.2)[k]]));
  await putCloses(sql, "BBB", days.map((d, k) => [d, series(10.21)[k]]));
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ('AAA', 'AAA', 1)", []);
  await sql.query("insert into marketstack_eod (symbol, day, close) values ('AAA', $1::date, 10.2)", [days[4]]);
  const r = (await readMidpoints(sql, { minStocks: 0 })) as { all: Record<string, number>; byDay: Record<string, { halfway: number }>; barApart: string[] };
  assert.deepEqual([r.all.halfway, r.all.byChance, r.all.bar, r.all.barSame], [1, 0.2, 1, 1]);
  assert.equal(r.byDay[days[4]].halfway, 1);
  assert.deepEqual(r.barApart, []);
});
