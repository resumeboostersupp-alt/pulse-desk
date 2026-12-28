// screener3: the completeness fix for $1B+ scan stocks missing from the every-stock store, and the forward grader of
// 2026-12-20-screener2-wide-indicator-forward. Made-up stores; no outside host. Dates are injected (now), never read
// from the clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb, storeShownBuys } from "./test-pglite.ts";
import { armOf, cost, gradeSession, judge, recordLine, sessionAfter, summarise, type RecordRow, type SessionOutcome } from "./screener-forward.ts";

/** n NYSE sessions of closes ending on `end` (weekdays; holidays do not matter to these tests' arithmetic). */
function sessions(n: number, end: string): string[] {
  const d: string[] = [];
  let ms = Date.parse(`${end}T00:00:00Z`);
  while (d.length < n) {
    const w = new Date(ms).getUTCDay();
    if (w !== 0 && w !== 6) d.unshift(new Date(ms).toISOString().slice(0, 10));
    ms -= 86_400_000;
  }
  return d;
}

test("completeness: a $1B+ scan stock missing from the every-stock store is listed with the scan's row and the Signal card's verdict, not a bare close", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, readEveryState } = await import("./screener-every.server.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  // TECH has no universe_names row at all; only the nightly scan holds it.
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('TECH', '2026-12-18', 61, 0.012, 0.03, -0.04, 1.4, false, false, false, false)`;
  await sql`insert into kv (key, value) values ('signals1-today', ${JSON.stringify({ day: "2026-12-18", all: { TECH: ["buy", 4.3, 1] } })}::jsonb)`;
  const deps = { now: () => NOW, markets: [{ s: "TECH", n: "Bio-Techne Corp", cap: 9_000 }], small: [], directory: [] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: true, every: 56 } };
  await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  const r = (await readEveryState(sql)).recon!;
  assert.equal(r.unexplained, 0);
  const [row] = await sql<Record<string, unknown>>`select symbol, source, day::text as day, ret5, z, verdict, in_scan from screener_rows where symbol = 'TECH'`;
  assert.ok(row, "listed");
  assert.equal(row.source, "store:scan");
  assert.equal(row.day, "2026-12-18");
  assert.equal(Number(row.z), 1.4);
  assert.equal(Number(row.ret5), 0.03);
  assert.equal(Number(row.verdict), 1, "the Signal card's BUY for that session");
  assert.equal(row.in_scan, true);
});

const rowsOf = (list: Array<[string, string, number, number, number | null, string | null]>): RecordRow[] => list;

test("grader: arms by reading and liquidity, costs by formation close, labels against SPY, the unlabelled counted", () => {
  assert.equal(cost(4.99), 0.01);
  assert.equal(cost(5), 0.005);
  const rows = rowsOf([
    ["LIQ", "buy", 1, 20, 5e6, "liquid"],
    ["THN", "buy", 2, 3, 2e5, "thin"],
    ["UNK", "buy", 1, 10, null, null],
    ["NOT", "watch", -3, 50, 3e6, "liquid"],
    ["GONE", "buy", 1, 30, 4e6, "liquid"],
  ]);
  assert.deepEqual(rows.map(armOf), ["buyLiquid", "buyThin", "buyUnknown", "notBuy", "buyLiquid"]);
  const closes = new Map<string, [number | null, number | null]>([["LIQ", [20, 22]], ["THN", [3, 3]], ["UNK", [10, 10]], ["NOT", [50, 50]], ["GONE", [30, null]]]);
  const day = "2027-01-04";
  const o = gradeSession(day, rows, closes, [500, 505])!;
  assert.equal(o.horizonDay, sessionAfter(day, 20));
  assert.equal(o.unlabelled, 1);
  assert.equal(o.arms.buyLiquid.n, 1);
  assert.ok(Math.abs(o.arms.buyLiquid.mean! - (0.1 - 0.01 - 0.005)) < 1e-9);
  assert.ok(Math.abs(o.arms.buyLiquid.meanBeforeCosts! - 0.09) < 1e-9);
  assert.ok(Math.abs(o.arms.buyThin.mean! - (-0.01 - 0.01)) < 1e-9, "under $5: 1.0% round trip");
  assert.equal(o.arms.notBuy.n, 1);
  // The placebo draws as many names as the arm recorded (2) from the liquid names read (LIQ, NOT, GONE).
  assert.ok(o.placebo.n <= 2 && o.placebo.n >= 1);
  assert.equal(gradeSession(day, rows, closes, [500, null]), null, "no SPY close: not graded");
});

function fakeOutcome(day: string, mean: number, n: number, placebo: number): SessionOutcome {
  const t = { n, mean, meanBeforeCosts: mean + 0.005 };
  return { registerId: "x", day, horizon: 20, horizonDay: day, spy: 0, read: n, unlabelled: 0, arms: { buyLiquid: t, buyThin: t, buyUnknown: { n: 0, mean: null, meanBeforeCosts: null }, notBuy: t }, placebo: { n, mean: placebo, meanBeforeCosts: null }, names: [] };
}

test("judgement: one cell (BUY-LIQUID), too few under 40 sessions or 500 names, t of 2.0 to pass, a placebo |t| of 3 voids", () => {
  const days = sessions(60, "2027-03-31");
  const noisy = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  const strong = days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 20, noisy(i * 3) * 0.02));
  assert.equal(judge(strong, "2027-04-01", 60).verdict, "passed");
  assert.equal(judge(strong.slice(0, 39), "2027-06-30", 39).verdict, "too few to tell");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 5, noisy(i * 3) * 0.02)), "2027-04-01", 60).verdict, "too few to tell", "300 names");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, -0.01 + noisy(i) * 0.004, 20, noisy(i * 3) * 0.02)), "2027-04-01", 60).verdict, "did not pass");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 20, 0.02 + noisy(i) * 0.004)), "2027-04-01", 60).verdict, "void");
  const s = summarise(strong);
  assert.equal(s.arms.buyLiquid.sessions, 60);
  assert.equal(s.arms.buyLiquid.names, 1200);
});

test("the page's record line: before any session, waiting for the first grade, so far (never a verdict word), judged", () => {
  assert.match(String(recordLine({ registerId: "x", at: "", written: 0, firstDay: null, firstGradeDay: null, graded: 0, waiting: 0, s20: null, s60: null, verdict: null })), /first session is written after the 2026-12-21 close/);
  assert.match(String(recordLine({ registerId: "x", at: "", written: 3, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", graded: 0, waiting: 3, s20: null, s60: null, verdict: null })), /3 sessions written, none graded yet — the first grade is after the 2027-01-21 close/);
  const s20 = summarise([fakeOutcome("2027-01-04", 0.004, 300, 0)]);
  // sig5: one graded session shows no figure (from 10, as the Opportunities and Best buys lines).
  const one = String(recordLine({ registerId: "x", at: "", written: 5, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", graded: 1, waiting: 4, s20, s60: null, verdict: null }));
  assert.match(one, /1 of 5 sessions graded, too few to show figures yet \(from 10 sessions/);
  assert.doesNotMatch(one, /\+0\.40%/);
  const line = String(recordLine({ registerId: "x", at: "", written: 15, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", graded: 10, waiting: 5, s20, s60: null, verdict: null }));
  assert.match(line, /so far \(not judged until 2027-06-30 or 60 sessions\): 10 of 15 sessions graded; liquid BUYs \+0\.40%/);
  assert.doesNotMatch(line, /passed|did not pass/);
});

test("grading job: grades a session once its 20th session is stored, from each name's own pack, keeps the live record, writes the 60-session figure once its window closes", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("./screener-every.server.ts");
  const { runScreenerGrade, readScreenerRecord } = await import("./screener-forward.server.ts");
  const { DAY_KIND, KIND_60 } = await import("./screener-forward.ts");
  const { previousSession } = await import("./nyse-calendar.ts");
  // A recorded session about 100 sessions before "now", so both windows have closed (dates follow the injected now).
  const now = new Date("2027-05-14T14:00:00Z");
  let day = previousSession(now.toISOString().slice(0, 10));
  for (let i = 0; i < 100; i++) day = previousSession(day);
  const h20 = sessionAfter(day, 20);
  const h60 = sessionAfter(day, 60);
  const days = [day, h20, h60];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${days}::text[], ${[500, 510, 520]}::float8[]) as x(d, c)`;
  await writePacks(sql, [
    { symbol: "AAA", pack: { d: days, c: [10, 12, 13], v: [1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "BBB", pack: { d: days, c: [40, 40, 44], v: [1, 1, 1] }, longRead: day, reseed: false },
  ]);
  const rows: RecordRow[] = [["AAA", "buy", 1, 10, 3e6, "liquid"], ["BBB", "none", -6, 40, 3e6, "liquid"]];
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, 'stocks', ${day}, now(), 2, ${JSON.stringify({ registerId: "2026-12-20-screener2-wide-indicator-forward", day, rows })}::jsonb)`;
  const run = await runScreenerGrade(sql, { now });
  assert.equal(run.graded, 1, run.note);
  assert.equal(run.graded60, 1, run.note);
  const [o] = await sql<{ outcome: SessionOutcome }>`select outcome from estimates where kind = ${DAY_KIND}`;
  assert.ok(Math.abs(o.outcome.arms.buyLiquid.mean! - (0.2 - 0.02 - 0.005)) < 1e-9);
  const [o60] = await sql<{ outcome: SessionOutcome }>`select outcome from estimates where kind = ${KIND_60}`;
  assert.ok(Math.abs(o60.outcome.arms.buyLiquid.mean! - (0.3 - 0.04 - 0.005)) < 1e-9);
  const rec = await readScreenerRecord(sql);
  assert.equal(rec?.graded, 1);
  assert.equal(rec?.written, 1);
  assert.equal(rec?.verdict, null, "not due: under 60 sessions and before 2027-06-30");
  // A second run rewrites nothing.
  const again = await runScreenerGrade(sql, { now });
  assert.equal(again.graded + again.graded60, 0);
});

test("grading job: a session whose 20th session is not stored yet waits", async () => {
  const sql = await migratedDb();
  const { runScreenerGrade } = await import("./screener-forward.server.ts");
  const { DAY_KIND } = await import("./screener-forward.ts");
  const now = new Date("2027-01-08T14:00:00Z");
  const day = "2027-01-04";
  await sql`insert into closes_daily (symbol, day, close, source) values ('SPY', ${day}::date, 500, 'test')`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, 'stocks', ${day}, now(), 0, ${JSON.stringify({ registerId: "x", day, rows: [] })}::jsonb)`;
  const run = await runScreenerGrade(sql, { now });
  assert.equal(run.graded, 0);
  assert.equal(run.waiting, 1);
});

// ---------------------------------------------------------------- stage B: screens, address, CSV, columns, reasons

test("52-week range: closes only, one meaning; null under 52 weeks stored; a new high is the year's highest close", async () => {
  const { range52Of } = await import("./screener-every.ts");
  const d = sessions(260, "2026-12-18");
  const up = d.map((_, i) => 10 + i * 0.1);
  assert.deepEqual(range52Of(d, up), { range52: 1, high52: true });
  const dip = up.map((c, i) => (i === up.length - 1 ? 20 : c));
  const r = range52Of(d, dip);
  assert.equal(r.high52, false);
  assert.ok(r.range52! > 0 && r.range52! < 1);
  assert.deepEqual(range52Of(d.slice(-200), up.slice(-200)), { range52: null, high52: null }, "under 52 weeks of closes");
});

test("each row's reading in plain words", async () => {
  const { readingText } = await import("./screener-every.ts");
  const { REASON_WORDS } = await import("./signals/asset-signal.ts");
  // tabs20 item 1: the buy word comes from rating-words.ts (board stocks-wide), "LEANS UP" until its record passes
  const W = (await import("./rating-words.ts")).verdictWord("stocks-wide", true);
  assert.ok(readingText({ verdict: 2, reason: "Uptrend (price above its 50- and 200-day averages).", why: null }, REASON_WORDS).startsWith(`${W} (strong): Uptrend`));
  assert.ok(readingText({ verdict: 1, reason: null, why: null }, REASON_WORDS).startsWith(`${W}: the Signal card reads a buy`));
  assert.equal(readingText({ verdict: -1, reason: null, why: null }, REASON_WORDS), "NOT A BUY: Sell signal.");
  assert.match(readingText({ verdict: null, reason: null, why: "120 daily closes stored: the BUY rule needs 210 (and 3 months of SPY)." }, REASON_WORDS), /^not read: 120 daily closes/);
});

test("the address keeps the screen; presets start from the default view; the query takes the new filters as parameters", async () => {
  const { EVERY_START, PRESETS, decodeEveryFilters, encodeEveryFilters, presetOn, cleanEveryQuery, whereOf } = await import("./screener-every.ts");
  assert.equal(encodeEveryFilters(EVERY_START, "", 1), "");
  const f = { ...EVERY_START, flag: "high52" as const, sector: "Health Care", maxPrice: "10" };
  const back = decodeEveryFilters(encodeEveryFilters(f, "acme", 3));
  assert.deepEqual(back, { f, q: "acme", page: 3 });
  const [, , buy] = PRESETS[0];
  assert.ok(presetOn({ ...EVERY_START, ...buy }, buy));
  assert.ok(!presetOn({ ...EVERY_START, ...buy, band: "mid" }, buy));
  const q = cleanEveryQuery({ sector: "Health Care'; drop table x;--", flag: "earnings", sort: "earnings" });
  const w = whereOf(q, "2026-12-18", "2026-12-14");
  assert.match(w.sql, /sector = \$\d/);
  assert.match(w.sql, /earnings_day > \$\d::date and earnings_day <= \$\d::date \+ 10/);
  assert.ok(w.params.includes("Health Care'; drop table x;--"), "a parameter, never SQL text");
  assert.equal(cleanEveryQuery({ flag: "nope" }).flag, "");
});

test("CSV: formula-safe fields, quoted when needed", async () => {
  const { csvField } = await import("./screener-every.server.ts");
  assert.equal(csvField("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvField('Acme, "Inc"'), '"Acme, ""Inc"""');
  assert.equal(csvField(-0.0123456789), "-0.012346");
  assert.equal(csvField(null), "");
});

test("columns from the stores, each with its day: sector, 52-week range, next earnings, short interest, insider buying, the rule's reason; the CSV carries them", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, everyStockPage, everyStockCsv, writePacks, readEveryState } = await import("./screener-every.server.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('MIDL', 'MIDL', 'Middle Inc', 'XNAS', 'listed', 'MIDL', 46.9, 46.8, '2026-12-18', 'yahoo-wide')`;
  const d = sessions(270, "2026-12-18");
  const c = d.map((_, i) => 20 + i * 0.1);
  const spyD = sessions(300, "2026-12-18");
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, x.c, 'test' from unnest(${spyD}::text[], ${spyD.map((_, i) => 400 + i * 0.05)}::float8[]) as x(d, c)`;
  await writePacks(sql, [{ symbol: "MIDL", pack: { d, c, v: d.map(() => 100_000) }, longRead: "2026-12-18", reseed: false }]);
  await sql`insert into kv (key, value) values ('catalysts-calendar', ${JSON.stringify({ readAt: "2026-12-18T10:00:00Z", days: { "2026-12-18": { at: "2026-12-18T10:00:00Z", ok: true, rows: [["MIDL", "a", null, null]] }, "2027-01-22": { at: "2026-12-18T10:00:00Z", ok: true, rows: [["MIDL", "b", "Dec 2026", 0.4]] } } })}::jsonb)`;
  await sql`insert into short_interest_reports (settle_date, symbol, short_shares, days_to_cover) values ('2026-12-12', 'MIDL', 1000000, 3.25), ('2026-11-26', 'MIDL', 900000, 2.5)`;
  // sig1 (register 2026-12-23-sig1-insider-evidence-known-by-close): stored (first_seen) before the close they count for;
  // a purchase the site first stored after the 12-18 close (a4) and one with no owner (a5) do not count.
  await sql`insert into insider_trades (accession, seq, symbol, owner, trade_day, code, acquired, shares, price, first_seen) values
    ('a1', 1, 'MIDL', 'Jane Roe', '2026-12-01', 'P', true, 1000, 40, '2026-12-03T00:00:00Z'), ('a2', 1, 'MIDL', 'John Doe', '2026-11-20', 'P', true, 500, 39, '2026-12-03T00:00:00Z'), ('a3', 1, 'MIDL', 'Jane Roe', '2026-12-02', 'S', false, 100, 41, '2026-12-03T00:00:00Z'),
    ('a4', 1, 'MIDL', 'Late Filer', '2026-12-17', 'P', true, 1000, 46, '2026-12-18T23:30:00Z'), ('a5', 1, 'MIDL', '', '2026-12-10', 'P', true, 1000, 45, '2026-12-11T00:00:00Z')`;
  const deps = { now: () => NOW, markets: [], small: [{ s: "MIDL", n: "Middle Inc", cap: 800, sec: "Health Care", ind: "Medical Devices" }], listsBuiltAt: "2026-11-29T00:00:00Z", directory: [["MIDL", "Middle Inc", "Q", "s", 0]] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: true, every: 56 } };
  await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  const page = await everyStockPage(sql, { q: "MIDL" }, NOW);
  const r = page.rows.find((x) => x.symbol === "MIDL")!;
  assert.equal(r.sector, "Health Care");
  assert.equal(r.industry, "Medical Devices");
  assert.equal(r.sector_asof, "2026-11-29");
  assert.equal(r.high52, true);
  assert.equal(r.range52, 1);
  assert.equal(r.earnings_day, "2027-01-22", "the next one after the close, not the one on it");
  assert.equal(r.earnings_asof, "2026-12-18");
  assert.equal(r.si_dtc, 3.25);
  assert.equal(r.si_day, "2026-12-12");
  assert.equal(r.insider_buys, 2, "two insiders bought; a sale is not a buy");
  assert.equal(r.insider_day, "2026-12-01");
  assert.ok(r.reason && r.reason.length > 10, "the rule's own words");
  const counts = (await readEveryState(sql)).counts!;
  assert.equal(counts.columns?.sector, 1);
  assert.equal(counts.bySector?.["Health Care"], 1);
  // The presets' filters.
  assert.equal((await everyStockPage(sql, { flag: "high52" }, NOW)).total, 1);
  assert.equal((await everyStockPage(sql, { flag: "insider" }, NOW)).total, 1);
  assert.equal((await everyStockPage(sql, { flag: "earnings" }, NOW)).total, 0, "earnings 2027-01-22 is not within 10 days");
  assert.equal((await everyStockPage(sql, { sector: "Health Care" }, NOW)).total, 1);
  const csv = await everyStockCsv(sql, { q: "MIDL" }, NOW);
  const [head, line] = csv.csv.trim().split("\n");
  const cols = head.split(",");
  // A small CSV reader: quoted fields may hold commas.
  const vals: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") vals.push(cur), (cur = "");
    else cur += ch;
  }
  vals.push(cur);
  assert.equal(vals.length, cols.length);
  assert.match(vals[cols.indexOf("reason")], /,/, "the rule's words, commas and all, in one field");
  assert.equal(vals[cols.indexOf("symbol")], "MIDL");
  assert.equal(vals[cols.indexOf("next_earnings")], "2027-01-22");
  assert.equal(vals[cols.indexOf("insider_buyers_90d")], "2");
  assert.equal(csv.file, "screener-2026-12-18.csv");
});

// ---------------------------------------------------------------- stage D: Opportunities (register 2026-12-20-screener3-opportunities-forward)

const opp = (symbol: string, x: Partial<import("./screener-opps.ts").OppInput> = {}): import("./screener-opps.ts").OppInput => ({
  symbol, name: symbol, close: 20, day: "2026-12-18", verdict: 1, liquidity: "liquid", dollarVol: 5e6, value: false, insiders: null, laggard: false, inScan: false, sector: null, reason: null, ...x,
});

test("opportunities: ordered by agreeing evidence, tradable first, never by a raw signal value; a laggard counts against", async () => {
  const { rankOpps } = await import("./screener-opps.ts");
  const ranked = rankOpps([
    opp("ALONE", { dollarVol: 9e9, verdict: 2 }),
    opp("BOTH", { value: true, insiders: 3, dollarVol: 2e6 }),
    opp("VAL", { value: true, dollarVol: 3e6 }),
    opp("ONE", { insiders: 1 }),
    opp("LAG", { value: true, laggard: true, dollarVol: 8e9 }),
    opp("THIN", { value: true, insiders: 5, liquidity: "thin", dollarVol: 2e5 }),
    opp("NOVOL", { value: true, liquidity: null, dollarVol: null }),
  ]);
  assert.deepEqual(ranked.map((o) => [o.symbol, o.evidence]), [["BOTH", 3], ["VAL", 2], ["ALONE", 1], ["LAG", 1], ["ONE", 1], ["THIN", 3], ["NOVOL", 2]]);
  assert.deepEqual(ranked.find((o) => o.symbol === "LAG")!.parts, ["rule", "value", "laggard"]);
  assert.equal(ranked.find((o) => o.symbol === "ONE")!.parts.includes("insiders"), false, "one insider is not a cluster");
  assert.equal(ranked.filter((o) => o.tradable).length, 5);
});

test("opportunities grading: AGREE minus ALONE among tradable names, after costs; the judgement as registered", async () => {
  const { gradeOpps, summariseOpps } = await import("./screener-opps.ts");
  const { neweyWestT } = await import("./signals/forward.ts");
  const rows: import("./screener-opps.ts").OppRecordRow[] = [["A", 2, "rv", 10, "liquid"], ["B", 1, "r", 10, "liquid"], ["C", 3, "rvi", 3, "thin"], ["D", 1, "r", 10, "liquid"]];
  const closes = new Map<string, [number | null, number | null]>([["A", [10, 11.5]], ["B", [10, 10.5]], ["C", [3, 4]], ["D", [10, null]]]);
  const o = gradeOpps("2027-01-04", "2027-02-02", rows, closes, [100, 102])!;
  assert.ok(Math.abs(o.agree.mean! - (0.15 - 0.02 - 0.005)) < 1e-9);
  assert.ok(Math.abs(o.alone.mean! - (0.05 - 0.02 - 0.005)) < 1e-9);
  assert.ok(Math.abs(o.diff! - 0.1) < 1e-9);
  assert.equal(o.thin.n, 1);
  assert.equal(o.unlabelled, 1);
  const days = sessions(60, "2027-03-31");
  const noisy = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  const mk = (d: string, i: number, diff: number) => ({ ...o, day: d, agree: { n: 10, mean: 0.01 + diff }, alone: { n: 30, mean: 0.01 }, diff, placebo: { n: 10, mean: 0.01 + (i % 2 ? 0.001 : -0.001) } });
  assert.equal(summariseOpps(days.map((d, i) => mk(d, i, 0.01 + noisy(i) * 0.004)), "2027-04-01", neweyWestT).verdict, "passed");
  assert.equal(summariseOpps(days.map((d, i) => mk(d, i, -0.01 + noisy(i) * 0.004)), "2027-04-01", neweyWestT).verdict, "did not pass");
  assert.equal(summariseOpps(days.slice(0, 30).map((d, i) => mk(d, i, 0.01)), "2027-02-01", neweyWestT).verdict, null, "not due yet");
  assert.equal(summariseOpps(days.slice(0, 30).map((d, i) => mk(d, i, 0.01 + noisy(i) * 0.004)), "2027-06-30", neweyWestT).verdict, "too few to tell");
});

test("opportunities page and record: today's BUYs with their readings; written once a session after it settles; graded by the Screener's job", async () => {
  const sql = await migratedDb();
  const { opportunitiesPage, writeOpps } = await import("./screener-opps.server.ts");
  const { writePacks } = await import("./screener-every.server.ts");
  const { runScreenerGrade } = await import("./screener-forward.server.ts");
  const { previousSession, sessionCloseMs } = await import("./nyse-calendar.ts");
  const { sessionAfter } = await import("./screener-forward.ts");
  // A session about 30 sessions before an injected "now" (after the record's first day), so its window has closed.
  const now = new Date("2027-03-15T15:00:00Z");
  let day = previousSession(now.toISOString().slice(0, 10));
  for (let i = 0; i < 30; i++) day = previousSession(day);
  const h = sessionAfter(day, 20);
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, insider_buys, in_scan) values
    ('AGR', 'Agree Co', 'listed', 'nyse', 'stock', 'mid', 10, ${day}::date, 1, 'liquid', 5000000, 2, false),
    ('ALN', 'Alone Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 2, 'liquid', 9000000, null, true),
    ('TIN', 'Tiny Co', 'otc', 'otc', 'stock', 'nano', 1, ${day}::date, 1, 'very-thin', 20000, 4, false),
    ('NOB', 'Not Buy', 'listed', 'nyse', 'stock', 'mid', 10, ${day}::date, -6, 'liquid', 5000000, 3, false)`;
  // sig4: this insert lacked the NOT NULL row column and its .catch hid the failure, so the value part was never read.
  // Under 2026-12-24-sig4-value-list-in-force the list in force is the previous session's, built before this close.
  const vDay = previousSession(day);
  await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, close, market_value, row) values ('AGR', ${vDay}::date, ${new Date((sessionCloseMs(day) ?? 0) - 3600_000).toISOString()}::timestamptz, 1, 0, 'q', 1, 1, 10, 1000, '{}'::jsonb)`;
  const at = (sessionCloseMs(day) ?? 0) + 9 * 3600_000;
  await storeShownBuys(sql, day, ["AGR", "ALN", "TIN"]);
  const p = await opportunitiesPage(sql, at);
  assert.equal(p.valueAsOf, vDay, "the value part reads the list in force");
  assert.deepEqual(p.rows.find((o) => o.symbol === "AGR")?.parts.includes("value"), true);
  assert.deepEqual(p.rows.map((o) => o.symbol), ["AGR", "ALN"]);
  assert.deepEqual(p.hard.map((o) => o.symbol), ["TIN"]);
  assert.match(await writeOpps(sql, day, at - 2 * 3600_000), /^$/, "waits 8 hours after the close");
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(3 BUYs\)/);
  assert.equal(await writeOpps(sql, day, at + 1000), "", "once a session");
  const days = [day, h];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, x.c, 'test' from unnest(${days}::text[], ${[500, 500]}::float8[]) as x(d, c)`;
  await writePacks(sql, [
    { symbol: "AGR", pack: { d: days, c: [10, 12], v: [1, 1] }, longRead: day, reseed: false },
    { symbol: "ALN", pack: { d: days, c: [10, 10.5], v: [1, 1] }, longRead: day, reseed: false },
    { symbol: "TIN", pack: { d: days, c: [1, 1], v: [1, 1] }, longRead: day, reseed: false },
  ]);
  const run = await runScreenerGrade(sql, { now });
  assert.match(run.note, /opportunities: 1 graded, 0 waiting/);
  const [o] = await sql<{ outcome: { diff: number } }>`select outcome from estimates where kind = 'screener3-opps-day'`;
  assert.ok(Math.abs(o.outcome.diff - 0.15) < 1e-9, "AGR +20% vs ALN +5%, same costs");
  const page2 = await opportunitiesPage(sql, at);
  assert.equal(page2.record?.graded, 1);
  assert.equal(page2.record?.verdict, null);
});
