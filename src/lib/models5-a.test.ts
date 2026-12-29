// models5 stage A: the conformal asset ranges, the weekly stock row with the drawer's chances, the chance record's
// registered rules, the one-line switch, and the collector wiring. Store tests run on PGlite.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASSET_CLASS, assetRange, barsAfter, ownThird } from "./conformal-assets.ts";
import type { FrozenTable } from "./conformal.ts";
import { ASSETS_FWD_ID, HORIZONS_FWD_ID, SHOWN_ID, gradeStockDay, rangeRow, stockDay, type Closes } from "./range-record.ts";
import { BTC_RULE, FORWARD_FROM, BTC_ID, asTable, isUpQuestion, readChance, scoreBtc, scoreExchange, type BtcRow } from "./chance-record.ts";
import { tableMap } from "./chance-table.ts";
import { USE_CALIBRATED_READING, readingFor, NO_DIRECTION } from "./chance-reading.ts";
import { neweyWestT } from "./harness.ts";
import { STEP_PLAN } from "./jobs/lanes.ts";
import { nextSession } from "./nyse-calendar.ts";
import { swing2Results } from "./swing2-results.ts";
import { revgrowthResults } from "./revgrowth-results.ts";
import { m5Assets, m5Stocks } from "./models5-ranges-results.ts";
import { NO_FORWARD_RECORD, CHANCE_KINDS } from "./call-scorecard.ts";
import { rangeHistory } from "./models5-summary.ts";

const nw = (xs: number[], lag: number) => { const r = neweyWestT(xs, lag); return { mean: r.mean, t: r.t ?? 0 }; };
const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; registeredAt?: string }> }).entries;

function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test("every models5 entry the code names is registered, and the new forward entries were registered before this code", () => {
  for (const id of [SHOWN_ID, ASSETS_FWD_ID, HORIZONS_FWD_ID, BTC_ID, "2026-12-13-m5-btc15-vs-exchange-forward", "2026-12-12-m5-chance-table-forward", "2026-12-12-m5-conformal-stocks-forward"]) assert.ok(register.some((e) => e.id === id), `${id} is registered`);
  for (const [id, from] of Object.entries(FORWARD_FROM)) assert.equal(register.find((e) => e.id === id)?.registeredAt, from, `${id}: forward rows count from its registration`);
});

test("conformal asset range: own-history third, bars ahead, and the frozen table's arithmetic", () => {
  assert.equal(ASSET_CLASS["us-stock-funds"], "stock funds");
  assert.equal(ASSET_CLASS.crypto, "coins");
  assert.equal(barsAfter("2026-12-11", 5, "crypto"), "2026-12-16");
  assert.equal(barsAfter("2026-12-11", 5, "fx"), "2026-12-18");
  let d = "2026-12-11";
  for (let i = 0; i < 5; i++) d = nextSession(d);
  assert.equal(barsAfter("2026-12-11", 5, "fund"), d);
  const R = rng(7);
  const n = 800;
  const ret = Float64Array.from({ length: n }, (_, i) => (R() - 0.5) * (i > n - 60 ? 0.08 : 0.02));
  assert.equal(ownThird(ret), "wild", "a recent swing four times the usual is in the wild third");
  assert.equal(ownThird(ret.subarray(0, 500)), null, "under 561 moves there is no third");
  const table = m5Assets.horizons.find((h) => h.h === 5)!.frozen as unknown as FrozenTable;
  const closes = Array.from({ length: n }, () => 100);
  const dates = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2023, 0, 1) + i * 86400_000).toISOString().slice(0, 10));
  const a = assetRange({ cls: "crypto", kind: "crypto", dates, ret, closes, table })!;
  assert.equal(a.group, "coins|wild");
  const r80 = a.ranges.find((r) => r[0] === 0.8)!;
  const e = (table.groups["coins|wild"] ?? table.pooled).edges.find((x) => x.level === 0.8)!;
  assert.ok(Math.abs(r80[2] / r80[1] - e.hi / e.lo) < 1e-9, "the edges are the table's, scaled by one sigma");
  assert.ok(r80[3] < 100 && r80[4] > 100);
  assert.equal(a.target, barsAfter(dates[n - 1], 5, "crypto"));
  assert.equal(assetRange({ cls: "us-long", kind: "fund", dates, ret, closes, table }), null, "a class the test did not cover has no range");
});

test("rangeRow: a conformal asset row carries its own forward entry, group and table date", () => {
  const r = rangeRow({ model: "conformal-asset", market: "SPY", horizon: "5 bars", origin: "2026-12-11", target: "2026-12-18", period: "2026-12-11", originValue: 600, ranges: [[0.8, -0.03, 0.03]], now: "2026-12-12T00:00:00Z", group: "stock funds|calm", tableThrough: "2026-12-04" })!;
  assert.equal(r.detail.test, ASSETS_FWD_ID);
  assert.equal(r.detail.group, "stock funds|calm");
  assert.equal(r.subject, "conformal-asset:SPY:5 bars");
  const old = rangeRow({ model: "xasset", market: "TLT", horizon: "week", origin: "2026-12-11", target: "2026-12-18", period: "2026-W51", originValue: 90, ranges: [[0.8, -0.02, 0.02]], now: "2026-12-12T00:00:00Z" })!;
  assert.equal(old.detail.test, SHOWN_ID);
  assert.equal(old.detail.group, undefined);
});

test("weekly stock row: the drawer's hit5 and dd5 are written and graded on closes, as the history test defined them", () => {
  const days: string[] = ["2026-06-01"];
  while (days.length < 160) days.push(nextSession(days[days.length - 1]));
  const iD = 130, day = days[iD];
  const series = new Map<string, Closes>();
  const R = rng(3);
  const syms = Array.from({ length: 30 }, (_, k) => `S${k}`);
  syms.forEach((s, k) => {
    const c: number[] = [];
    let x = 50;
    for (let i = 0; i < days.length; i++) {
      x *= 1 + (R() - 0.5) * 0.02;
      // After D: S0 climbs 1% a session (reaches +5%), S1 falls 1% a session (reaches -5%), the rest stay flat.
      c.push(i <= iD ? x : k === 0 ? c[iD] * (1 + 0.01 * (i - iD)) : k === 1 ? c[iD] * (1 - 0.01 * (i - iD)) : c[iD]);
    }
    series.set(s, { d: days, c });
  });
  const drawer = new Map(syms.map((s) => [s, { lo: -0.1, hi: 0.1, swing: 0.08, hit5: 0.4, dd5: 0.3 }]));
  const detail = stockDay({ day, series, earnings: new Map(), windowEnd: { h5: days[iD + 5], h20: days[iD + 20] }, tables: null, drawer, now: "2026-12-13T18:00:00Z" });
  assert.ok(detail.tests.includes(HORIZONS_FWD_ID));
  assert.equal(detail.conformal, false, "no tables: only the drawer's figures");
  assert.equal(detail.rows.length, 30);
  assert.deepEqual(detail.rows[0].slice(11), [0.4, 0.3]);
  const out = gradeStockDay(detail, series, days[iD + 5], days[iD + 20]);
  const by = new Map(out.chances!.map((c) => [c[0], c]));
  assert.deepEqual(by.get("S0")!.slice(1), [0.4, 1, 0.3, 0]);
  assert.deepEqual(by.get("S1")!.slice(1), [0.4, 0, 0.3, 1]);
  assert.deepEqual(by.get("S2")!.slice(1), [0.4, 0, 0.3, 0]);
  assert.equal(out.drawer.n, 30);
});

test("chance record: S reads flat on its registered table; G does not; the forward rule waits for 300 rows over 20 periods", () => {
  const S = asTable(swing2Results.ensemble.calibration as unknown as Array<{ n: number; meanP: number; rate: number }>);
  const G = asTable(revgrowthResults.scored!.entries.a.all.deciles);
  const s = readChance("S", S, [], nw);
  assert.equal(s.flat, true, "every tenth saw 23 to 32 in 100");
  assert.ok(s.groupRate! > 0.25 && s.groupRate! < 0.3);
  assert.equal(readChance("G", G, [], nw).flat, false);
  const rows = Array.from({ length: 299 }, (_, i) => ({ unit: `u${i % 25}`, issued: 0.3, y: (i % 5 === 0 ? 1 : 0) as 0 | 1 }));
  assert.equal(readChance("G", G, rows, nw).forward.verdict, "too few to tell");
});

test("the one-line switch: the flat swing chance leads with the group's rate; a chance with a shaped table keeps its number", () => {
  assert.equal(USE_CALIBRATED_READING, true, "default on (coordinator's decision 2026-12-13)");
  const S = asTable(swing2Results.ensemble.calibration as unknown as Array<{ n: number; meanP: number; rate: number }>);
  const r = readingFor({ issued: 0.58, table: S, what: "reach the target first", testWords: "did not pass" });
  assert.equal(r.lead, "group rate");
  assert.match(r.says, new RegExp(NO_DIRECTION));
  assert.ok(Math.abs(r.issued - 0.58) < 1e-12, "the issued number is kept");
  const G = asTable(revgrowthResults.scored!.entries.a.all.deciles);
  const g = readingFor({ issued: 0.31, table: G, what: "grow", testWords: "did not pass" });
  assert.equal(g.lead, "issued");
  assert.match(g.history ?? "", /it happened 20 in 100/);
  assert.equal(tableMap(S)!.flat, true);
});

test("Bitcoin against the price-so-far rule: q is the earlier rows' rate, 0.5 until 50; rows before the entry and ties are apart", () => {
  const from = Date.parse(FORWARD_FROM[BTC_ID]);
  const rows: BtcRow[] = [];
  rows.push({ slot: "x", madeAt: new Date(from - 60_000).toISOString(), pAbove: 0.9, price: 2, line: 1, above: true, inRange: true });
  for (let i = 0; i < 120; i++) rows.push({ slot: `s${i}`, madeAt: new Date(from + i * 900_000).toISOString(), pAbove: i % 2 ? 0.8 : 0.3, price: i % 2 ? 101 : 99, line: i === 7 ? 101 : 100, above: i % 2 === 1, inRange: i % 3 !== 0 });
  const b = scoreBtc(rows, nw);
  assert.equal(b.before, 1);
  assert.equal(b.leftOut, 1, "a row with the price on the line is left out");
  assert.equal(b.n, 119);
  assert.equal(b.ruleWon, 1, "the price-so-far side won every window here");
  assert.equal(b.verdict, "too few to tell", `read at ${BTC_RULE.readAt}`);
  assert.ok(Math.abs(b.brierRule! - (50 * 0.25) / 119) < 1e-12, "0.5 for the first 50 rows, then the earlier rows' rate (1 here)");
  assert.equal(b.inRange.n, 120);
});

test("Bitcoin against the price-so-far rule is read on the first 1,000 rows: later ones change nothing (algo21)", () => {
  const from = Date.parse(FORWARD_FROM[BTC_ID]);
  const row = (i: number, right: boolean): BtcRow => { const above = (i * 7) % 11 < 5; return { slot: `s${i}`, madeAt: new Date(from + i * 900_000).toISOString(), pAbove: above === right ? 0.8 : 0.2, price: i % 3 ? 101 : 99, line: 100, above, inRange: true }; };
  const good = Array.from({ length: 1000 }, (_, i) => row(i, true)), after = Array.from({ length: 400 }, (_, i) => row(1000 + i, false));
  assert.equal(scoreBtc(good.slice(0, 999), nw).verdict, "too few to tell");
  const [at, later] = [scoreBtc(good, nw), scoreBtc([...after, ...good], nw)];
  assert.notEqual(at.verdict, "too few to tell");
  assert.deepEqual([later.n, later.verdict, later.gain, later.t, later.line], [1000, at.verdict, at.gain, at.t, at.line]);
});

test("Bitcoin against the exchange: nothing paired is 'not yet run'; the read waits for 500 pairs", () => {
  assert.equal(scoreExchange([], {}, nw).verdict, "not yet run");
  assert.match(scoreExchange([], {}, nw).line, /Untested against the exchange price/);
  const pairs = Array.from({ length: 600 }, (_, i) => ({ slot: `s${i}`, pAbove: i % 2 ? 0.9 : 0.1, quote: 0.5, yes: i % 2 === 1, siteAbove: i % 2 === 1 }));
  const x = scoreExchange(pairs, {}, nw);
  assert.equal(x.verdict, "passed");
  assert.equal(x.disagree, 0);
  assert.ok(isUpQuestion("Up", "Bitcoin price up in next 15 mins?"));
  assert.ok(!isUpQuestion("Down", "Bitcoin price down in next 15 mins?"));
});

test("collector wiring: both steps planned in the grade lane, the chance step asks no host, both in the collector", () => {
  assert.equal(STEP_PLAN["range record"].lane, "grade");
  assert.deepEqual(STEP_PLAN["range record"].hosts, ["query1.finance.yahoo.com"]);
  assert.deepEqual(STEP_PLAN["chance record"].hosts, []);
  const ledger = readFileSync(new URL("./ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /"range record": async \(until\) => \(await import\("@\/lib\/range-record\.server"\)\)\.runRangeRecord\(sql, until\)/);
  assert.match(ledger, /"chance record": async \(\) => \(await import\("@\/lib\/chance-record\.server"\)\)\.runChanceRecord\(sql\)/);
  const pt = readFileSync(new URL("./price-target.server.ts", import.meta.url), "utf8");
  assert.match(pt, /writeOwnRange\(sql, symbol, view\.own, now\)/, "a stock's 12-month range is written when its page is read");
});

test("scorecard: the recorded ranges left the no-record list; the Bitcoin record names its entry; history blocks carry the survivor limit", () => {
  assert.ok(!NO_FORWARD_RECORD.some((n) => /12-month price range|Weekly and monthly 80-in-100/.test(n.reading)));
  assert.equal(CHANCE_KINDS.find((c) => c.kind === "btc15")!.registerId, BTC_ID);
  const h = rangeHistory({ stocks: m5Stocks, assets: m5Assets, price12m: m5Stocks });
  assert.match(h[0].trust, /listed today only/);
  assert.doesNotMatch(h[1].trust, /listed today only/);
  assert.match(h[0].says, /5 sessions ahead: said 80 in 100, held 79 in 100 of 519,749/);
});

// ------------------------------------------------------------------ the store

async function db() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, volume double precision, adj_factor double precision not null default 1, source text not null default '', read_at timestamptz not null default now(), primary key (symbol, day));
    create table bets (venue text not null, id text not null, event_id text not null default '', event text not null default '', outcome text not null default '', category text not null default '', price double precision, bid double precision, ask double precision, closes_at timestamptz, primary key (venue, id));
    create table bet_snaps (venue text not null, id text not null, at timestamptz not null, price double precision, bid double precision, ask double precision, src text not null default 'list', primary key (venue, id, at));
    create table bet_ticks (venue text not null, id text not null, at timestamptz not null, bid double precision, ask double precision, bid_size double precision, ask_size double precision, pair text not null default '', primary key (venue, id, at));
    create table bet_results (venue text not null, id text not null, yes boolean, checked_at timestamptz not null default now(), primary key (venue, id));`);
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  };
  const sql = Object.assign(tag, { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  return { pg, sql };
}

test("store: the week's stock row is written once with conformal ranges and the drawer's chances, graded 20 sessions on, read by the chance record", async () => {
  const { pg, sql } = await db();
  const { writeStockDay, gradeStockDays, buildRecord } = await import("./range-record.server.ts");
  const { buildChanceRecord } = await import("./chance-record.server.ts");
  // D is a Friday; 130 sessions before it and 20 after.
  const D = "2026-11-20";
  const days: string[] = [D];
  for (let i = 0; i < 130; i++) { let t = Date.parse(`${days[0]}T00:00:00Z`) - 86400_000; while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400_000; days.unshift(new Date(t).toISOString().slice(0, 10)); }
  const iD = days.length - 1;
  for (let i = 0; i < 20; i++) days.push(nextSession(days[days.length - 1]));
  const syms = Array.from({ length: 520 }, (_, k) => `T${String(k).padStart(3, "0")}`);
  const R = rng(11);
  const path = new Map<string, number[]>();
  for (const [k, s] of syms.entries()) {
    const c: number[] = [];
    let x = 20 + 30 * R();
    const sd = 0.005 + 0.03 * (k / syms.length);
    for (let i = 0; i < days.length; i++) { x *= Math.exp((R() - 0.5) * 2 * sd); c.push(Math.round(x * 1e4) / 1e4); }
    path.set(s, c);
  }
  const insertUpTo = async (from: number, to: number) => {
    for (let j = 0; j < syms.length; j += 130) {
      const rows: string[] = [];
      for (const s of syms.slice(j, j + 130)) for (let i = from; i <= to; i++) rows.push(`('${s}','${days[i]}',${path.get(s)![i]})`);
      await pg.exec(`insert into closes_daily (symbol, day, close) values ${rows.join(",")}`);
    }
  };
  await insertUpTo(0, iD);
  await pg.query(`insert into kv (key, value) values ('swing2-today', $1)`, [JSON.stringify({ day: D, rows: syms.slice(0, 40).map((s, k) => ({ s, ret: { lo: -0.12, hi: 0.12 }, swing20: 0.09, horizons: { hit5: 0.2 + k / 100, dd5: 0.3 } })) })]);
  await pg.query(`insert into kv (key, value) values ('catalysts-next', $1)`, [JSON.stringify({ recs: { T000: { e: [days[iD + 3], "a", 1] } } })]);
  const fri = Date.parse(`${D}T22:00:00Z`);
  const note = await writeStockDay(sql, fri);
  assert.match(note, /written \(520 stocks; 40 with the swing drawer's interval\)/, note);
  assert.match(await writeStockDay(sql, fri), /already written/);
  const [row] = (await pg.query<{ detail: { conformal: boolean; rows: unknown[][]; tableThrough: { h20: string } } }>(`select detail from estimates where kind = 'm5-stock-ranges-day'`)).rows;
  assert.equal(row.detail.conformal, true, "the history test passed, so conformal ranges are written");
  assert.equal(row.detail.tableThrough.h20, m5Stocks.horizons.find((h) => h.h === 20)!.frozen!.through);
  const t0 = row.detail.rows.find((r) => r[0] === "T000")!;
  assert.match(String(t0[2]), /^report\|/, "an earnings date inside 5 sessions puts the stock in the report table");
  assert.equal(t0[11], 0.2);
  // Not graded before its 20th session's closes are stored.
  const later = Date.parse(`${days[iD + 20]}T23:00:00Z`) + 3600_000;
  assert.match(await gradeStockDays(sql, later), /waiting for closes/);
  await insertUpTo(iD + 1, iD + 20);
  assert.match(await gradeStockDays(sql, later), /graded 1/);
  const rec = await buildRecord(sql, later);
  const c20 = rec.models.find((m) => m.id === "conformal-20")!;
  assert.equal(c20.graded, 520);
  assert.ok(c20.held! > 0.6 && c20.held! < 0.98, `held ${c20.held}`);
  assert.equal(rec.models.find((m) => m.id === "drawer-interval")!.graded, 40);
  const ch = await buildChanceRecord(sql, later);
  const h5 = ch.chances.find((c) => c.id === "H5")!;
  assert.equal(h5.forward.n, 40, "the drawer's hit5 for the 40 stocks the swing step read");
  assert.equal(ch.exchange.verdict, "not yet run");
  assert.deepEqual(ch.notes, []);
});

test("store: Bitcoin windows pair with a stored exchange quote for the same window, within 120 seconds, up questions only", async () => {
  const { pg, sql } = await db();
  const { buildChanceRecord } = await import("./chance-record.server.ts");
  const base = Date.parse("2026-12-14T00:00:00Z");
  for (let i = 0; i < 3; i++) {
    const settle = new Date(base + (i + 1) * 900_000).toISOString();
    const made = new Date(base + i * 900_000 + 300_000).toISOString();
    await pg.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit, outcome) values ('btc15','BTC-USD',$1,$2,$5,0.7,$3,now(),true,$4)`, [settle, made, JSON.stringify({ pAbove: 0.7, price: 101, line: 100 }), JSON.stringify({ above: true, inRange: true }), settle]);
    const id = `KXBTC15M-${i}`;
    await pg.query(`insert into bets (venue, id, event, outcome, closes_at) values ('kalshi', $1, 'Bitcoin price up in next 15 mins?', $2, $3)`, [id, i === 2 ? "Down" : "Up", settle]);
    await pg.query(`insert into bet_results (venue, id, yes) values ('kalshi', $1, true)`, [id]);
    // Window 0: a quote 30 s from the estimate; window 1: only one 10 minutes away.
    await pg.query(`insert into bet_snaps (venue, id, at, price, bid, ask) values ('kalshi', $1, $2, 0.6, 0.58, 0.62)`, [id, new Date(Date.parse(made) + (i === 1 ? 600_000 : 30_000)).toISOString()]);
  }
  const ch = await buildChanceRecord(sql, base + 3_600_000);
  assert.equal(ch.exchange.paired, 1);
  assert.equal(ch.exchange.leftOut["no stored quote within 120 seconds"], 1);
  assert.equal(ch.exchange.leftOut["not an up question"], 1);
  assert.ok(Math.abs(ch.exchange.brierExchange! - 0.16) < 1e-9, "the mid of the stored bid and ask");
  assert.equal(ch.btc.n, 3);
});

test("conformal.ts: finite-sample ranks, plain baseline, adaptive step, interval score, EWMA through t only", async () => {
  const { conformalBounds, plainBounds, adaptStep, intervalScore, ewmaVariance, liveRange } = await import("./conformal.ts");
  const s = Float64Array.from({ length: 99 }, (_, i) => i + 1); // 1..99
  // n = 99, alpha 0.2: lower rank floor(100 x 0.1) = 10, upper rank ceil(100 x 0.9) = 90.
  assert.deepEqual(conformalBounds(s, 0.2), { lo: 10, hi: 90, n: 99 });
  assert.equal(conformalBounds(Float64Array.from([1, 2, 3]), 0.2), null, "too few for the rank asked: no range, not a narrower one");
  assert.ok(Math.abs(plainBounds(s, 0.2)!.lo - 10.8) < 1e-9);
  assert.ok(Math.abs(adaptStep(0.2, 0.3, 0.2, 0.02) - 0.198) < 1e-12, "more misses than asked: a smaller miss rate, a wider range");
  assert.equal(adaptStep(0.5, 0, 0.2, 1), 0.6, "clamped at 0.6");
  assert.equal(intervalScore(-1, 1, 0, 0.2), 2);
  assert.equal(intervalScore(-1, 1, 2, 0.2), 2 + 10);
  const v = ewmaVariance(Float64Array.from({ length: 25 }, (_, i) => (i === 24 ? 1 : 0.01)));
  assert.ok(v[23] < 0.001 && v[24] > 0.05, "the newest move enters at t, not before");
  const table = { horizon: 4, through: "2026-01-01", minGroup: 100, pooled: { n: 500, edges: [{ level: 0.8, lo: -1, hi: 1 }] }, groups: { thin: { n: 10, edges: [{ level: 0.8, lo: -3, hi: 3 }] } } };
  const r = liveRange(table, "thin", 100, 0.01, 0.8)!;
  assert.equal(r.fromPooled, true, "a thin group reads the pooled table");
  assert.ok(Math.abs(r.high - 100 * Math.exp(0.02)) < 1e-9);
});

test("chance-table.ts: pooled adjacent violators, flat tables, and the forward rule's verdicts", async () => {
  const { tableMap, scoreTableForward, historyLine } = await import("./chance-table.ts");
  const m = tableMap([{ said: 0.1, happened: 0.3, n: 10 }, { said: 0.2, happened: 0.2, n: 10 }, { said: 0.5, happened: 0.6, n: 20 }])!;
  assert.equal(m.knots.length, 2, "the first two rows pool: happened falls");
  assert.ok(Math.abs(m.knots[0].happened - 0.25) < 1e-12);
  assert.equal(m.apply(0), 0.25);
  assert.equal(m.apply(1), 0.6);
  assert.equal(m.flat, false);
  assert.match(historyLine([{ said: 0.58, happened: 0.3, n: 24847 }], 0.55)!, /when it said about 58 in 100, it happened 30 in 100 \(24,847 cases\)/);
  const table = [{ said: 0.2, happened: 0.1, n: 100 }, { said: 0.8, happened: 0.9, n: 100 }];
  const R = rng(5);
  const rows = Array.from({ length: 400 }, (_, i) => { const p = i % 2 ? 0.8 : 0.2; const q = tableMap(table)!.apply(p); return { unit: `u${i % 30}`, issued: p, y: (R() < q ? 1 : 0) as 0 | 1 }; });
  const f = scoreTableForward(rows, table, nw);
  assert.equal(f.n, 400);
  assert.ok(f.gain! > 0, "the mapped chance scores better when outcomes follow the table");
  const flat = scoreTableForward(rows, [{ said: 0.2, happened: 0.3, n: 100 }, { said: 0.8, happened: 0.31, n: 100 }], nw);
  assert.equal(flat.verdict, "flat");
});
