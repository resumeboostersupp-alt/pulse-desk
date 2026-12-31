// bp4 (beat the price, round 4 of 30): wx-sday-v1, the btc15 exchange quote, the Climate rows' why and the read-only
// counts route. Run through scripts/bp4-suite.test.mjs (node --experimental-strip-types --test, no real request).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "@/lib/db";
import { bucketChance } from "../events.ts";
import { closeAfter } from "../test-pglite.ts";
import { btcQuoteFields, btcQuotePath, isUp, kxChance } from "./btc-quote.ts";
import { bp4Check, climateOursWhy } from "./check.server.ts";
import { bp4Params } from "./params.ts";
import { localHour, rangeBounds, sdayChallenger, sdayChance, sdaySlot, type SdayCity, type SdayMetar } from "./settlement-day.ts";
import { btcQuote, writeSettlementDay } from "./write.server.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
// 18:07Z is 13:07 at an Eastern station (standard time, five hours behind UTC).
const WRITE = Date.parse("2026-12-27T18:07:00Z");
const DAY = "2026-12-27";

const between = (floor: number, cap: number) => ({ type: "between", floor, cap });
const ranges = [
  { ticker: "KXHIGHTBOS-26DEC27-T40", label: "39° or below", strike: { type: "less", floor: null, cap: 40 } },
  { ticker: "KXHIGHTBOS-26DEC27-B40.5", label: "40° to 41°", strike: between(40, 41) },
  { ticker: "KXHIGHTBOS-26DEC27-B42.5", label: "42° to 43°", strike: between(42, 43) },
  { ticker: "KXHIGHTBOS-26DEC27-B44.5", label: "44° to 45°", strike: between(44, 45) },
  { ticker: "KXHIGHTBOS-26DEC27-T45", label: "46° or above", strike: { type: "greater", floor: 45, cap: null } },
];
function city(over: Partial<SdayCity> = {}): SdayCity & { days: Array<{ day: string; ensemble: number | null; rows: Array<{ ticker: string; closes?: string | null; crowd?: number; ours?: number | null; strike?: { type: string | null; floor: number | null; cap: number | null }; label?: string }> }> } {
  return {
    station: "KBOS", kind: "high", shift: 1, spread: 2, stdOffset: 5, readAt: iso(WRITE - 60_000),
    days: [
      { day: DAY, ensemble: 42, settled: false, rows: ranges.map((r, i) => ({ ...r, crowd: [0.05, 0.3, 0.4, 0.2, 0.05][i], ours: 0.2, closes: "2026-12-28T04:59:00Z" })) },
      { day: "2026-12-28", ensemble: 44, rows: ranges.map((r) => ({ ...r, ticker: r.ticker.replace("26DEC27", "26DEC28"), crowd: 0.2, ours: 0.2, closes: "2026-12-29T04:59:00Z" })) },
    ],
    ...over,
  } as never;
}
const metar = (over: Partial<SdayMetar> = {}): SdayMetar => ({ station: "KBOS", dayStart: "2026-12-27T05:00:00.000Z", highF: 42.8, highAt: "2026-12-27T17:54:00Z", latestAt: "2026-12-27T17:54:00Z", reports: 14, ...over });

test("sdayChance: nothing below the observed high, the card's own chance above it, and a partition still adds to one", () => {
  const centre = 43, spread = 2, obs = 42.8;
  // 40-41 ends at 41.5 < 42.8: already passed.
  assert.equal(sdayChance(between(40, 41), obs, centre, spread), 0);
  // 44-45 sits wholly above the observed high: the same as the card's chance without the observation.
  assert.ok(Math.abs(sdayChance(between(44, 45), obs, centre, spread)! - bucketChance(between(44, 45), [centre], spread)!) < 1e-12);
  // 42-43 holds the observed high: everything below it lands here.
  const cdf = (x: number) => bucketChance({ type: "less_or_equal", floor: null, cap: x }, [centre], spread)!;
  assert.ok(Math.abs(sdayChance(between(42, 43), obs, centre, spread)! - cdf(43)) < 1e-12);
  const total = ranges.reduce((s, r) => s + sdayChance(r.strike, obs, centre, spread)!, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `adds to ${total}`);
  assert.equal(sdayChance({ type: "between", floor: null, cap: 3 }, obs, centre, spread), null);
  assert.deepEqual(rangeBounds({ type: "greater_or_equal", floor: 50, cap: null }), { lo: 49.5, hi: Infinity });
});

test("sdayChallenger speaks at the station's 13:00 hour with the card's centre and spread, the price never moves it", () => {
  const out = sdayChallenger(city(), metar(), WRITE - 10 * 60_000, WRITE);
  assert.equal(out.why, null);
  assert.equal(out.hour, 13);
  assert.equal(out.day, DAY);
  assert.equal(out.rows.length, 5);
  const r = out.rows.find((x) => x.ticker.endsWith("B42.5"))!;
  assert.equal(r.detail.v, "wx-sday-v1");
  assert.equal(r.detail.centre, 43);
  assert.equal(r.detail.spread, 2);
  assert.equal(r.detail.obsHigh, 42.8);
  assert.equal(r.detail.oursRef, Math.round(bucketChance(between(42, 43), [43], 2)! * 1e6) / 1e6);
  // Held to [0.01, 0.99].
  assert.equal(out.rows.find((x) => x.ticker.endsWith("B40.5"))!.detail.oursSday, 0.01);
  assert.equal(out.rows.find((x) => x.ticker.endsWith("T40"))!.detail.oursSday, 0.01);
  // The price is copied for the record only.
  const moved = city();
  moved.days[0].rows.forEach((row) => (row.crowd = 0.9));
  assert.deepEqual(sdayChallenger(moved, metar(), WRITE - 10 * 60_000, WRITE).rows.map((x) => x.detail.oursSday), out.rows.map((x) => x.detail.oursSday));
  assert.equal(sdaySlot(out.day, 13), "2026-12-27T13");
  assert.equal(localHour(5, WRITE), 13);
});

test("sdayChallenger is silent, saying why, on every rule of the entry", () => {
  const at = WRITE - 10 * 60_000;
  const why = (c: SdayCity, m: SdayMetar | null, mAt: number | null, w = WRITE) => sdayChallenger(c, m, mAt, w).why;
  assert.equal(why(city(), metar(), at, WRITE - 2 * H), "not a write hour at the station");
  assert.equal(why(city(), metar(), at, WRITE + 4 * H), "not a write hour at the station");
  assert.equal(sdayChallenger(city(), metar(), at, WRITE + 3 * H).hour, 16);
  assert.equal(why(city({ kind: "low" }), metar(), at), "a low station");
  assert.equal(why(city({ shift: null }), metar(), at), "no station correction");
  assert.equal(why(city({ days: city().days.slice(1) }), metar(), at), "today not on the board");
  const noBlend = city();
  noBlend.days[0].ensemble = null;
  assert.equal(why(noBlend, metar(), at), "today's blend not on the board");
  assert.equal(why(city(), null, at), "no METAR read");
  assert.equal(why(city(), metar({ highF: null }), at), "no METAR read");
  assert.equal(why(city(), metar(), WRITE + 1000), "METAR read after the write");
  assert.equal(why(city(), metar(), WRITE - 91 * 60_000), "METAR read too old");
  assert.equal(why(city(), metar({ dayStart: "2026-12-26T05:00:00.000Z" }), at), "METAR read of another day");
  assert.equal(why(city(), metar({ reports: 5 }), at), "too few reports today");
  assert.equal(sdayChallenger(city(), metar({ reports: 6 }), at, WRITE).why, null);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("writeSettlementDay: one station-hour is written once; a silent station-hour says why once; outside the hours nothing", async () => {
  const sql = await memoryDb();
  const kv = { at: WRITE - 10 * 60_000, rows: [metar(), metar({ station: "KMIA", reports: 2 })] };
  const mia = city({ station: "KMIA" });
  for (const d of mia.days) d.rows.forEach((row) => (row.ticker = row.ticker.replace("TBOS", "TMIA")));
  const board = [city(), mia, city({ station: "KLAX", stdOffset: 8 })];
  const first = await writeSettlementDay(sql, board as never, kv, WRITE);
  assert.match(first, /^settlement day 5; silent 1 \(too few reports today 1\)$/);
  // A later run in the same hour, even one where the reports would now be enough, adds nothing.
  const again = await writeSettlementDay(sql, board as never, { at: WRITE + 20 * 60_000, rows: [metar(), metar({ station: "KMIA" })] }, WRITE + 25 * 60_000);
  assert.equal(again, "settlement day 0");
  const rows = await sql<{ subject: string; slot: string; due: string; quoted: number | null; detail: Record<string, unknown> }>`select subject, slot, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as due, quoted, detail from estimates order by subject`;
  assert.equal(rows.length, 6);
  assert.ok(rows.every((r) => r.slot === "2026-12-27T13"));
  const silent = rows.find((r) => r.subject === "silent:KMIA")!;
  assert.equal(silent.detail.why, "too few reports today");
  const one = rows.find((r) => r.subject.endsWith("B42.5"))!;
  assert.equal(one.due, "2026-12-28T06:59");
  assert.equal(one.quoted, one.detail.oursSday);
  for (const r of rows) assert.ok(!("hit" in r.detail) && !("outcome" in r.detail));
  // KLAX is at 10:07 local: not a write hour, so not even a silent row.
  assert.ok(!rows.some((r) => r.subject.includes("KLAX")));
});

const market = (over: Record<string, unknown>) => ({ ticker: "KXBTC15M-26DEC271315-15", close_time: "2026-12-27T18:15:00Z", title: "BTC price up in next 15 mins?", yes_sub_title: "Target Price: $97,000.00", floor_strike: 97000, status: "active", yes_bid_dollars: "0.6100", yes_ask_dollars: "0.6300", last_price_dollars: "0.6200", ...over });
const SETTLE = "2026-12-27T18:15:00.000Z";

test("btcQuotePath asks for the series' markets closing from two hours back to the window's end, once", () => {
  const path = btcQuotePath(WRITE, SETTLE);
  const min = Math.floor(WRITE / 1000) - 7200, max = Date.parse(SETTLE) / 1000 + 60;
  assert.equal(path, `/markets?series_ticker=KXBTC15M&min_close_ts=${min}&max_close_ts=${max}&limit=20`);
});

test("btcQuoteFields: the window's open market is the quote, settled ones are the exchange's own results, and nothing else", () => {
  const at = WRITE + 1500;
  const answer = { markets: [
    market({}),
    market({ ticker: "KXBTC15M-26DEC271300-00", close_time: "2026-12-27T18:00:00Z", status: "finalized", result: "yes" }),
    market({ ticker: "KXBTC15M-26DEC271245-45", close_time: "2026-12-27T17:45:00Z", status: "finalized", result: "no" }),
    market({ ticker: "KXBTC15M-26DEC271230-30", close_time: "2026-12-27T17:30:00Z", status: "closed", result: "" }),
    // A result on a window that closes after the read is never carried as a past result.
    market({ ticker: "KXBTC15M-26DEC271330-30", close_time: "2026-12-27T18:30:00Z", status: "finalized", result: "yes" }),
  ] };
  const f = btcQuoteFields(answer, SETTLE, at);
  assert.deepEqual(f.kx, { ticker: "KXBTC15M-26DEC271315-15", close: SETTLE, bid: 0.61, ask: 0.63, last: 0.62, strike: 97000, up: true, at: iso(at) });
  assert.deepEqual(f.kxPast.map((p) => [p.ticker.slice(-7), p.result]), [["1245-45", "no"], ["1300-00", "yes"]]);
  assert.equal(f.kxV, "btc15-kx-v1");
  assert.equal(kxChance(f.kx), 0.62);
  // Whole-cent fields, a missing side and a side at the edge.
  const cents = btcQuoteFields({ markets: [market({ yes_bid_dollars: undefined, yes_ask_dollars: undefined, last_price_dollars: undefined, yes_bid: 0, yes_ask: 58, last_price: 57 })] }, SETTLE, at).kx!;
  assert.deepEqual([cents.bid, cents.ask, cents.last], [null, 0.58, 0.57]);
  assert.equal(kxChance(cents), 0.57);
  assert.equal(btcQuoteFields({ markets: [market({ yes_ask_dollars: "1.0000" })] }, SETTLE, at).kx!.ask, null);
  // No market of the window, the window already closed, no list.
  assert.equal(btcQuoteFields({ markets: [market({ close_time: "2026-12-27T18:30:00Z" })] }, SETTLE, at).kxWhy, "no market of the window in the answer");
  assert.equal(btcQuoteFields({ markets: [market({})] }, SETTLE, Date.parse(SETTLE) + 5000).kxWhy, "the window's market already closed");
  assert.equal(btcQuoteFields({ error: "x" }, SETTLE, at).kxWhy, "no market list in the answer");
  assert.equal(isUp("Target Price: $97,000.00", "BTC price up in next 15 mins?"), true);
  assert.equal(isUp("Down", "BTC price down in next 15 mins?"), false);
});

test("btcQuote makes exactly one request through the caller's reader and never throws", async () => {
  const asked: string[] = [];
  const ok = await btcQuote(async (url, ms) => { asked.push(`${url} ${ms}`); return { markets: [market({})] }; }, SETTLE, WRITE, () => WRITE + 900);
  assert.equal(asked.length, 1);
  assert.equal(asked[0], `https://api.elections.kalshi.com/trade-api/v2${btcQuotePath(WRITE, SETTLE)} ${bp4Params.btc.timeoutMs}`);
  assert.equal(ok.kx!.at, iso(WRITE + 900));
  const bad = await btcQuote(async () => { throw new Error("Upstream cooling off after a refusal"); }, SETTLE, WRITE);
  assert.equal(bad.kx, null);
  assert.match(bad.kxWhy!, /^request failed: Upstream cooling off/);
});

test("bp4Check counts the three records by day and reads no outcome", async () => {
  const sql = await memoryDb();
  await writeSettlementDay(sql, [city(), city({ station: "KMIA" })] as never, { at: WRITE - 600_000, rows: [metar(), metar({ station: "KMIA", reports: 1 })] }, WRITE);
  // The row is written now (the store's now() and Date.now() read the same clock, also under the clock-ahead run).
  const now = Date.now();
  const end = iso(Math.ceil(now / 900_000) * 900_000 + 900_000);
  const past = iso(Math.floor(now / 900_000) * 900_000);
  const f = btcQuoteFields({ markets: [market({ close_time: end }), market({ ticker: "KXBTC15M-PAST", close_time: past, result: "yes" })] }, end, now);
  assert.ok(f.kx && f.kxPast.length === 1);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, hit, graded_at) values ('btc15', 'BTC-USD', ${end}, ${end}::timestamptz, 0.6, ${JSON.stringify({ pAbove: 0.6, ...f })}::jsonb, true, now())`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('btc15', 'BTC-USD', 'x2', now(), 0.5, ${JSON.stringify({ pAbove: 0.5, kx: null, kxWhy: "request failed: Upstream 503", kxPast: [], kxV: "btc15-kx-v1" })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('crowd', 'KXRAINLAXM-26DEC-2', '2026-12-26', now(), 0.3, ${JSON.stringify({ group: "Climate", ours: null, oursRain: 0.2, oursWhy: climateOursWhy({ rain: {} }) })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('crowd', 'KXGTEMP-26-T1', '2026-12-26', now(), 0.3, ${JSON.stringify({ group: "Climate", ours: null, oursWhy: climateOursWhy({}) })}::jsonb)`;
  const out = await bp4Check(sql);
  assert.deepEqual(out.sday, [{ day: DAY, hour: "13", rows: 5, stations: 1 }]);
  assert.deepEqual(out.sdaySilent, [{ why: "too few reports today", rows: 1 }]);
  assert.equal(out.btc.length, 1);
  assert.deepEqual({ ...out.btc[0], day: "d" }, { day: "d", rows: 2, asked: 2, quoted: 1, up: 1, within120: 1, pastResults: 1 });
  assert.deepEqual(out.btcWhy, [{ why: "request failed: Upstream 503", rows: 1 }]);
  assert.deepEqual(out.climate, [{ day: "2026-12-26", rows: 2, ours: 0, rain: 1, rain2: 0, why: 2 }]);
  assert.doesNotMatch(JSON.stringify(out), /"hit"|outcome|pAbove|"yes"/);
  const reader = code("./check.server.ts");
  const fn = reader.slice(reader.indexOf("export async function bp4Check"));
  for (const banned of ["hit", "outcome", "graded_at", "pAbove", "->>'result'", "oursSday"]) assert.ok(!fn.includes(banned), `bp4Check names ${banned}`);
});

test("Climate rows with no chance of our own say why, in the site's plain words", () => {
  assert.match(climateOursWhy({ rain: { byTicker: {} } }), /^rain: our chances are the registered rain-month challengers/);
  assert.equal(climateOursWhy({}), "no chance of our own on this card: the price only");
  for (const w of [climateOursWhy({ rain: 1 }), climateOursWhy({})]) assert.doesNotMatch(w, /Infinity|NaN|undefined/);
});

test("the wiring: the btc15 row spreads the quote, the step moved to the bets lane, the settlement-day step and record are declared", async () => {
  const ledger = code("../ledger.server.ts");
  const btc = ledger.slice(ledger.indexOf("async function collectBtc"), ledger.indexOf("async function collectNfl"));
  assert.match(btc, /btcQuote\(\(url, ms\) => getJson\(url, ms, "other", "btc quote"\)\.then\(hear\), pulse\.settle\)/);
  assert.match(btc, /secondsLeft: left, \.\.\.quote \}/);
  assert.match(btc, /catch/);
  // The step's note never carries kxWhy's words (a "failed" or "refused" note fails the whole step).
  const { FAILED_NOTE } = await import("../collector-budget.ts");
  for (const note of ["btc 1 (exchange quote stored)", "btc 1 (no exchange quote this time; the row says why)"]) {
    assert.ok(btc.includes(note.slice(5)), note);
    assert.ok(!FAILED_NOTE.test(note), note);
  }
  assert.doesNotMatch(btc, /return `[^`]*kxWhy/);
  assert.match(ledger, /"weather settlement day": \(\) => collectSettlementDay\(sql\)/);
  assert.match(ledger, /card\.group === "Climate" && row\.ours == null \? \{ oursWhy: climateOursWhy\(card\) \}/);
  const { STEP_PLAN, EXCHANGE_HOSTS } = await import("../jobs/lanes.ts");
  assert.equal(STEP_PLAN.btc.lane, "bets");
  assert.ok(STEP_PLAN.btc.hosts.includes("api.elections.kalshi.com") && EXCHANGE_HOSTS.includes("api.elections.kalshi.com"));
  assert.equal(STEP_PLAN["weather settlement day"].lane, "bets");
  const { RECORD_ONLY_KINDS, KIND_LINKS } = await import("../call-scorecard.ts");
  assert.ok(RECORD_ONLY_KINDS.has("wx-sday"));
  assert.deepEqual(KIND_LINKS["wx-sday"].steps, ["weather settlement day"]);
  const { CADENCE_HOURS } = await import("../health-daily.ts");
  assert.equal(CADENCE_HOURS["wx-sday"], 30);
  const jobs = code("../../routes/api/jobs.ts");
  const route = jobs.slice(jobs.indexOf('modeArg === "bp4-check"'), jobs.indexOf('modeArg === "models8-exam-check"'));
  assert.match(route, /tickWindowOpen/);
  assert.match(route, /bp4Check/);
});

test("the frozen figures are the registered ones", () => {
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<{ id: string; rule?: string; data?: string }> };
  const sday = reg.entries.find((e) => e.id === bp4Params.sday.registerId)!;
  assert.ok(sday, "registered");
  assert.match(sday.rule!, /13, 14, 15 or 16/);
  assert.match(sday.rule!, /at most 90 minutes/);
  assert.match(sday.rule!, /at least 6 reports/);
  assert.match(sday.rule!, /\[0\.01, 0\.99\]/);
  assert.deepEqual([...bp4Params.sday.hours], [13, 14, 15, 16]);
  assert.equal(bp4Params.sday.maxObsAgeMin, 90);
  assert.equal(bp4Params.sday.minReports, 6);
  const btc = reg.entries.find((e) => e.id === bp4Params.btc.registerId)!;
  assert.match(btc.data!, /min_close_ts=<write - 2 h>&max_close_ts=<window end \+ 60 s>&limit=20/);
  assert.match(btc.data!, /6 s timeout/);
  assert.equal(bp4Params.btc.lookBackSec, 7200);
  assert.equal(bp4Params.btc.closeSlackSec, 60);
  assert.equal(bp4Params.btc.timeoutMs, 6000);
});
