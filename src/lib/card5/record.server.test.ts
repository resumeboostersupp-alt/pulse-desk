// card5: the record behind the btc step and its judge, on made-up windows only. In-memory Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishOnce, type OnceCell } from "../algo11/cells.ts";
import { freshStore, iso, spied, store, type Row } from "../algo11/made-up.ts";
import { btcQuoteFields } from "../bp4/btc-quote.ts";
import { FAILED_NOTE } from "../collector-budget.ts";
import { BUYS_ID, JUDGE, VERSION } from "./ids.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { buysCheck, buysStatus, laterPath, recordBuy, setBuys } = await import("./record.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const T = Date.parse("2027-01-05T12:00:00Z"), Q15 = 900_000, tick = (ends: number) => `KXBTC15M-${iso(ends)}`;
const answer = (ends: number, bid: string, ask: string, size = "40.00") => ({ markets: [
  { ticker: tick(ends), close_time: iso(ends), title: "BTC Up or Down - 15 minutes", yes_sub_title: "Target Price: $50,000.00", floor_strike: 50_000, yes_bid_dollars: bid, yes_ask_dollars: ask, last_price_dollars: ask, yes_bid_size_fp: size, yes_ask_size_fp: size, status: "active", result: "" },
  { ticker: tick(ends - Q15), close_time: iso(ends - Q15), title: "BTC Up or Down - 15 minutes", yes_sub_title: "Target Price: $49,990.00", status: "finalized", result: "yes" },
] });
/** One window as the collector's step runs it: the row first, then the record. */
async function run(sql: Sql, starts: number, p: number, first: [string, string, string?], later: [string, string, string?] | Error | null, more: { row?: number | null; answerAfter?: number } = {}) {
  const ends = starts + Q15, made = starts + 480_000, a = answer(ends, ...first), quote = btcQuoteFields(a, iso(ends), made - 1000), asked: string[] = [];
  let now = made;
  if (more.row !== null) await store(sql, [{ kind: "btc15", subject: "BTC-USD", slot: iso(ends), made_at: iso(made), due_at: iso(ends), quoted: Math.max(p, 1 - p), detail: { pAbove: more.row ?? p, ...quote }, hit: null }]);
  const note = await recordBuy(sql, { settle: iso(ends), pAbove: p, line: 50_005, kx: quote.kx, answer: a }, {
    clock: () => now, sleep: async (ms) => { now += ms; },
    getJson: async (url) => { asked.push(url); now += more.answerAfter ?? 500; if (later instanceof Error) throw later; return later ? answer(ends, ...later) : { markets: [] }; },
  });
  return { note, asked, waited: now - made };
}
const rowsOf = async (sql: Sql) => (await sql.query("select side, why, price, fee, pay_up_to, extract(epoch from later_at - first_at)::float8 as waited from btc15_buys order by starts_at")) as unknown as Array<{ side: string | null; why: string | null; price: number | null; fee: number | null; pay_up_to: number | null; waited: number | null }>;

test("off it does nothing; on it writes one row a window, and asks once more only where the first price calls for a buy", async () => {
  const sql = await freshStore();
  assert.deepEqual([await run(sql, T, 0.6, ["0.53", "0.55"], ["0.54", "0.56"]), await rowsOf(sql)], [{ note: null, asked: [], waited: 0 }, []]);
  assert.equal((await setBuys(sql, true)).ok, true);
  const a = await run(sql, T + 2 * Q15, 0.6, ["0.53", "0.55"], ["0.54", "0.56"]);
  assert.deepEqual([a.note, a.asked.length, a.waited], ["buy record: bought on paper", 1, 20_500]);
  assert.ok(a.asked[0].endsWith(laterPath(iso(T + 3 * Q15))));
  const none = await run(sql, T + 4 * Q15, 0.54, ["0.53", "0.55"], ["0.54", "0.56"]);
  assert.deepEqual([none.note, none.asked, none.waited], ["buy record: not called", [], 0]);
  assert.equal((await run(sql, T + 6 * Q15, 0.6, ["0.53", "0.55"], ["0.60", "0.62"])).note, "buy record: called, not bought");
  await run(sql, T + 8 * Q15, 0.6, ["0.53", "0.55"], new Error("Upstream 429"));
  await run(sql, T + 10 * Q15, 0.6, ["0.53", "0.55"], ["0.54", "0.56"], { answerAfter: 130_000 });
  await run(sql, T + 12 * Q15, 0.3, ["0.35", "0.37"], ["0.36", "0.38", "4.00"]);
  const rows = await rowsOf(sql);
  assert.deepEqual(rows.map((r) => r.why), [null, "our chance leaves under 2 cents", "the price had gone", "no later price", "later price read too soon or too late", "fewer than 10 on offer later"]);
  assert.deepEqual([rows[0].side, rows[0].price, rows[0].fee, rows[0].pay_up_to, rows[0].waited], ["yes", 0.56, 0.018, 0.56, 21.5]);
  assert.ok(rows.slice(1).every((r) => r.price === null && r.fee === null));
  for (const n of [a.note!, none.note!, "buy record: not written this time", "buy record: no price of the window", "buy record: called, not bought"]) assert.ok(!FAILED_NOTE.test(n), n);
});

test("only windows that start after the entry's own day, only the row's own chance, and nothing after the last window", async () => {
  const sql = await freshStore();
  await setBuys(sql, true);
  const from = Date.parse(JUDGE.from), to = Date.parse(JUDGE.endsBy);
  assert.equal((await run(sql, from - 2 * Q15, 0.6, ["0.53", "0.55"], ["0.53", "0.55"])).note, null, "the evening before");
  assert.equal((await run(sql, to, 0.6, ["0.53", "0.55"], ["0.53", "0.55"])).note, null, "after the last day");
  assert.equal((await run(sql, T, 0.6, ["0.53", "0.55"], ["0.53", "0.55"], { row: 0.61 })).note, null, "a second run of the window has another chance");
  assert.equal((await run(sql, T + 2 * Q15, 0.6, ["0.53", "0.55"], ["0.53", "0.55"], { row: null })).note, null, "no row of the window");
  assert.equal((await rowsOf(sql)).length, 0);
  await run(sql, from, 0.6, ["0.53", "0.55"], ["0.53", "0.55"]);
  await run(sql, to - Q15, 0.6, ["0.53", "0.55"], ["0.53", "0.55"]);
  assert.equal((await rowsOf(sql)).length, 2);
});

test("the later request is for the open window only", () => {
  const u = new URL(`https://x${laterPath("2027-01-05T12:15:00.000Z")}`), end = Date.parse("2027-01-05T12:15:00Z") / 1000;
  assert.deepEqual([u.searchParams.get("series_ticker"), Number(u.searchParams.get("min_close_ts")), Number(u.searchParams.get("max_close_ts"))], ["KXBTC15M", end - 60, end + 60]);
});

test("the step: the row is written before the record looks at it, and a failure of the record stays its own", () => {
  const all = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8"), s = all.slice(all.indexOf("async function collectBtc"), all.indexOf("async function collectNfl"));
  assert.ok(s.indexOf('writeEstimates(sql, [["btc15"') > 0 && s.indexOf('writeEstimates(sql, [["btc15"') < s.indexOf("recordBuy("));
  assert.match(s, /recordBuy\([\s\S]*?\.catch\(\(\) => "buy record: not written this time"\)/);
});

/** Half a year of made-up windows: 24 a day, a buy in 20 of them, won with chance `win`; results stand on later rows, a few only in the stored results. */
async function halfYear(sql: Sql, win: number, days = 181) {
  let s = 11; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647, from = Date.parse(JUDGE.from), buys: unknown[] = [], rows: Row[] = [];
  let last: { ticker: string; result: string } | null = null;
  for (let d = 0; d < days; d++) for (let k = 0; k < 24; k++) {
    const starts = from + d * 86_400_000 + k * 3_600_000, ends = starts + Q15, side = k % 2 ? "no" : "yes", yes = (rnd() < win) === (side === "yes"), called = k < 20;
    buys.push({ version: VERSION, ticker: tick(ends), starts_at: iso(starts), ends_at: iso(ends), made_at: iso(starts + 480_000), p: 0.5, line: 50_010, strike: 50_000, first_bid: 0.5, first_ask: 0.5, first_at: iso(starts + 480_000), side: called ? side : null, why: called ? null : "our chance leaves under 2 cents", price: called ? 0.5 : null, fee: called ? 0.018 : null });
    rows.push({ kind: "btc15", subject: "BTC-USD", slot: iso(ends), made_at: iso(starts + 480_000), due_at: iso(ends), quoted: 0.5, detail: { pAbove: 0.5, kxPast: last && k !== 3 ? [last] : [] }, hit: true, outcome: { above: yes } });
    last = { ticker: tick(ends), result: yes ? "yes" : "no" };
    if (k === 2) await sql`insert into bet_results (venue, id, yes) values ('kalshi', ${tick(ends)}, ${yes})`;
  }
  for (let i = 0; i < buys.length; i += 1000) await sql.query("insert into btc15_buys (version, ticker, starts_at, ends_at, made_at, p, line, strike, first_bid, first_ask, first_at, side, why, price, fee) select version, ticker, starts_at, ends_at, made_at, p, line, strike, first_bid, first_ask, first_at, side, why, price, fee from jsonb_to_recordset($1::jsonb) as x(version text, ticker text, starts_at timestamptz, ends_at timestamptz, made_at timestamptz, p float8, line float8, strike float8, first_bid float8, first_ask float8, first_at timestamptz, side text, why text, price float8, fee float8)", [JSON.stringify(buys.slice(i, i + 1000))]);
  await store(sql, rows);
}
const DAY_OF = Date.parse(`${JUDGE.on}T01:00:00Z`);
const look = async (sql: Sql, now = DAY_OF, dry = false) => (await algo11Looks(sql, now, { only: BUYS_ID, dry })).entries[0];
const oldRead = (sql: Sql) => sql.query(`insert into kv (key, value, at) values ('algo7-look:2026-12-26-bp4-btc15-exchange-quote-forward:0', '{"cell":{"rows":500}}'::jsonb, now())`);

test("the judge: counts before its day, waits for the older tests, then reads once and keeps it", async () => {
  const sql = await freshStore();
  await halfYear(sql, 0.52);
  const { spy, asked } = spied(sql), early = await look(spy, DAY_OF - 86_400_000);
  assert.deepEqual([early.counts.units, early.counts.graded, early.counts.dueDays, early.gate.open, early.look], [181 * 20, 181 * 20, 181, false, null]);
  assert.equal(early.gate.why, `counts only until ${JUDGE.on}`);
  const readsResult = (t: string) => /\byes\b(?! is not null)(?!', 'no')(?!')|x->>'result'(?! in \('yes', 'no'\))|outcome/.test(t);
  const mine = asked.filter((t) => /btc15_buys|kxPast|bet_results/.test(t));
  assert.ok(mine.length > 1 && !mine.some(readsResult), "no statement selects how a window ended");
  const wait = await look(sql);
  assert.deepEqual([wait.gate.open, wait.look], [false, null]);
  assert.match(wait.gate.why, /waits for 2026-12-26-bp4-btc15-exchange-quote-forward/);
  await oldRead(sql);
  assert.equal((await look(sql, DAY_OF, true)).look, null, "dry keeps nothing");
  const k = (await look(sql)).look as unknown as { cell: OnceCell; also: { atFirstPrice: { buys: number } } };
  assert.deepEqual([k.cell.rows, k.cell.dueDays, finishOnce(k.cell, []).verdict, k.also.atFirstPrice.buys], [181 * 20, 181, "DID NOT PASS", 181 * 20], JSON.stringify(k.cell));
  await sql.query("update btc15_buys set price = 0.01");
  assert.deepEqual(((await look(sql, DAY_OF + 86_400_000)).look as unknown as { cell: OnceCell }).cell, k.cell, "read once");
});

test("a clear gain and a clear loss come out as such", async () => {
  for (const [win, word] of [[0.6, "PASSES"], [0.45, "LOSES MONEY"]] as const) {
    const sql = await freshStore();
    await halfYear(sql, win); await oldRead(sql);
    assert.equal(finishOnce(((await look(sql)).look as unknown as { cell: OnceCell }).cell, []).verdict, word);
  }
});

test("the status route counts and never says how a window ended; the health row is there only while the record should be filling", async () => {
  const sql = await freshStore();
  assert.equal(await buysCheck(sql, T), null, "off");
  await setBuys(sql, true);
  await sql.query("update kv set value = jsonb_set(value, '{since}', '\"2026-12-31T10:00:00Z\"') where key = 'card5-btc15-buys-switch'");
  assert.equal(await buysCheck(sql, Date.parse(JUDGE.from) + 3_600_000), null, "no window can be there yet");
  assert.equal((await buysCheck(sql, T))?.level, "amber");
  await run(sql, T, 0.6, ["0.53", "0.55"], ["0.54", "0.56"]);
  await run(sql, T + 2 * Q15, 0.54, ["0.53", "0.55"], null);
  assert.equal((await buysCheck(sql, T + 3 * Q15))?.level, "green");
  assert.equal((await buysCheck(sql, T + 20 * Q15))?.level, "amber");
  assert.equal(await buysCheck(sql, Date.parse(JUDGE.on)), null);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, seen_at) values
    ('kalshi', 'KXETH15M-27JAN051215-15', 'E1', 'ETH Up or Down - 15 minutes (Jan 5)', 'Target Price: $2,000', 'Crypto', 0.5, 0.49, 0.51, 1, 1, $1::timestamptz, '', false, $1::timestamptz),
    ('polymarket', 'P1', 'E2', 'Solana Up or Down - January 5, 7AM ET', 'Up', 'Crypto', 0.5, null, null, 1, 1, $1::timestamptz, '', false, $1::timestamptz)`, [iso(T)]);
  const { spy, asked } = spied(sql), s = await buysStatus(spy, T + 3 * Q15);
  const w = s.written as { all: { windows: number; called: number; bought: number }; whyNot: unknown[]; figures: { waited_seconds: number[] } };
  assert.deepEqual([w.all.windows, w.all.called, w.all.bought, w.whyNot, w.figures.waited_seconds.map((x) => Math.round(x * 10) / 10)], [2, 1, 1, [{ why: "our chance leaves under 2 cents", called: false, windows: 1 }], [21.5, 21.5, 21.5]]);
  assert.deepEqual(s.olderRecord.byDay, [{ day: "2027-01-05", windows: 2, priceUnder2MinOld: 2, bothSides: 2, atMost10CentsApart: 2, called: 1 }]);
  assert.deepEqual((s.shortQuestionsStored as Array<{ name: string; with_both_prices: number }>).map((r) => [r.name, r.with_both_prices]).sort(), [["KXETH15M", 1], ["Solana Up or Down", 0]]);
  assert.ok(!asked.some((t) => /bet_results|kxPast|outcome|\bhit\b/.test(t)));
  assert.doesNotMatch(JSON.stringify(s), /NaN|Infinity|undefined/);
});
