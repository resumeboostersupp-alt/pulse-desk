// bets13: the Kalshi 91-99c maker test's recorder (register 2026-12-08-kalshi-dear-maker-tapes-forward with
// 2026-12-22-bets13-kalshi-dear-maker-recorder-rules). Pure rules on made-up markets and tapes, and one end-to-end run
// against an in-memory Postgres with every migration and a made-up Kalshi (no network).
//   node --experimental-strip-types --test src/lib/bets13/maker.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { capOrders, fillOf, H9_SERIES, MAKER_ID, MAKER_RULE, MAKER_RULES_ID, makerFee, makerStatus, nyParts, parseMarketsPage, qualifies, roundedFee, sampleDay, scheduleFor, type GradedOrder, type ListedMarket } from "./maker.ts";
import { migratedDb } from "../test-pglite.ts";
import { runMakerJob, type MakerDeps } from "./maker.server.ts";

const H = 3600_000;
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries;

test("the entry and its recorder rules are registered, the rules before this code", () => {
  const ids = register.map((e) => e.id);
  const at = ids.indexOf(MAKER_RULES_ID);
  assert.ok(ids.indexOf(MAKER_ID) >= 0 && at > ids.indexOf(MAKER_ID));
  const rules = register[at] as { amends: string; rule: Record<string, string> };
  assert.equal(rules.amends, MAKER_ID);
  assert.match(rules.rule.sampling, /14:00 New York/);
  assert.match(rules.rule.sampling, /91 to 99 cents/);
  assert.match(rules.rule.series, /105 series/);
  assert.match(rules.rule.fee, /0\.0175 x max\(1, fee_multiplier\)/);
  assert.equal(MAKER_RULE.capPerDay, 300);
  assert.equal(MAKER_RULE.judgeFills, 1000);
  assert.equal(MAKER_RULE.judgeSeriesDays, 40);
  assert.equal(MAKER_RULE.tooFew, 300);
});

test("H9's fixed list: 105 series, 18 crypto, 73 economic, 14 weather", () => {
  assert.equal(H9_SERIES.size, 105);
  const n = (c: string) => [...H9_SERIES.values()].filter((x) => x === c).length;
  assert.deepEqual([n("crypto"), n("economic"), n("weather")], [18, 73, 14]);
  assert.equal(H9_SERIES.get("KXHIGHNY"), "weather");
  assert.equal(H9_SERIES.get("KXBTCD"), "crypto");
  assert.ok(!H9_SERIES.has("KXNFLGAME"));
});

test("New York days and the 2 pm sample", () => {
  const t = Date.parse("2026-12-22T19:05:00Z"); // 14:05 New York (EST)
  assert.deepEqual(nyParts(t), { day: "2026-12-22", hour: 14, minute: 5 });
  assert.equal(sampleDay(t, null), "2026-12-22");
  assert.equal(sampleDay(t, "2026-12-22"), null, "once a day");
  assert.equal(sampleDay(t - 2 * H, null), null, "not before 14:00 New York");
  assert.equal(sampleDay(Date.parse("2027-07-01T18:30:00Z"), "2027-06-30"), "2027-07-01", "summer time: 14:30 EDT");
});

test("eligibility: H9 series, open, whole-cent bid 91-99, 24 hours or more, crypto only at the 5 pm New York close", () => {
  const read = Date.parse("2026-12-22T19:05:00Z");
  const m = (over: Partial<ListedMarket>): ListedMarket => ({ ticker: "KXHIGHNY-26DEC24-B40", event: "KXHIGHNY-26DEC24", yesBid: 0.95, closeAt: read + 30 * H, status: "active", ...over });
  assert.ok(qualifies(m({}), read));
  assert.ok(qualifies(m({ yesBid: 0.91 }), read) && qualifies(m({ yesBid: 0.99 }), read));
  assert.ok(!qualifies(m({ yesBid: 0.9 }), read) && !qualifies(m({ yesBid: 1 }), read));
  assert.ok(!qualifies(m({ yesBid: 0.955 }), read), "whole cents only");
  assert.ok(!qualifies(m({ closeAt: read + 23.9 * H }), read), "24 hours or more");
  assert.ok(!qualifies(m({ status: "closed" }), read));
  assert.ok(!qualifies(m({ event: "KXNFLGAME-X", ticker: "KXNFLGAME-X-A" }), read), "not an H9 series");
  const fivePm = Date.parse("2026-12-24T22:00:00Z"); // 17:00 EST
  assert.ok(qualifies(m({ event: "KXBTCD-26DEC2417", ticker: "KXBTCD-26DEC2417-T90000", closeAt: fivePm }), read));
  assert.ok(!qualifies(m({ event: "KXBTCD-26DEC2416", ticker: "KXBTCD-26DEC2416-T90000", closeAt: fivePm - H }), read), "an hourly crypto event is not a daily close");
});

test("the markets page: dollars or cents, the cursor", () => {
  const p = parseMarketsPage({ cursor: "abc", markets: [{ ticker: "A-1", event_ticker: "A", yes_bid_dollars: "0.9400", close_time: "2026-12-24T05:00:00Z", status: "active" }, { ticker: "B-1", yes_bid: 92, status: "active" }, { nope: 1 }] });
  assert.equal(p.cursor, "abc");
  assert.equal(p.markets.length, 2);
  assert.equal(p.markets[0].yesBid, 0.94);
  assert.equal(p.markets[1].yesBid, 0.92);
  assert.equal(p.markets[1].event, "B-1");
  assert.equal(p.markets[1].closeAt, null);
});

test("the day's cap keeps the lowest hashes, the same set whatever the order", () => {
  const xs = Array.from({ length: 10 }, (_, i) => ({ ticker: `T${i}`, nyDay: "2026-12-22" }));
  const a = capOrders(xs, 4);
  const b = capOrders([...xs].reverse(), 4);
  assert.equal(a.capped, 6);
  assert.deepEqual(a.kept.map((x) => x.ticker).sort(), b.kept.map((x) => x.ticker).sort());
  assert.equal(capOrders(xs, 20).capped, 0);
});

test("the fee: designated series pay 0.0175 p(1-p) (x a multiplier above 1), others nothing, the higher case when unknown", () => {
  const p = 0.95;
  const base = 0.0175 * p * (1 - p);
  assert.deepEqual(makerFee(p, { day: "2026-12-22", feeType: "quadratic", multiplier: 1 }), { fee: 0, assumed: false });
  assert.deepEqual(makerFee(p, { day: "2026-12-22", feeType: "quadratic_with_maker_fees", multiplier: 1 }), { fee: base, assumed: false });
  assert.ok(Math.abs(makerFee(p, { day: "2026-12-22", feeType: "quadratic_with_maker_fees", multiplier: 0.5 }).fee - base) < 1e-12, "a multiplier under 1 does not lower it");
  assert.ok(Math.abs(makerFee(p, { day: "2026-12-22", feeType: "quadratic_with_maker_fees", multiplier: 2 }).fee - 2 * base) < 1e-12);
  assert.deepEqual(makerFee(p, null), { fee: base, assumed: true });
  assert.deepEqual(makerFee(p, { day: "2026-12-22", feeType: "flat", multiplier: 1 }), { fee: base, assumed: true });
  assert.equal(roundedFee(base), 0.01);
  assert.equal(roundedFee(0), 0);
  const fees = [{ day: "2026-12-20", feeType: "quadratic", multiplier: 1 }, { day: "2026-12-23", feeType: "quadratic_with_maker_fees", multiplier: 1 }];
  assert.equal(scheduleFor(fees, "2026-12-22")?.day, "2026-12-20", "the nearest earlier day");
  assert.equal(scheduleFor(fees, "2026-12-23")?.day, "2026-12-23");
  assert.equal(scheduleFor(fees, "2026-12-19"), null);
});

test("the fill: strictly after placement, at or before the close; through = strictly below the price", () => {
  const o = { placedAt: 1000, price: 0.95 };
  assert.deepEqual(fillOf(o, 5000, [{ at: 900, yesPrice: 0.9 }, { at: 1500, yesPrice: 0.95 }, { at: 2000, yesPrice: 0.94 }, { at: 6000, yesPrice: 0.5 }]), { through: 2000, at: 1500 });
  assert.deepEqual(fillOf(o, 5000, [{ at: 1000, yesPrice: 0.9 }]), { through: null, at: null }, "a trade at the placement instant is not later");
  assert.deepEqual(fillOf(o, 5000, [{ at: 1200, yesPrice: 0.96 }]), { through: null, at: null });
});

const day = Date.parse("2026-01-05T15:00:00Z");
function graded(i: number, won: boolean, over: Partial<GradedOrder> = {}): GradedOrder {
  const close = day + (i % 60) * 24 * H + 30 * H;
  return { ticker: `KXHIGHNY-E${i}-B`, event: `KXHIGHNY-E${i}`, series: i % 2 ? "KXHIGHNY" : "KXHIGHCHI", category: "weather", nyDay: "2026-01-05", price: 0.93, placedAt: close - 30 * H, closeAt: close, tape: "done", throughAt: close - H, atAt: close - 2 * H, yes: won, schedule: { day: "2026-01-05", feeType: "quadratic", multiplier: 1 }, ...over };
}

test("the status: collecting below the bar; judged at 1,000 in 40 series-days; TOO FEW TO TELL on the last day under 300", () => {
  const few = makerStatus([graded(1, true), graded(2, false), graded(3, true, { throughAt: null, atAt: null }), graded(4, true, { tape: "waiting", closeAt: null, throughAt: null, atAt: null })], day);
  assert.equal(few.state, "collecting");
  assert.equal(few.filledThrough, 2);
  assert.equal(few.unfilled, 1);
  assert.equal(few.orders.open, 1);
  assert.equal(few.wrong.n, 1);
  // 1,200 orders over 60 close days in 2 series, 97% won at 93c with no fee: about +4c a contract.
  const many = Array.from({ length: 1200 }, (_, i) => graded(i, i % 33 !== 0));
  const s = makerStatus(many, day);
  assert.ok(s.seriesDays >= 40);
  assert.equal(s.state, "PASS", s.why);
  assert.ok((s.through.mean as number) > 0);
  const losing = makerStatus(Array.from({ length: 1200 }, (_, i) => graded(i, i % 10 !== 0)), day);
  assert.equal(losing.state, "NO EDGE");
  const last = makerStatus([graded(1, true)], Date.parse(`${MAKER_RULE.judgeOn}T00:00:00Z`));
  assert.equal(last.state, "TOO FEW TO TELL");
  // A void and an unsettled order are left out and counted; the assumed fee is counted.
  const odd = makerStatus([graded(1, true, { yes: null }), graded(2, true, { yes: undefined }), graded(3, true, { schedule: null })], day + 200 * 24 * H);
  assert.equal(odd.voided, 1);
  assert.equal(odd.unsettled, 1);
  assert.equal(odd.feeAssumed, 1);
});

test("end to end: the 2 pm read writes orders before any trade is read; the tape after the close fills them; bet_results settles them; dry=1 asks nothing", async () => {
  const sql = await migratedDb();
  const T = Date.parse("2026-12-22T19:05:00Z");
  let now = T;
  const close = T + 40 * H;
  const asked: string[] = [];
  const markets = [
    { ticker: "KXHIGHNY-26DEC24-B40", event_ticker: "KXHIGHNY-26DEC24", yes_bid_dollars: "0.9500", close_time: new Date(close).toISOString(), status: "active" },
    { ticker: "KXHIGHNY-26DEC24-B42", event_ticker: "KXHIGHNY-26DEC24", yes_bid_dollars: "0.5000", close_time: new Date(close).toISOString(), status: "active" },
  ];
  const deps: MakerDeps = {
    now: () => now,
    loadRefusals: async () => undefined,
    saveRefusals: async () => undefined,
    get: async (url) => {
      asked.push(url);
      if (url.includes("/markets/trades")) {
        assert.ok(now > close, "no trade is read before the close");
        return { status: 200, body: { cursor: "", trades: [{ trade_id: "t1", ticker: "KXHIGHNY-26DEC24-B40", yes_price_dollars: "0.9300", count_fp: "5", taker_side: "no", created_time: new Date(T + 2 * H).toISOString() }] } };
      }
      if (url.includes("/series/")) return { status: 200, body: { series: { ticker: "KXHIGHNY", fee_type: "quadratic", fee_multiplier: 1 } } };
      if (url.includes("tickers=")) return { status: 200, body: { markets: markets.map((m) => ({ ...m, status: "closed" })) } };
      if (url.includes("series_ticker=KXHIGHNY")) return { status: 200, body: { cursor: "", markets } };
      return { status: 404, body: null };
    },
  };
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, bid, ask, closes_at) values ('kalshi', 'KXHIGHNY-26DEC24-B40', 'KXHIGHNY-26DEC24', 'NYC high', '40', 0.95, 0.96, to_timestamp($1 / 1000.0)), ('kalshi', 'KXNFL-1-A', 'KXNFL-1', 'game', 'A', 0.95, 0.96, to_timestamp($1 / 1000.0))`, [close]);
  const dry = await runMakerJob(sql, { dry: true }, deps);
  assert.equal(asked.length, 0, "the dry run asks nothing");
  assert.equal(dry.storedCandidates?.markets, 1);
  assert.match(dry.note, /due now/);
  const first = await runMakerJob(sql, {}, deps);
  assert.equal(first.ok, true, first.note);
  assert.equal(first.wrote, 1, "one market qualifies (the 50c one does not)");
  assert.ok(asked.every((u) => !u.includes("/trades")), "no trade read when the order is written");
  const [o] = (await sql.query(`select ticker, price, ny_day::text as d from maker_orders`)) as Array<{ ticker: string; price: number; d: string }>;
  assert.deepEqual([o.ticker, Number(o.price), o.d], ["KXHIGHNY-26DEC24-B40", 0.95, "2026-12-22"]);
  // Later the same day: no second order, no read.
  now = T + H;
  const n0 = asked.length;
  await runMakerJob(sql, {}, deps);
  assert.equal(asked.filter((u, i) => i >= n0 && u.includes("series_ticker")).length, 0, "once per New York day");
  // After the close: the close check, then the tape; the trade at 93c fills the 95c order through.
  now = close + H;
  await runMakerJob(sql, {}, deps);
  const [m] = (await sql.query(`select tape_state, trades from maker_markets`)) as Array<{ tape_state: string; trades: number }>;
  assert.deepEqual([m.tape_state, m.trades], ["done", 1]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'KXHIGHNY-26DEC24-B40', true)`);
  const last = await runMakerJob(sql, { dry: true }, deps);
  assert.equal(last.status?.filledThrough, 1);
  assert.equal(last.status?.through.mean, 5, "won at 95c, no maker fee on a quadratic series: +5c");
  assert.equal(last.status?.state, "collecting");
});

test("a refusal stops the call at once and writes no order", async () => {
  const sql = await migratedDb();
  const T = Date.parse("2026-12-22T19:05:00Z");
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, bid, ask, closes_at) values ('kalshi', 'KXHIGHNY-X-B', 'KXHIGHNY-X', 'NYC', 'B', 0.95, 0.96, to_timestamp($1 / 1000.0))`, [T + 40 * H]);
  let calls = 0;
  const r = await runMakerJob(sql, {}, { now: () => T, loadRefusals: async () => undefined, saveRefusals: async () => undefined, get: async () => (calls++, { status: 429, body: null }) });
  assert.equal(calls, 1);
  assert.equal(r.ok, false);
  assert.match(r.note, /refused/);
  const [c] = (await sql.query(`select count(*)::int as n from maker_orders`)) as Array<{ n: number }>;
  assert.equal(c.n, 0);
});
