// kpm158: the live step, its record, its judge and the group "Coins", on made-up prices and questions. In-memory Postgres with
// every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { BoardBet } from "../bets-board.ts";
import type { VerdictMarket } from "../bet-verdict.ts";
import type { ShownVerdict } from "../bets6.ts";
import type { Sql } from "../db.ts";
import { readLooks } from "../algo7/looks.server.ts";
import type { Look } from "../bp7/sequential.ts";
import { coinBuys, coinState, keepCoinClose } from "./coin-buy.server.ts";
import { coinEdge, withCoin } from "./coin-buy.ts";
import { FORWARD, RULE } from "./ids.ts";
import { coinCell, coinCounts, coinJudge, type CoinRow } from "./judge.server.ts";
import { coinKalshiIds, coinLines, coinStatus, KEPT, runCoinStep, setCoinSwitch, shownCoins } from "./live.server.ts";
import { coinCard, coinWords, timesWords, type CoinLine } from "./show.ts";

aliasImports();
const HOUR = 3_600_000, NOW = Date.parse("2027-01-12T08:40:00Z"), iso = (t: number) => new Date(t).toISOString();
const CLOSE_K = "2027-01-12T22:00:00.000Z", CLOSE_P = "2027-01-13T17:00:00.000Z";
const ruleK = (coin: string, level: string) => `If the simple average of the sixty seconds of CF Benchmarks' ${coin === "BTC" ? "Bitcoin Real-Time Index (BRTI)" : "Ethereum Real-Time Index (ERTI)"} before 5 PM EST is ${level} at 5 PM EST on Jan 12, 2027, then the market resolves to Yes.`;
const ruleP = 'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price higher than the price specified in the title.';
type B = { venue?: string; id: string; event?: string; outcome: string; bid?: number | null; ask?: number | null; closes?: string; seen?: number; rule?: string | null; size?: number | null };
async function bets(sql: Sql, list: B[]) {
  for (const b of list) {
    const venue = b.venue ?? "kalshi";
    await sql.query("insert into bets (venue, id, event_id, event, outcome, price, bid, ask, bid_size, ask_size, fee_rate, closes_at, seen_at) values ($1, $2, 'E', $3, $4, 0.5, $5, $6, $7, $7, null, $8, $9)", [venue, b.id, b.event ?? "BTC price on Jan 12, 2027 at 5pm EST?", b.outcome, b.bid === undefined ? 0.49 : b.bid, b.ask === undefined ? 0.51 : b.ask, b.size === undefined ? 5000 : b.size, b.closes ?? CLOSE_K, iso(b.seen ?? NOW - 5 * 60_000)]);
    if (b.rule) await sql.query("insert into bet_rules (venue, id, rule) values ($1, $2, $3)", [venue, b.id, b.rule]);
  }
}
async function prices(sql: Sql, symbol: string, last: number, newest = NOW - 9 * 60_000) {
  const rows = Array.from({ length: 31 * 48 }, (_, k) => ({ at: iso(newest - k * 30 * 60_000), price: k ? last * (1 + 0.004 * Math.sin(k * 1.7) + 0.002 * Math.cos(k * 0.61)) : last }));
  await sql.query("insert into price_points (symbol, kind, at, price) select $1, 'crypto', x.at, x.price from jsonb_to_recordset($2::jsonb) as x(at timestamptz, price float8)", [symbol, JSON.stringify(rows)]);
}
const LIST: B[] = [
  { id: "NEAR", outcome: "$50,000 or above", rule: ruleK("BTC", "above 49999.99") },
  { id: "CHEAP", outcome: "$49,000 or above", bid: 0.3, ask: 0.32, rule: ruleK("BTC", "above 48999.99") },
  { id: "RANGE", event: "BTC price range on Jan 12, 2027 at 5pm EST?", outcome: "$49,500 to 50,499.99", bid: 0.4, ask: 0.6, rule: ruleK("BTC", "between 49500-50499.99") },
  { id: "OLD", outcome: "$51,000 or above", seen: NOW - 50 * 60_000, rule: ruleK("BTC", "above 50999.99") },
  { id: "NORULE", outcome: "$52,000 or above", rule: null },
  { id: "HIT", event: "Will Bitcoin hit $60,000 before $40,000?", outcome: "60,000 first", rule: "x" },
  { id: "SOL", event: "SOL price on Jan 12, 2027 at 5pm EST?", outcome: "$57 or above", rule: "x" },
  { id: "ETH", event: "ETH price on Jan 12, 2027 at 5pm EST?", outcome: "$1,600 or above", rule: ruleK("ETH", "above 1599.99") },
  { venue: "polymarket", id: "777", event: "Bitcoin above ___ on January 13?", outcome: "50,000", closes: CLOSE_P, rule: ruleP },
];
async function ready(list = LIST) {
  const sql = await migratedDb();
  await prices(sql, "BTC-USD", 50_000);
  await bets(sql, list);
  await setCoinSwitch(sql, "record", true);
  return sql;
}

test("off: nothing is read, kept, written or shown", async () => {
  const sql = await migratedDb();
  assert.equal((await runCoinStep(sql, [], NOW)).on, false);
  assert.equal(await shownCoins(sql, NOW), null);
  assert.equal((await coinLines(sql, NOW)).size, 0);
  assert.equal((await setCoinSwitch(sql, "all", true)).ok, false);
  assert.equal((await coinStatus(sql, NOW)).chances, null);
});

test("a run keeps a chance for each question it can read, and writes the row once, beside a fresh price only", async () => {
  const sql = await ready(), r = await runCoinStep(sql, [], NOW), rows = await sql.query<any>("select * from coin_chances order by id");
  assert.deepEqual([r.read, r.chances, r.written, r.flags, r.noPrice], [6, 5, 3, 1, 1], r.note);
  assert.deepEqual(rows.map((x: any) => x.id), ["CHEAP", "NEAR", "RANGE"], "the Polymarket one has over 15 hours left");
  const cheap = rows[0];
  assert.deepEqual([cheap.side, cheap.early, cheap.lo, cheap.hi, cheap.coin, cheap.source], ["yes", false, 48999.99, null, "BTC", "cf"]);
  assert.ok(cheap.p > 0.7 && cheap.cost > 0.32 && cheap.low < cheap.p && cheap.p < cheap.high);
  assert.equal(new Date(cheap.price_at).toISOString(), iso(NOW - 9 * 60_000));
  assert.ok(Math.abs(rows[1].p - 0.5) < 0.01 && rows[1].side === null);
  assert.equal(rows[2].side, null, "a price 20 cents wide carries no flag");
  // Again half an hour later: nothing is written twice or changed; the question without a fresh price is counted once its hours are over.
  await sql.query("update bets set seen_at = $1", [iso(NOW + 25 * 60_000)]);
  await sql.query("update bets set seen_at = $1 where id = 'OLD'", [iso(NOW - HOUR)]);
  assert.equal((await runCoinStep(sql, [], NOW + 30 * 60_000)).written, 0);
  await prices(sql, "BTC-USD", 50_000, NOW + 2 * HOUR);
  await runCoinStep(sql, [], NOW + 2 * HOUR + 60_000);
  const s = await coinStatus(sql, NOW + 2 * HOUR + 60_000);
  assert.deepEqual([s.chances!.passedWithoutAPrice, s.chances!.inTheirHoursNow], [1, 0]);
  assert.deepEqual(s.chances!.left, { "which is reached first": 1 });
  assert.deepEqual(s.chances!.unsure, { "no rule stored": 1 });
  assert.deepEqual(s.chances!.noChance, { "no fresh coin price": 1 });
  assert.doesNotMatch(JSON.stringify(s), /yes_|result|won|profit/);
  assert.deepEqual((await coinKalshiIds(sql, NOW + 2 * HOUR + 60_000)).sort(), ["CHEAP", "NEAR", "OLD", "RANGE"]);
});

test("a newer bid and ask on the board stand before the stored ones; an old coin price gives no chance", async () => {
  const sql = await ready([LIST[3]]);
  await runCoinStep(sql, [{ venue: "kalshi", id: "OLD", bid: 0.1, ask: 0.12, bidSize: 9000, askSize: 9000, seenAt: iso(NOW - 60_000), feeRate: null } as BoardBet], NOW);
  const [row] = await sql.query<any>("select * from coin_chances");
  assert.deepEqual([row.bid, row.ask, new Date(row.quote_at).toISOString()], [0.1, 0.12, iso(NOW - 60_000)]);
  const late = await runCoinStep(sql, [], NOW + 32 * 60_000);
  assert.deepEqual([late.read, late.chances], [1, 0]);
});

test("rows of questions closing before the first day are marked, and never counted by the judge", async () => {
  const day = Date.parse("2027-01-05T08:40:00Z"), sql = await migratedDb();
  await prices(sql, "BTC-USD", 50_000, day - 60_000);
  await bets(sql, [{ id: "E", event: "BTC price on Jan 5, 2027 at 5pm EST?", outcome: "$49,000 or above", bid: 0.3, ask: 0.32, closes: "2027-01-05T22:00:00.000Z", seen: day, rule: ruleK("BTC", "above 48999.99").replace("Jan 12", "Jan 5") }]);
  await setCoinSwitch(sql, "record", true);
  assert.equal((await runCoinStep(sql, [], day)).written, 1);
  assert.equal((await sql.query<any>("select early from coin_chances"))[0].early, true);
  assert.equal((await coinCounts(sql)).units, 0);
});

test("the sentence on the bet: plain, untested, gone when old or settled", () => {
  const l = (p: number): CoinLine => ({ p, low: 0, high: 1, settles: CLOSE_K, at: iso(NOW) });
  assert.equal(coinWords(l(0.41), NOW), "We think this happens about 4 times in 10 (untested).");
  assert.deepEqual([0.001, 0.02, 0.05, 0.1, 0.5, 0.9, 0.95, 0.98, 0.999].map(timesWords), ["less than 1 time in 100", "about 1 time in 50", "about 1 time in 20", "about 1 time in 10", "about 5 times in 10", "about 9 times in 10", "about 19 times in 20", "about 49 times in 50", "more than 99 times in 100"]);
  assert.equal(coinWords(l(0.4), NOW + 61 * 60_000), null);
  assert.equal(coinWords(l(0.4), Date.parse(CLOSE_K)), null);
});

const line = (p: number, over: Partial<CoinLine> = {}): CoinLine => ({ p, low: p - 0.05, high: p + 0.05, settles: CLOSE_K, at: iso(NOW - 60_000), ...over });
const quote = (bid: number | null, ask: number | null, over: object = {}) => ({ bid, ask, feeRate: null, seenAt: iso(NOW - 60_000), bidSize: 5000, askSize: 5000, ...over });
test("the facts of a practice card, or the reason there is none", () => {
  const c = coinCard("kalshi", line(0.6), quote(0.4, 0.42), NOW);
  assert.ok(c.card && c.side === "yes" && c.practiceOnly);
  if (c.card) { assert.deepEqual([c.chance, c.low.toFixed(2), c.high.toFixed(2), c.price], [0.6, "0.55", "0.65", 0.42]); assert.equal(c.payUpTo, 0.53, "0.53 and its fee of under 2 cents is the last that 55 in 100 covers"); }
  const n = coinCard("kalshi", line(0.3), quote(0.6, 0.62), NOW, true);
  assert.ok(n.card && n.side === "no" && !n.practiceOnly && Math.abs(n.chance - 0.7) < 1e-9 && Math.abs(n.low - 0.65) < 1e-9);
  const why = (x: ReturnType<typeof coinCard>) => (x.card ? "card" : x.why);
  assert.match(why(coinCard("kalshi", null, quote(0.4, 0.42), NOW)), /no chance of our own/);
  assert.match(why(coinCard("kalshi", line(0.5), quote(0.49, 0.51), NOW)), /not clearly better/);
  assert.match(why(coinCard("kalshi", line(0.6), quote(0.3, 0.42), NOW)), /too far apart/);
  assert.match(why(coinCard("kalshi", line(0.6), quote(null, 0.42), NOW)), /both sides/);
  assert.match(why(coinCard("kalshi", line(0.6), quote(0.4, 0.42, { seenAt: iso(NOW - HOUR) }), NOW)), /price is too old/);
  assert.match(why(coinCard("kalshi", line(0.6, { at: iso(NOW - HOUR) }), quote(0.4, 0.42), NOW)), /chance is too old/);
  assert.match(why(coinCard("kalshi", line(0.6), quote(0.4, 0.42, { askSize: 10 }), NOW)), /too little/);
});

/** Settled rows: `gain` a share on each flag; our chance far better than the price's middle. */
const settled = (days: number, perDay: number, right: number): CoinRow[] => Array.from({ length: days * perDay }, (_, i) => {
  const yes = (i * 7) % 10 < right; return { venue: "kalshi", id: `R${i}`, day: iso(Date.parse("2027-01-10T00:00:00Z") + Math.floor(i / perDay) * 24 * HOUR).slice(0, 10), coin: i % 2 ? "BTC" : "ETH", kind: "above" as const, p: yes ? 0.7 : 0.4, mid: 0.5, outside: null, side: "yes" as const, cost: 0.5, yes };
});
test("the judge: every bar must hold", () => {
  const ok = coinCell(settled(90, 5, 7));
  assert.ok(ok.barsOk && ok.meanD! > 0.15 && ok.dueDays === 90);
  assert.equal(coinCell(settled(50, 8, 7)).barsOk, false, "under 60 days");
  assert.equal(coinCell(settled(90, 5, 4)).barsOk, false, "it lost");
  assert.equal(coinCell(settled(90, 5, 7).map((r) => ({ ...r, p: 0.5, mid: r.yes ? 0.7 : 0.4 }))).barsOk, false, "the price was closer");
});

async function withRows(days = 98) {
  const sql = await migratedDb(), rows = settled(days, 5, 7);
  await sql.query(`insert into coin_chances (venue, id, at, version, coin, lo, hi, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at, side, cost)
    select 'kalshi', x.id, x.day::timestamptz, 'coins-own-v1', x.coin, 1, null, 'cf', x.day::timestamptz + interval '12 hours', x.day::timestamptz + interval '12 hours', false, 1, x.day::timestamptz, x.p, 0, 1, 0.49, 0.51, x.day::timestamptz, 'yes', 0.5 from jsonb_to_recordset($1::jsonb) as x(id text, day text, coin text, p float8)`, [JSON.stringify(rows)]);
  await sql.query("insert into bet_results (venue, id, yes) select 'kalshi', x.id, x.yes from jsonb_to_recordset($1::jsonb) as x(id text, yes boolean)", [JSON.stringify(rows)]);
  return sql;
}
const TODAY = Date.parse("2027-04-20T06:00:00Z");
test("before the day only counts are read; on it the look is read once and kept", async () => {
  const sql = await withRows(), sent: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => { sent.push(s.join("?")); return (sql as any)(s, ...v); }, { query: (t: string, v?: unknown[]) => { sent.push(t); return sql.query(t, v as any); } }) as unknown as Sql;
  const early = (await readLooks(spy, [coinJudge(spy)], TODAY - 24 * HOUR)).entries[0];
  assert.deepEqual([early.look, early.counts.units, early.counts.graded, early.counts.dueDays], [null, 490, 490, 98]);
  assert.ok(sent.every((t) => !/r\.yes\s*(,|from)/.test(t.replace(/\s+/g, " "))), "how a question ended is not selected");
  const due = (await readLooks(sql, [coinJudge(sql)], TODAY)).entries[0];
  assert.ok(due.look && due.look.cell.barsOk && due.look.cell.rows === 490);
});

const V = (over: Partial<ShownVerdict> = {}): ShownVerdict => ({ call: "NO BET", kind: null, edge: null, reason: "none", record: "", flags: [], edges: [], ...over }) as unknown as ShownVerdict;
const M = (over: object = {}): VerdictMarket => ({ venue: "kalshi", id: "NEAR", eventId: "E", event: "x", outcome: "y", category: "Crypto", closesAt: CLOSE_K, ...quote(0.4, 0.42), volumeDay: 9000, openInterest: 9000, price: 0.41, ...over }) as unknown as VerdictMarket;
test("the group Coins: shut without a recorded pass, whatever is stored; open after one; ended for good by a loss", async () => {
  const sql = await withRows();
  assert.equal(await coinBuys(sql, TODAY), null, "today's list of looks is empty");
  const none = Object.assign(() => { throw new Error("asked"); }, { query: () => { throw new Error("asked"); } }) as unknown as Sql;
  assert.equal(await coinBuys(none, TODAY), null, "and no statement is sent");
  const look = (await readLooks(sql, [coinJudge(sql)], TODAY)).entries[0].look!, passed: Record<string, Look[]> = { [FORWARD.id]: [{ checkpoint: look.checkpoint, date: look.date, rows: look.cell.rows, z: look.cell.z!, otherBarsOk: true }] };
  const open = await coinState(sql, TODAY, passed);
  assert.deepEqual([open.open, open.venues], [true, ["kalshi"]], open.why);
  assert.equal((await coinState(sql, TODAY, { [FORWARD.id]: [{ ...passed[FORWARD.id][0], z: 9 }] })).open, false, "a look that is not the kept one");
  // A losing stretch after the look: closed, kept, and still closed when the rows are gone.
  const lost = settled(40, 5, 1).map((r, i) => ({ id: `L${i}`, yes: r.yes, day: iso(Date.parse(`${r.day}T00:00:00Z`) + 105 * 24 * HOUR) }));
  await sql.query(`insert into coin_chances (venue, id, at, version, coin, lo, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at, side, cost) select 'kalshi', x.id, x.day, 'coins-own-v1', 'BTC', 1, 'cf', x.day, x.day, false, 1, x.day, 0.5, 0, 1, 0.49, 0.51, x.day, 'yes', 0.5 from jsonb_to_recordset($1::jsonb) as x(id text, day timestamptz)`, [JSON.stringify(lost)]);
  await sql.query("insert into bet_results (venue, id, yes) select 'kalshi', x.id, x.yes from jsonb_to_recordset($1::jsonb) as x(id text, yes boolean)", [JSON.stringify(lost)]);
  const later = TODAY + 60 * 24 * HOUR;
  assert.match((await coinState(sql, later, passed)).why, /^closed on/);
  await keepCoinClose(sql, later, passed);
  await sql.query("delete from coin_chances where id like 'L%'");
  assert.equal((await coinState(sql, later, passed)).open, false);
});

test("a BUY of the group needs the hours, both fresh reads, the flag and the fill; another kind on the other side stops it", () => {
  const buys = (over: Partial<CoinLine> = {}, venues = ["kalshi"]) => ({ venues, record: "tested", lines: new Map([["kalshi|NEAR", line(0.6, over)]]) });
  const e = coinEdge(M(), buys(), NOW);
  assert.ok(e && e.side === "yes" && e.kind === "own");
  const v = withCoin(V(), M(), buys(), NOW);
  assert.deepEqual([v.call, v.kind, v.proven, v.record], ["BUY YES", "own", true, "tested"]);
  for (const [why, x] of [["old chance", coinEdge(M(), buys({ at: iso(NOW - 50 * 60_000) }), NOW)], ["old price", coinEdge(M({ seenAt: iso(NOW - 31 * 60_000) }), buys(), NOW)], ["over 15 hours", coinEdge(M(), buys({ settles: iso(NOW + 16 * HOUR) }), NOW)], ["under 12 hours", coinEdge(M(), buys({ settles: iso(NOW + 11 * HOUR) }), NOW)], ["an exchange that did not pay", coinEdge(M(), buys({}, ["polymarket"]), NOW)], ["no fill", coinEdge(M({ askSize: 5 }), buys(), NOW)], ["no gap", coinEdge(M({ bid: 0.57, ask: 0.59 }), buys(), NOW)]] as const) assert.equal(x, null, why);
  const against = V({ call: "BUY NO", kind: "history", edges: [{ kind: "history", side: "no", edge: 0.05, price: 0.6, fee: 0, cost: 0.6, reason: "" }] } as unknown as Partial<ShownVerdict>);
  assert.equal(withCoin(against, M(), buys(), NOW).call, "NO BET");
});

test("the writer stops at its ceiling and says so", async () => {
  const sql = await ready([LIST[0]]);
  await sql.query(`insert into coin_chances (venue, id, at, version, coin, lo, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at) select 'kalshi', 'F' || n, now(), 'x', 'BTC', 1, 'cf', now(), now(), true, 1, now(), 0.5, 0, 1, 0.4, 0.5, now() from generate_series(1, ${RULE.ceiling}) n`);
  const r = await runCoinStep(sql, [], NOW);
  assert.ok(r.full && r.written === 0 && /CEILING/.test(r.note));
  assert.ok(((await sql.query<any>("select octet_length(value::text) as n from kv where key = $1", [KEPT]))[0].n) < 5000);
  const s = await coinStatus(sql, NOW) as any;
  assert.ok(s.megabytes < 16, `${s.megabytes} MB`);
});

test("on the board: the sentence stands beside the call and changes none; off, the board is as before", async () => {
  const { boardVerdicts, displayBoard, recordVerdicts } = await import("../bets-board.server.ts"), { verdictContext } = await import("../bet-verdict.server.ts");
  const at = Date.now(), closes = iso(at + 13 * HOUR), put = async (show: boolean) => {
    const sql = await migratedDb();
    await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, closes_at, url, exclusive, seen_at, match_key) values ('kalshi', 'NEAR', 'E', 'BTC price at 5pm EST?', '$50,000 or above', 'Crypto', 0.41, 0.4, 0.42, 5000, 5000, 900, $1, '', false, now(), '')", [closes]);
    await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()), ('kpm158-switch', $3::jsonb, now())", [KEPT, JSON.stringify({ at: iso(at), version: "coins-own-v1", coins: {}, rows: { "kalshi|NEAR": [0.62, 0.57, 0.67, at + 13 * HOUR] }, waiting: [], missed: 0, counts: {} }), JSON.stringify({ record: true, show })]);
    const s = await displayBoard(sql, at), ctx = await verdictContext(sql, at);
    return { shown: boardVerdicts(s, ctx, at).get("kalshi|NEAR")!, plain: recordVerdicts(s, ctx, at).get("kalshi|NEAR")!, ctx };
  };
  const on = await put(true), { coin, ...rest } = on.shown;
  assert.equal(coinWords(coin!, at), "We think this happens about 6 times in 10 (untested).");
  assert.deepEqual(rest, on.plain, "nothing else differs");
  assert.equal(on.ctx.coinBuys, null);
  const off = await put(false);
  assert.equal(off.shown.coin, undefined);
  assert.equal(off.ctx.coins, null);
});

test("closed questions with a row are asked for how they ended, in the same queue", async () => {
  const { gradeBets } = await import("../bets.server.ts"), sql = await migratedDb(), sent: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (sql as any)(s, ...v), { query: (t: string, v?: unknown[]) => { sent.push(t); return sql.query(t, v as any); } }) as unknown as Sql;
  assert.equal(await gradeBets(spy, Date.now() + 1000), "no closed bets to grade");
  assert.ok(sent.some((t) => t.includes("from coin_chances where closes_at")));
});
