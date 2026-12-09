// The betsmodel step against an in-memory Postgres (PGLite) with every migration applied and a made-up option chain:
// references and flags are written once and never edited, the page's picture is one kv row, and nothing here asks an
// exchange or an outside source anything.
//   node --experimental-strip-types --test src/lib/bet-models/reference.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { black76Call, type Chain } from "../outside/deribit-options.ts";
import { chanceAbove } from "./crypto.ts";
import { SPECS, NO_REFERENCE } from "./types.ts";

aliasImports();
const { runBetModels, modelBoard, referenceFor, referencesFor, modelRecords, fromChains } = await import("./reference.server.ts");

const HOUR = 3600000;
const now = Date.now();
/** A close five days on, at 22:00 UTC (17:00 in New York in winter), and a title that states that New York date. */
const closeDay = new Date(now + 5 * 24 * HOUR);
const closes = new Date(Date.UTC(closeDay.getUTCFullYear(), closeDay.getUTCMonth(), closeDay.getUTCDate(), 22, 0, 0));
const title = `Bitcoin price on ${closes.toLocaleString("en-US", { month: "short", timeZone: "America/New_York" })} ${closes.toLocaleString("en-US", { day: "numeric", timeZone: "America/New_York" })}, ${closes.getUTCFullYear()}?`;

/** A flat 60% chain around a 100,000 forward with expiries at 08:00 UTC every day for ten days. */
function chain(): Chain {
  const expiries = [];
  for (let d = 1; d <= 10; d++) {
    const day = new Date(now + d * 24 * HOUR);
    const expiry = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 8, 0, 0);
    if (expiry <= now) continue;
    const T = (expiry - now) / (365 * 24 * HOUR);
    const strikes = [];
    for (let k = 80000; k <= 120000; k += 1000) strikes.push({ strike: k, call: black76Call(100000, k, 0.6, T) as number, iv: 0.6, quoted: true });
    expiries.push({ expiry, forward: 100000, strikes });
  }
  return { coin: "BTC", asOf: now, index: 100000, expiries };
}

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, eventId: string, event: string, outcome: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, change_day, change_hour, fee_rate, seen_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1000, 0, $10, 'https://x', $11, $12, null, $13, $14)`,
      [venue, id, eventId, event, outcome, o.category ?? "Crypto", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.closes ?? closes.toISOString(), o.key ?? "", o.day ?? null, o.fee ?? null, o.seen ?? new Date(now).toISOString()],
    );
  const mark = (venue: string, id: string, source: string, chance: number, bid: number, ask: number, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into outside_marks (venue, id, source, day, at, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of)
       values ($1, $2, $3, current_date, now() - make_interval(mins => $4), $5, $6, $7, 'https://x', $8, $9, $10, $11, 2, 'how', $12)`,
      [venue, id, source, o.mins ?? 30, o.eventId ?? id, o.event ?? "Q", o.outcome ?? "Yes", chance, bid, ask, o.closes ?? new Date(now + 48 * HOUR).toISOString(), o.asOf ?? new Date(now - HOUR).toISOString()],
    );
  // A Bitcoin ladder on Kalshi: the outside pass recognised its leading level; the step prices every level.
  await bet("kalshi", "KXBTC-A", "KXBTC", title, "$105,000 or above", { price: 0.2, bid: 0.19, ask: 0.21 });
  await bet("kalshi", "KXBTC-B", "KXBTC", title, "$95,000 or above", { price: 0.55, bid: 0.54, ask: 0.56, day: -0.05 });
  await bet("kalshi", "KXBTC-C", "KXBTC", title, "$101,000 or above", { price: 0.44, bid: 0.43, ask: 0.45, seen: new Date(now - 2 * HOUR).toISOString() });
  await bet("kalshi", "KXBTC-D", "KXBTC", title, "Something with no level");
  await bet("kalshi", "KXDOGE-A", "KXDOGE", title.replace("Bitcoin", "Dogecoin"), "$1 or above");
  await mark("kalshi", "KXBTC-A", "deribit-options-btc", 0.23, 0.19, 0.21, { eventId: "KXBTC", event: title });
  // Weather: both arms; the price sits far under them. Fed: futures agree with the price. Sports: one refused-host read only.
  await bet("kalshi", "KXHIGH-A", "KXHIGH", "Highest temperature in Chicago?", "40-41", { category: "Climate and Weather", price: 0.3, bid: 0.29, ask: 0.31 });
  await mark("kalshi", "KXHIGH-A", "open-meteo-corrected", 0.52, 0.29, 0.31, { event: "Highest temperature in Chicago?", outcome: "40-41", mins: 20 });
  await mark("kalshi", "KXHIGH-A", "open-meteo-ensemble", 0.46, 0.3, 0.32, { event: "Highest temperature in Chicago?", outcome: "40-41", mins: 60 });
  await bet("kalshi", "KXFED-A", "KXFED", "Fed decision in December?", "Cut 25bps", { category: "Economics", price: 0.8, bid: 0.79, ask: 0.81, key: "fed cut" });
  await bet("polymarket", "111", "PE1", "Fed decision in December?", "Cut 25bps", { category: "Economy", price: 0.86, bid: 0.855, ask: 0.865, key: "fed cut", fee: 0 });
  await mark("kalshi", "KXFED-A", "fed-futures", 0.82, 0.79, 0.81, { event: "Fed decision in December?", outcome: "Cut 25bps" });
  await mark("polymarket", "222", "espn-moneyline", 0.7, 0.4, 0.42, { event: "Lakers vs Celtics", outcome: "Lakers" });
  await mark("polymarket", "333", "manifold", 0.35, 0.4, 0.42, { event: "Who wins the nomination?", outcome: "A" });
  return sql;
}

test("the step: references for every recognised level, flags only where the rule clears, all written once", async () => {
  const sql = await seeded();
  let asked = 0;
  const note = await runBetModels(sql, now, { chain: async () => { asked += 1; return chain(); } });
  assert.equal(asked, 1, "one chain read: Bitcoin only, no Ether question");
  assert.match(note, /bet models: 5 references \(crypto 3, fed 1, weather 1\), 5 new today, 2 flagged \(2 new\)/);
  const refs = (await sql.query(`select venue, id, family, p, low, high, bid, ask, test_id, arms, source_as_of from bet_refs order by id`)) as Array<Record<string, unknown>>;
  assert.deepEqual(refs.map((r) => r.id), ["KXBTC-A", "KXBTC-B", "KXBTC-C", "KXFED-A", "KXHIGH-A"]);
  // The 105,000 level: N(d2) with 85% of the variance, from the chain's forward and volatility at the question's own time.
  const T = (closes.getTime() - now) / (365 * 24 * HOUR);
  const a = refs[0];
  assert.ok(Math.abs(Number(a.p) - (chanceAbove(100000, 105000, 0.6, T) as number)) < 0.004, `${a.p}`);
  assert.ok(Number(a.low) < Number(a.p) && Number(a.high) > (chanceAbove(100000, 105000, 0.6, T, 1) as number));
  assert.equal(a.test_id, SPECS.crypto.testId);
  // A quote two hours old: the reference is written, its quote is not, and no flag is.
  assert.equal(refs[2].bid, null);
  // Weather: the average of the two arms, beside the quote read with the newest arm.
  const w = refs[4];
  assert.ok(Math.abs(Number(w.p) - 0.49) < 1e-9);
  assert.ok(Math.abs(Number(w.low) - 0.44) < 1e-9 && Math.abs(Number(w.high) - 0.54) < 1e-9);
  assert.equal(Number(w.bid), 0.29);
  // Flags: weather Yes (0.44 - 0.31 - fee clears 2 cents) and the 95,000 level; never the Fed (inside its range).
  const flags = (await sql.query(`select id, family, side, price, cost, edge_near, test_id from bet_ref_flags order by id`)) as Array<Record<string, unknown>>;
  assert.deepEqual(flags.map((f) => `${f.id}:${f.side}`), ["KXBTC-B:yes", "KXHIGH-A:yes"]);
  assert.ok(Number(flags[1].edge_near) >= 0.02 && Math.abs(Number(flags[1].cost) - (0.31 + 0.015)) < 1e-9);
  assert.equal(flags[1].test_id, SPECS.weather.testId);
  // A second run changes neither table: the day's first reference and the bet's first flag stand.
  await sql.query(`delete from kv where key = 'bet-models-run'`);
  await sql.query(`update bets set bid = 0.9, ask = 0.92 where id = 'KXBTC-B'`);
  const again = await runBetModels(sql, now, { chain: async () => chain() });
  assert.match(again, /0 new today, 2 flagged \(0 new\)/);
  // The page's picture follows the new quote (now a No lean); the written flag stays the first one.
  assert.equal((await modelBoard(sql)).flags.find((f) => f.id === "KXBTC-B")!.flag!.side, "no");
  assert.equal(((await sql.query(`select side from bet_ref_flags where id = 'KXBTC-B'`)) as Array<{ side: string }>)[0].side, "yes");
  assert.equal(((await sql.query(`select 1 from bet_refs`)) as unknown[]).length, 5);
  assert.equal(Number(((await sql.query(`select bid from bet_refs where id = 'KXBTC-B'`)) as Array<{ bid: unknown }>)[0].bid), 0.54);
  // And a run straight after is held back by the step's own lease.
  assert.equal(await runBetModels(sql, now, { chain: async () => { throw new Error("must not be asked"); } }), "bet models: ran recently");
});

test("what a page and the picks page read: one kv row, every reference with its method, time, test id and record", async () => {
  const sql = await seeded();
  await runBetModels(sql, now, { chain: async () => chain() });
  const board = await modelBoard(sql);
  assert.deepEqual(board.flags.map((f) => f.id).sort(), ["KXBTC-B", "KXHIGH-A"]);
  assert.ok(board.flags[0].flag!.ev >= board.flags[1].flag!.ev, "best expected return first");
  assert.ok(board.watch.some((x) => x.id === "KXFED-A"));
  assert.equal(board.records.length, 5);
  assert.ok(board.records.every((r) => r.state === "collecting"));
  assert.deepEqual(board.crowds.map((c) => c.source), ["Manifold (play money)"]);
  assert.equal(board.counts.find((c) => c.family === "crypto")!.refs, 3);
  const btc = board.flags.find((f) => f.id === "KXBTC-B")!;
  assert.match(btc.insight!.lines.join(" "), /fell 5\.0 points in the last 24 hours/);
  assert.equal(btc.insight!.inputs.length, 3);
  // The matched Fed pair: Kalshi ask 0.81 against Polymarket bid 0.855 leaves money after both fees.
  assert.equal(board.cross.length, 1);
  assert.ok(Math.abs(board.cross[0].afterFees - (1 - (0.81 + 0.0108 + 0.145))) < 1e-9, String(board.cross[0].afterFees));
  assert.deepEqual((await modelBoard(sql, "polymarket")).flags, []);
  // referenceFor: the handover to the event cards and the picks page.
  const ref = await referenceFor(sql, { venue: "kalshi", id: "KXHIGH-A" });
  assert.equal(ref.family, "weather");
  assert.ok(ref.independent && Math.abs(ref.p! - 0.49) < 1e-9 && ref.low! < ref.p! && ref.high! > ref.p!);
  assert.equal(ref.testId, SPECS.weather.testId);
  assert.equal(ref.skillTestId, null);
  assert.equal(ref.status, "untested");
  assert.ok(ref.asOf && ref.method.length > 20 && ref.record && ref.record.testId === ref.testId);
  assert.equal((await referenceFor(sql, { venue: "kalshi", id: "KXBTC-A" })).skillTestId, "2026-12-08-sig-23-crypto-threshold-options-implied");
  // A refused host's read sets nothing; politics has no independent reference; an uncovered weather bet says why.
  const many = await referencesFor(sql, [
    { venue: "polymarket", id: "222", category: "Sports", title: "Lakers vs Celtics" },
    { venue: "polymarket", id: "333", category: "Politics", title: "Who wins the nomination?" },
    { venue: "kalshi", id: "KXDOGE-A", category: "Crypto", title: "Dogecoin price?" },
  ]);
  const sports = many.get("polymarket|222")!;
  assert.equal(sports.p, null);
  assert.equal(sports.family, "sports");
  assert.match(sports.note, /No reference stored for this bet yet/);
  assert.equal(many.get("polymarket|333")!.note, NO_REFERENCE);
  assert.equal(many.get("kalshi|KXDOGE-A")!.note, NO_REFERENCE);
  // With the kept picture gone, the newest written row answers.
  await sql.query(`delete from kv where key = 'bet-models-live'`);
  const fromRows = await referenceFor(sql, { venue: "kalshi", id: "KXFED-A" });
  assert.equal(fromRows.family, "fed");
  assert.ok(Math.abs(fromRows.p! - 0.82) < 1e-9 && fromRows.arms.length === 1);
  assert.deepEqual(await modelBoard(sql), { at: null, records: [], flags: [], watch: [], counts: [], crowds: [], cross: [], note: "" });
});

test("the record grades itself from settled bets, and only rows from the record's first day count", async () => {
  const sql = await seeded();
  await runBetModels(sql, now, { chain: async () => chain() });
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'KXHIGH-A', true), ('kalshi', 'KXBTC-B', false), ('kalshi', 'KXFED-A', null)`);
  const recs = await modelRecords(sql, now);
  // The references carry the database's own day (current_date) and the flags the UTC day of their write. The live
  // database keeps UTC, so the two agree there; this in-memory one keeps the machine's zone, so between midnight UTC
  // and local midnight the flag counts a day before its reference does. Each is checked on its own basis.
  const dbDay = String(((await sql.query(`select current_date::text as d`)) as unknown as Array<{ d: string }>)[0].d);
  const flagDay = new Date(now).toISOString().slice(0, 10);
  const counted = flagDay >= "2026-12-09" && dbDay >= "2026-12-09";
  if (flagDay >= "2026-12-09" && !counted) return;
  const w = recs.find((r) => r.family === "weather")!;
  assert.equal(w.flags, counted ? 1 : 0);
  if (counted) {
    assert.equal(w.graded, 1);
    assert.equal(w.won, 1);
    assert.ok(Math.abs(w.result! - (1 - 0.325)) < 1e-9);
assert.ok(Math.abs(w.logLossRef! + Math.log(0.49)) < 1e-9 && Math.abs(w.logLossMid! + Math.log(0.3)) < 1e-9);
    const c = recs.find((r) => r.family === "crypto")!;
    assert.equal(c.won, 0);
    assert.equal(c.refs, 3);
    assert.equal(c.refsGraded, 1, "the two-hour-old quote is not scored against the reference");
    assert.equal(recs.find((r) => r.family === "fed")!.refsGraded, 0, "a voided bet is left out");
  }
});

test("a coin bet is never forced: no level, no stated date, a stale chain or a far date leaves it out", () => {
  const row = (o: Record<string, unknown>) => ({ venue: "kalshi", id: "X", event_id: "E", event: title, outcome: "$105,000 or above", bid: 0.2, ask: 0.22, fee_rate: null, closes_at: closes.toISOString(), url: "", seen_at: new Date(now).toISOString(), change_day: null, change_hour: null, coin: "BTC", ...o });
  assert.equal(fromChains([row({})], { BTC: chain() }, now).length, 1);
  assert.equal(fromChains([row({ outcome: "Maybe" })], { BTC: chain() }, now).length, 0);
  assert.equal(fromChains([row({ event: "Bitcoin price this week?" })], { BTC: chain() }, now).length, 0);
  assert.equal(fromChains([row({})], { BTC: { ...chain(), asOf: now - HOUR } }, now).length, 0);
  assert.equal(fromChains([row({})], { BTC: null }, now).length, 0);
  assert.equal(fromChains([row({ coin: "DOGE" })], { BTC: chain() }, now).length, 0);
  assert.equal(fromChains([row({ outcome: "$900,000 or above" })], { BTC: chain() }, now).length, 0);
  assert.equal(fromChains([row({ seen_at: new Date(now - 2 * HOUR).toISOString() })], { BTC: chain() }, now)[0].staleQuote, true);
});
