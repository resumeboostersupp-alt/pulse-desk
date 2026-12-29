// value1: the Undervalued list built from the store, against an in-memory database with every migration applied. No
// host is asked: the step reads kv rows, dividend_profiles and the context tables only.
//
//   node --experimental-strip-types --test src/lib/value/view.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { cleanQuery } from "./view.ts";

aliasImports();
/** Made-up share counts under real symbols: the exchange list's own counts are left out (audit31/share-count.test.ts tests them). */
const noCounts = async () => new Map();
const { buildValueView, collectValueView, loadValueFor, loadValuePage, VIEW_KEY } = await import("./view.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
const NOW = Date.parse("2026-12-12T03:00:00Z");

/** A kept SEC copy: twelve months to 2026-09-30, net income `ni`, 10M shares, F-score `f`. */
function secCopy(ni: number, f: number | null, opts: { finance?: boolean } = {}) {
  const q = (end: string) => ({ end, operatingIncome: 4e6 });
  void opts;
  return {
    at: NOW - 86_400_000, ok: true, cik: "1",
    data: {
      entity: "X", quarters: [q("2025-12-31"), q("2026-03-31"), q("2026-06-30"), q("2026-09-30")], years: [],
      ttm: { end: "2026-09-30", basis: "four quarters", revenue: 110e6, netIncome: ni, eps: null, operatingCashFlow: 20e6, freeCashFlow: 12e6 },
      shares: { value: 10e6, asOf: "2026-10-30", basis: "cover page" },
      latest: { end: "2026-09-30", cash: 30e6, totalDebt: 50e6, netDebt: 20e6, equity: 80e6, totalAssets: 200e6 },
      filed: "2026-11-05", tags: {},
    },
    value: {
      v: 1, readDay: "2026-12-11", years: [],
      balance: { end: "2026-09-30", currentAssets: 60e6, currentLiabilities: 30e6, totalLiabilities: 100e6, retainedEarnings: 40e6, totalAssets: 200e6 },
      quality: { end: "2026-09-30", fscore: f, accruals: -0.02, interestCover: 6, shareChange12m: 0 },
      dilution3y: null,
    },
  };
}

test("the step builds the list, writes value_rows and the month's record once the closes have settled; the page reads, filters and sorts it", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BBB", "CCC", "DDD", "EEE", "NOSEC"].map((s) => [s, { n: `${s} Corp`, sec: "Industrials" }]));
  const rows: Record<string, [number, number | null, number | null]> = { AAA: [20, 19, 1e6], BBB: [20, 19, 1e6], CCC: [8, 8, 1e6], DDD: [20, 19, 1e6], EEE: [20, 19, 1e6], NOSEC: [5, 5, 1e6], FUND: [100, 99, 1e6] };
  // Closes kept 10 minutes ago: not settled yet.
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 10 * 60_000).toISOString(), rows });
  await keep(sql, "sec-fundamentals:AAA", secCopy(14e6, 7)); // cheapest on earnings, passes
  await keep(sql, "sec-fundamentals:BBB", secCopy(12e6, 2)); // cheap, but F 2: value trap risk
  await keep(sql, "sec-fundamentals:CCC", secCopy(10e6, 6));
  await keep(sql, "sec-fundamentals:DDD", secCopy(8e6, 6));
  await keep(sql, "sec-fundamentals:EEE", secCopy(6e6, 6));
  await keep(sql, "signals1-today", { day: "2026-12-11", all: { AAA: ["buy", 0.5, 2], DDD: ["sell", -0.3, -1] } });
  await sql`insert into insider_trades (accession, seq, symbol, filed, code, shares, price) values ('a1', 1, 'AAA', '2026-12-01', 'P', 1000, 20)`;

  const note = await collectValueView(sql, { now: NOW, listings, counts: noCounts });
  assert.match(note, /^value view: 5 ranked of 6 listed for 2026-12-11/);
  assert.match(note, /record waits for settled closes/);
  const page = await loadValuePage(sql, cleanQuery({}));
  assert.equal(page.total, 5);
  // BUY first: AAA is rank 1 of 5 (top fifth = 1 name), quality passes, reads Buy.
  assert.equal(page.rows[0].s, "AAA");
  assert.equal(page.rows[0].verdict.buy, true);
  assert.equal(page.rows[0].tilt, 5);
  assert.equal(page.rows[0].signalVerdict?.word, "BUY");
  assert.equal(page.rows.find((r) => r.s === "DDD")?.signalVerdict?.code, -1);
  assert.deepEqual(page.rows[0].ctx.insider, { buys: 1, sells: 0, bought: 20_000, sold: 0, last: "2026-12-01" });
  // the trap ranks last whatever its yields
  assert.equal(page.rows[4].s, "BBB");
  assert.equal(page.rows[4].verdict.reason, "value trap risk");
  assert.equal(page.meta?.buys, 1);
  assert.equal((await loadValuePage(sql, cleanQuery({ buy: true }))).total, 1, "the value check");
  assert.equal((await loadValuePage(sql, cleanQuery({ buys: true }))).total, 0, "buys6: a BUY only when the stricter rule names it");
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ price: "u10" }))).rows.map((r) => r.s), ["CCC"]);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ sort: "pe", dir: "asc" }))).rows.map((r) => r.s), ["CCC", "AAA", "BBB", "DDD", "EEE"]); // P/E 8, 14.3, 16.7, 25, 33.3
  // tabs26: the 52-week filter reads the Screener's stored place; a stock with no 52 weeks of closes is in no band.
  for (const [s, place] of [["AAA", 0.05], ["BBB", 0.95], ["CCC", 0.5], ["DDD", null]] as const) {
    await sql`insert into screener_rows (symbol, venue, exchange, kind, band, range52) values (${s}, 'x', 'x', 'stock', 'x', ${place})`;
  }
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ near: "low" }))).rows.map((r) => r.s), ["AAA"]);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ near: "mid" }))).rows.map((r) => r.s), ["CCC"]);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ near: "high", price: "u10" }))).rows.map((r) => r.s), []);
  assert.equal(cleanQuery({ near: "drop" }).near, "");
  const none = await sql`select count(*)::int as n from estimates where kind = 'value1-month'`;
  assert.equal(Number(none[0].n), 0, "no record from unsettled closes");

  // Stock page: a ranked stock and one with no SEC copy.
  const a = await loadValueFor(sql, "aaa");
  assert.equal(a.row?.s, "AAA");
  assert.equal(a.verdict.buy, true);
  const n = await loadValueFor(sql, "NOSEC");
  assert.equal(n.row, null);
  assert.equal(n.why, "no SEC figures kept for this company");
  assert.equal(n.verdict.line, "Not a buy: missing data (no SEC figures kept for this company).");

  // An hour on, the same closes have settled: the step builds again and writes the month's record once.
  const later = NOW + 61 * 60_000;
  assert.match(await collectValueView(sql, { now: later, listings, counts: noCounts }), /record 2026-12 \(5\)/);
  const rec = await sql`select slot, detail from estimates where kind = 'value1-month'`;
  assert.equal(rec.length, 1);
  const d = (typeof rec[0].detail === "string" ? JSON.parse(rec[0].detail) : rec[0].detail) as { registerId: string; top: string[]; names: unknown[][]; horizonDay: string };
  assert.equal(d.registerId, "2026-12-14-value1-value-score-forward");
  assert.deepEqual(d.top, ["AAA"]);
  assert.equal(d.names.length, 5);
  assert.equal(d.horizonDay, "2027-03-16");
  // Kept: nothing new, nothing rewritten.
  assert.match(await collectValueView(sql, { now: later + 60_000, listings, counts: noCounts }), /^value view: kept/);
  await buildValueView(sql, { now: later + 120_000, listings, counts: noCounts });
  assert.equal((await sql`select count(*)::int as n from estimates where kind = 'value1-month'`)[0].n, 1);
  assert.equal((await sql`select count(*)::int as n from value_rows`)[0].n, 5, "one list: older builds deleted");
  const meta = (await sql`select value from kv where key = ${VIEW_KEY}`)[0].value as { reasons: Array<[string, number]>; coverage: { fscore: number } };
  assert.deepEqual(meta.reasons, [["no SEC figures kept for this company", 1]]);
  assert.equal(meta.coverage.fscore, 5);

  // tabs27: rebuilds of one session keep no previous list; the next session's build keeps this one's ranks and verdicts.
  assert.equal((await loadValuePage(sql, cleanQuery({}))).previous, null);
  const before = Object.fromEntries((await sql<{ symbol: string; rank: number; not_buy: number }>`select symbol, rank, not_buy from value_rows`).map((r) => [r.symbol, [r.rank, r.not_buy === 0 ? 1 : 0]]));
  const [{ day }] = await sql<{ day: string }>`select value->>'day' as day from kv where key = 'day-quotes'`;
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  await sql`update kv set value = jsonb_set(value, '{day}', to_jsonb(${next}::text)) where key = 'day-quotes'`;
  for (const at of [later + 180_000, later + 240_000]) {
    await buildValueView(sql, { now: at, listings, counts: noCounts });
    const p = await loadValuePage(sql, cleanQuery({}));
    assert.equal(p.previous?.day, day, "a second build of the session leaves the kept list alone");
    assert.equal(p.previous?.of, 5);
    assert.deepEqual(p.previous?.at, Object.fromEntries(p.rows.map((r) => [r.s, before[r.s]])));
  }
  const one = await loadValuePage(sql, cleanQuery({ search: "AAA" }));
  assert.deepEqual(Object.keys(one.previous!.at), ["AAA"], "only the page's own stocks are read");
});

test("tabs27: a row's place against the previous list, in words", async () => {
  const { rankMove } = await import("./view.ts");
  const prev = { day: "2026-12-17", of: 900, at: { UP: [40, 0], OFF: [3, 1], SAME: [7, 1] } as Record<string, [number, number]> };
  assert.deepEqual(rankMove({ s: "UP", rank: 28, verdict: { buy: true } }, prev), { move: 12, turned: "buy", title: "Ranked 40 of 900 on the 2026-12-17 list, 28 now; it did not pass the value check then" });
  assert.deepEqual(rankMove({ s: "OFF", rank: 300, verdict: { buy: false } }, prev), { move: -297, turned: "off", title: "Ranked 3 of 900 on the 2026-12-17 list, 300 now; it passed the value check then" });
  assert.equal(rankMove({ s: "SAME", rank: 7, verdict: { buy: true } }, prev)?.move, 0);
  assert.deepEqual(rankMove({ s: "NEW", rank: 1, verdict: { buy: true } }, prev), { move: null, turned: null, title: "Not ranked on the 2026-12-17 list" });
  assert.equal(rankMove({ s: "UP", rank: 1, verdict: { buy: true } }, null), null);
});

test("the grader: keeps the benchmark closes, grades a closed window once, and judges not yet", async () => {
  const sql = await migratedDb();
  const { runValueGrade, BENCH_KEY, VERDICT_KEY } = await import("./grade.server.ts");
  const { monthRecord } = await import("./view.ts");
  await keep(sql, "day-quotes", { day: "2027-04-07", at: "2027-04-07T21:00:00Z", rows: {} });
  await keep(sql, "swing-spy", { days: ["2027-01-04", "2027-04-06"], closes: [100, 105] });
  await keep(sql, "swing2-stage", { day: "2027-04-07", bars: { XLI: { days: ["2027-01-04", "2027-04-06"], close: [50, 50] }, AAPL: { days: ["2027-01-04"], close: [1] } } });
  // The formation list: from the build test's shape, five names in Industrials.
  const listings = async () => new Map(["AAA", "BBB", "CCC", "DDD", "EEE"].map((s) => [s, { n: s, sec: "Industrials" }]));
  await keep(sql, "day-quotes", { day: "2027-01-04", at: "2027-01-04T21:00:00Z", rows: { AAA: [20, 19, 1], BBB: [20, 19, 1], CCC: [8, 8, 1], DDD: [20, 19, 1], EEE: [20, 19, 1] } });
  for (const [s, ni, f] of [["AAA", 14e6, 7], ["BBB", 12e6, 2], ["CCC", 10e6, 6], ["DDD", 8e6, 6], ["EEE", 6e6, 6]] as const) {
    const c = secCopy(ni, f);
    c.data.ttm.end = "2026-12-31";
    await keep(sql, `sec-fundamentals:${s}`, c);
  }
  const built = await buildValueView(sql, { now: Date.parse("2027-01-05T00:00:00Z"), listings, counts: noCounts });
  assert.equal(built?.record?.month, "2027-01");
  const rec = (await sql`select detail from estimates where kind = 'value1-month'`)[0].detail as ReturnType<typeof monthRecord>;
  assert.equal(rec.horizonDay, "2027-04-06");
  await keep(sql, "day-quotes", { day: "2027-04-07", at: "2027-04-07T21:00:00Z", rows: {} });
  // CCC (the top fifth: 1 name; no tilt here, and its $8 close makes it the cheapest) 8 -> 9.2: +15%; SPY +5%; XLI 0%.
  for (const [s, a, b] of [["AAA", 20, 23], ["BBB", 20, 20], ["CCC", 8, 9.2], ["DDD", 20, 21], ["EEE", 20, 19]] as const) {
    await sql`insert into closes_daily (symbol, day, close) values (${s}, '2027-01-04', ${a}), (${s}, '2027-04-06', ${b})`;
  }
  const run = await runValueGrade(sql, { now: new Date("2027-04-07T22:10:00Z") });
  assert.equal(run.graded, 1);
  assert.match(run.note, /^value1 grade: 1 cohort graded, 0 waiting, 1 graded in all; Not tested yet: 1 of 18/);
  const out = (await sql`select outcome, hit from estimates where kind = 'value1-month'`)[0] as { outcome: { a: { mean: number; n: number }; b: { mean: number } }; hit: boolean };
  assert.deepEqual(rec.top, ["CCC"]);
  assert.ok(Math.abs(out.outcome.a.mean - (0.15 - 0.05 - 0.004)) < 1e-9);
  assert.ok(Math.abs(out.outcome.b.mean - (0.15 - 0 - 0.004)) < 1e-9);
  assert.equal(out.hit, true);
  const bench = (await sql`select value from kv where key = ${BENCH_KEY}`)[0].value as { closes: Record<string, Record<string, number>> };
  assert.deepEqual(Object.keys(bench.closes).sort(), ["SPY", "XLI"], "only SPY and the sector funds are kept");
  // Graded once: a second run grades nothing.
  assert.equal((await runValueGrade(sql, { now: new Date("2027-04-08T22:10:00Z") })).graded, 0);
  assert.equal(((await sql`select value from kv where key = ${VERDICT_KEY}`)[0].value as { due: boolean }).due, false);
});

test("tabs15: the list checks a diluted average against profit over profit a share (the trimmed copy keeps both), so an untrusted one is no count", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BAD"].map((s) => [s, { n: s, sec: "Industrials" }]));
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 10 * 60_000).toISOString(), rows: { AAA: [20, 19, 1e6], BAD: [20, 19, 1e6] } });
  await keep(sql, "sec-fundamentals:AAA", secCopy(14e6, 7));
  // BAD: a 2019 cover count (stale) and a diluted average of 83.5 billion where profit over profit a share says 10M.
  const bad = secCopy(14e6, 7) as ReturnType<typeof secCopy> & { data: { quarters: Array<Record<string, unknown>> } };
  bad.data.shares = { value: 100, asOf: "2019-03-01", basis: "cover page" };
  bad.data.quarters = bad.data.quarters.map((q) => ({ ...q, dilutedShares: 83.5e9, netIncome: 3.5e6, epsDiluted: 0.35 }));
  await keep(sql, "sec-fundamentals:BAD", bad);
  await buildValueView(sql, { now: NOW, listings, counts: noCounts });
  const why = (await sql`select value from kv where key = 'value1-not-ranked'`)[0].value as { why: Record<string, string> };
  assert.match(why.why.BAD ?? "", /does not agree with the period's profit over its profit a share/);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({}))).rows.map((r) => r.s), ["AAA"]);
});

test("tabs17: a preferred share or a note is left out of the list with why; a stock, an ADR and an unlisted symbol stay", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BBB", "PREFP", "NOTE"].map((s) => [s, { n: `${s} Corp`, sec: "Finance" }]));
  // PREFP is a depositary preferred valued on its parent's filings (as FCNCP was on 2026-12-18: P/E 0.1, FCF yield 1,327%).
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 2 * 3600_000).toISOString(), rows: { AAA: [20, 19, 1e6], BBB: [20, 19, 1e6], PREFP: [1, 1, 1e6], NOTE: [2, 2, 1e6] } });
  for (const s of ["AAA", "BBB", "PREFP", "NOTE"]) await keep(sql, `sec-fundamentals:${s}`, secCopy(12e6, 6));
  const kinds = async () => new Map([["AAA", "s"], ["PREFP", "p"], ["NOTE", "n"]]);
  const meta = await buildValueView(sql, { now: NOW, listings, counts: noCounts, kinds });
  assert.ok(meta);
  assert.equal(meta!.listed, 4);
  assert.equal(meta!.ranked, 2);
  const page = await loadValuePage(sql, cleanQuery({}));
  assert.deepEqual(page.rows.map((r) => r.s).sort(), ["AAA", "BBB"]);
  const [why] = await sql<{ value: { why: Record<string, string> } }>`select value from kv where key = 'value1-not-ranked'`;
  assert.match(why.value.why.PREFP, /^a preferred share: the company's filings give its figures per common share/);
  assert.match(why.value.why.NOTE, /^an exchange-traded note/);
  assert.equal(why.value.why.AAA, undefined);
  assert.ok(meta!.reasons.some(([w, n]) => /^a preferred share/.test(w) && n === 1));
});

// tabs18 item 3: an empty Undervalued cell says why in a word, and an empty insider cell tells "none filed" from "not read yet".
const { insiderEmpty, shortWhy } = await import("./view.ts");

function secCopyNoCover(ni: number) {
  const q = (end: string) => ({ end, operatingIncome: 4e6 });
  return {
    at: NOW - 86_400_000, ok: true, cik: "1",
    data: {
      entity: "X", quarters: [q("2025-12-31"), q("2026-03-31"), q("2026-06-30"), q("2026-09-30")], years: [],
      ttm: { end: "2026-09-30", basis: "four quarters", revenue: 110e6, netIncome: ni, eps: null, operatingCashFlow: 20e6, freeCashFlow: 12e6 },
      shares: { value: 10e6, asOf: "2026-10-30", basis: "cover page" },
      latest: { end: "2026-09-30", cash: 30e6, totalDebt: 50e6, netDebt: 20e6, equity: 80e6, totalAssets: 200e6 },
      filed: "2026-11-05", tags: {},
    },
    value: { v: 1, readDay: "2026-12-11", years: [], balance: { end: "2026-09-30", currentAssets: 60e6, currentLiabilities: 30e6, totalLiabilities: 100e6, retainedEarnings: 40e6, totalAssets: 200e6 }, quality: { end: "2026-09-30", fscore: 6, accruals: -0.02, interestCover: null, shareChange12m: 0 }, dilution3y: null },
  };
}

test("short words for the reasons a figure is missing; an unknown reason keeps the dash", () => {
  assert.equal(shortWhy("kept from the company's next SEC read"), "not read yet");
  assert.equal(shortWhy("no interest expense filed"), "none filed");
  assert.equal(shortWhy("profit shrank over three years"), "shrank");
  assert.equal(shortWhy("loss"), "loss");
  assert.equal(shortWhy("fewer than four fiscal years of profit on file"), "< 4 years");
  assert.equal(shortWhy("something new"), null);
  assert.equal(shortWhy(null), null);
});

test("an empty insider cell: none filed when the list was read, not read yet when it never was, a dash on an older row", () => {
  assert.equal(insiderEmpty("2026-12-10").text, "none filed");
  assert.match(insiderEmpty("2026-12-10").why, /read 2026-12-10/);
  assert.equal(insiderEmpty(null).text, "not read yet");
  assert.equal(insiderEmpty(undefined).text, "–");
});

test("the list carries the day each company's filing list was read, from the Form 4 reader's kept copy", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BBB", "CCC"].map((s) => [s, { n: `${s} Corp`, sec: "Industrials" }]));
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 2 * 3600_000).toISOString(), rows: { AAA: [20, 19, 1e6], BBB: [20, 19, 1e6], CCC: [20, 19, 1e6] } });
  for (const s of ["AAA", "BBB", "CCC"]) await keep(sql, `sec-fundamentals:${s}`, secCopyNoCover(12e6));
  await keep(sql, "sec-form4:AAA", { at: Date.parse("2026-12-10T15:00:00Z"), ok: true, cik: "1", refs: [], form4Days: [], docs: {} });
  await keep(sql, "sec-form4:BBB", { at: Date.parse("2026-12-10T15:00:00Z"), ok: false, cik: "1", refs: [], form4Days: [], docs: {} });
  await buildValueView(sql, { now: NOW, listings, counts: noCounts });
  const page = await loadValuePage(sql, cleanQuery({}));
  const by = Object.fromEntries(page.rows.map((r) => [r.s, r]));
  assert.equal(by.AAA.ctx.insiderRead, "2026-12-10");
  assert.equal(by.BBB.ctx.insiderRead, null, "a read that failed is not a read");
  assert.equal(by.CCC.ctx.insiderRead, null);
  assert.equal(by.AAA.quality.interestCover.why, "no interest expense filed");
});
