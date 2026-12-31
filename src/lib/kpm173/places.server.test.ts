// kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances) against an in-memory Postgres and made-up exchanges. Part A: the
// regular gap check sends the very same requests with the switch on, every table and every other kept value stay the same, and only
// the page's Best bets list sees the added prices. Part B: a held chance reaches the page only while its switch is on. The stored
// list and the records are the same with both on. No real request is made.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { watchGaps } = await import("../bets.server.ts"), coinPlaces = await import("../card3/places.server.ts"), places = await import("./places.server.ts");
const { setCoinSwitch } = await import("../kpm158/live.server.ts"), guard = await import("../bets-guard.ts"), one = await import("../kpm164/one.server.ts");
const { newestAll, newestReads } = await import("../bets-board.server.ts"), { setSwitch } = await import("../kpm156/reading.server.ts");
const v2 = await import("../kpm156/view2.server.ts"), cards = await import("../kpm157/store.server.ts");
const HOUR = 3600_000, iso = (t: number) => new Date(t).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [key, JSON.stringify(value)]);

// ------------------------------------------------------------------ A: the gap check

/** One pair, one ladder that contradicts itself, one question whose bids add to over a dollar, 90 coin names, and 30 names of the Best bets list read 82 minutes ago. */
async function ready(now: number, coinsWanted: number) {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, event: string, outcome: string, bid: number, ask: number, key: string, o: { ev?: string; min?: number; exclusive?: boolean } = {}) => sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, exclusive, seen_at) values ($1,$2,$3,$4,$5,'Politics',$6,$7,$8,5000,9000,$9,'https://example.invalid/x',$10,0.07,$11,$12)`,
    [venue, id, o.ev ?? id, event, outcome, (bid + ask) / 2, bid, ask, iso(now + 60 * 24 * HOUR), key, o.exclusive ?? false, iso(now - (o.min ?? 20) * 60_000)]);
  await bet("kalshi", "PAIR-K", "Will it happen by June?", "Yes", 0.4, 0.41, "will it happen by june|yes");
  await bet("polymarket", "900", "Will it happen by June?", "Yes", 0.46, 0.47, "will it happen by june|yes");
  await bet("kalshi", "RUNG-90", "How high?", "Above 90", 0.3, 0.32, "", { ev: "HIGH" });
  await bet("kalshi", "RUNG-100", "How high?", "Above 100", 0.38, 0.4, "", { ev: "HIGH" });
  for (const x of ["A", "B", "C"]) await bet("kalshi", `FIELD-${x}`, "Who gets the job?", x, 0.4, 0.42, "", { ev: "FIELD", exclusive: true });
  for (let i = 0; i < 30; i += 1) await bet("kalshi", `BEST-${i}`, `Question ${i}?`, "Yes", 0.3, 0.33, "", { min: 82 });
  await bet("kalshi", "FRESH", "A fresh one?", "Yes", 0.3, 0.33, "", { min: 5 });
  const rows: Record<string, number[]> = {};
  for (let i = 0; i < coinsWanted; i += 1) rows[`kalshi|COIN-${i}`] = [0.05 + i / 1000, 0, 1, now + 12 * HOUR];
  await kv(sql, "kpm158-coins", { at: iso(now), version: "coins-own-v1", coins: {}, rows, waiting: [], missed: 0, counts: {} });
  await kv(sql, "cash-rate", { rate: 0.04, asOf: "2026-11-30" });
  await kv(sql, places.NAMES_KEY, { v: 1, at: iso(now - 6 * 60_000), ids: ["FRESH", ...Array.from({ length: 30 }, (_, i) => `BEST-${i}`), "NOT-STORED"] });
  await setCoinSwitch(sql, "record", true);
  await setCoinSwitch(sql, "show", true);
  await coinPlaces.setPlacesSwitch(sql, true);
  return sql;
}
function exchanges(refuse = false) {
  const sent: Array<{ what: string; names: string[] }> = [];
  const quote: Record<string, [number, number]> = { "PAIR-K": [0.4, 0.41], "900": [0.46, 0.47], "RUNG-90": [0.3, 0.32], "RUNG-100": [0.38, 0.4], "FIELD-A": [0.4, 0.42], "FIELD-B": [0.4, 0.42], "FIELD-C": [0.4, 0.42] };
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fake = async (input: unknown, init?: { body?: unknown }): Promise<Response> => {
    const url = new URL(String(input)), at = `${url.hostname}${url.pathname}`;
    if (url.searchParams.has("tickers")) {
      const names = url.searchParams.get("tickers")!.split(",");
      sent.push({ what: "kalshi list", names });
      if (refuse) return answer({}, 429);
      return answer({ markets: names.map((ticker) => { const [bid, ask] = quote[ticker] ?? [0.5, 0.52]; return { ticker, status: ticker === "BEST-3" ? "closed" : "active", yes_bid_dollars: String(bid), yes_ask_dollars: String(ask), yes_bid_size_fp: "300", yes_ask_size_fp: "400", rules_primary: "It resolves to Yes if it happens by June.", close_time: "2027-06-30T00:00:00Z" }; }) });
    }
    if (url.searchParams.has("id")) {
      const names = url.searchParams.getAll("id");
      sent.push({ what: "polymarket list", names });
      return answer(names.map((id) => { const [bid, ask] = quote[id] ?? [0.5, 0.52]; return { id, active: true, closed: false, bestBid: bid, bestAsk: ask, clobTokenIds: JSON.stringify([`T${id}`, `N${id}`]), description: "It resolves to Yes if it happens by June.", endDate: "2027-06-30T00:00:00Z", feesEnabled: false }; }));
    }
    if (at.endsWith("/books")) {
      const names = (JSON.parse(String(init?.body)) as Array<{ token_id: string }>).map((x) => x.token_id);
      sent.push({ what: "books", names });
      return answer(names.map((t) => { const [bid, ask] = quote[t.slice(1)] ?? [0.5, 0.52]; return { asset_id: t, bids: [{ price: String(bid), size: "700" }], asks: [{ price: String(ask), size: "800" }] }; }));
    }
    sent.push({ what: at, names: [] });
    return answer({});
  };
  return { sent, fake: fake as unknown as typeof fetch };
}
async function run(on: boolean, now: number, coinsWanted: number, refuse = false) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await ready(now, coinsWanted), real = globalThis.fetch, { sent, fake } = exchanges(refuse);
  if (on) await places.setPlaces(sql, "prices", true);
  globalThis.fetch = fake;
  try {
    return { sql, note: await watchGaps(sql), sent };
  } finally {
    globalThis.fetch = real;
    guard.forgetTurns(); guard.forgetRefusals();
  }
}
/** The count of requests is kept by slots of time. A run that crosses from one slot into the next has two where the other has one: added together here, so no clock decides this test. */
function oneSlot(r: Record<string, unknown>): Record<string, unknown> {
  if (!String(r.key).startsWith("exchange-requests:")) return r;
  const v = r.value as { buckets?: Record<string, Record<string, Record<string, number>>> }, sum: Record<string, Record<string, number>> = {};
  for (const slot of Object.values(v.buckets ?? {})) for (const [venue, lanes] of Object.entries(slot)) for (const [lane, n] of Object.entries(lanes)) (sum[venue] ??= {})[lane] = (sum[venue][lane] ?? 0) + n;
  return { ...r, value: { ...v, buckets: Object.fromEntries(Object.entries(sum).sort().map(([k, x]) => [k, Object.fromEntries(Object.entries(x).sort())])) } };
}
/** Every row of every table, moments left out, this round's own values apart. */
async function everything(sql: Sql) {
  const out: Record<string, string> = {}, mine = [places.PLACES_SWITCH, places.CHECK_KEY, places.LIST_KEY] as string[];
  for (const { t } of (await sql.query("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")) as unknown as Array<{ t: string }>) {
    const rows = (await sql.query(`select * from "${t}" order by 1`)) as unknown as Array<Record<string, unknown>>, kept = t === "kv" ? rows.filter((r) => !mine.includes(String(r.key))).map(oneSlot) : rows;
    if (kept.length) out[t] = JSON.stringify(kept).replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|\+00)?/g, "T").replace(/"\d{13}":/g, '"T":').replace(/"(minutes|years|yearly|days|cash|age)":[\d.e-]+/g, '"$1":0');
  }
  return out;
}
const kalshiLists = (r: { sent: Array<{ what: string; names: string[] }> }) => r.sent.filter((x) => x.what === "kalshi list");

test("the same requests in the same order, never one more; own names first, coin names next, and nobody loses a place", async () => {
  const now = Date.now();
  await run(false, now, 40); // a series' fee is asked once a process: here, before the two that are compared
  for (const coins of [40, 190]) {
    const off = await run(false, now, coins), on = await run(true, now, coins);
    assert.match(off.note, /^gaps: [1-9]\d* open/);
    assert.equal(on.note, off.note);
    assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what), "not one request more");
    assert.equal(kalshiLists(off).length, 3, "the ladder, the pair and the question with too many bids");
    for (const [i, x] of on.sent.entries()) {
      assert.ok(x.names.length <= 100 && x.names.length === new Set(x.names).size);
      assert.deepEqual(x.names.slice(0, off.sent[i].names.length), off.sent[i].names, "all it asked for before, in its old place");
    }
    assert.deepEqual(await everything(on.sql), await everything(off.sql));
    for (const read of [newestAll, newestReads]) assert.deepEqual([...(await read(on.sql))].map(([k, q]) => [k, q.bid]), [...(await read(off.sql))].map(([k, q]) => [k, q.bid]), "no board, card or record sees the added prices");
    const added = kalshiLists(on).flatMap((x) => x.names.filter((n) => n.startsWith("BEST-") || n === "FRESH" || n === "NOT-STORED"));
    assert.deepEqual([added.length, new Set(added).size, added.includes("FRESH"), added.includes("NOT-STORED")], [30, 30, false, false], "each old name once, even with 190 coin names before them");
    assert.equal(kalshiLists(on).flatMap((x) => x.names).filter((n) => n.startsWith("COIN-")).length, kalshiLists(off).flatMap((x) => x.names).filter((n) => n.startsWith("COIN-")).length);
  }
});

test("the page's list sees the new price with its own time; switched off it is gone at once; one that is closed stays old", async () => {
  const now = Date.now(), r = await run(true, now, 40), keys = ["kalshi|BEST-1", "kalshi|BEST-3", "kalshi|FRESH"];
  const q = await one.newestQuotes(r.sql, keys), age = (k: string) => Math.round((now - Date.parse(q[k].at!)) / 60_000);
  assert.deepEqual([q[keys[0]].ask, q[keys[0]].askSize, age(keys[0]) <= 0], [0.52, 400, true]);
  assert.deepEqual([q[keys[1]].ask, age(keys[1])], [0.33, 82], "no answer for it: the old price keeps its old time");
  assert.deepEqual([q[keys[2]].ask, age(keys[2])], [0.33, 5]);
  assert.equal(await places.openPlaces(r.sql).then((p) => p?.wanted), 1, "asked again only for what is still old");
  await places.setPlaces(r.sql, "prices", false);
  assert.equal((await one.newestQuotes(r.sql, keys))[keys[0]].ask, 0.33);
  assert.equal(((await r.sql.query("select 1 from kv where key = any($1::text[])", [[places.CHECK_KEY, places.LIST_KEY]])) as unknown[]).length, 0);
});

test("a refusal ends it as before, with the same requests; a list over an hour old is not asked for", async () => {
  const now = Date.now(), off = await run(false, now, 40, true), on = await run(true, now, 40, true);
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what));
  assert.equal((await places.placeReads(on.sql)).size, 0);
  assert.equal(await places.openPlaces(on.sql, now + 2 * HOUR), null);
  assert.equal(await places.openPlaces(off.sql, now), null, "off: nothing");
});

test("the Politics board's pages are listened to only in the database's minutes, while on, and each price has its page's moment", async () => {
  const slot = Math.floor(Date.now() / (30 * 60_000)) * 30 * 60_000 + 4 * 60_000, sql = await ready(slot, 0);
  const page = (bid: number) => [{ markets: [{ ticker: "BEST-1", status: "active", yes_bid_dollars: String(bid), yes_ask_dollars: "0.6000" }, { ticker: "OTHER", status: "active", yes_bid_dollars: "0.1", yes_ask_dollars: "0.2" }] }];
  assert.equal(await places.openPages(slot, sql), null, "off: nobody listens");
  await places.setPlaces(sql, "prices", true);
  assert.equal(await places.openPages(slot + 15 * 60_000, sql), null, "outside the database's minutes nobody listens");
  const pages = (await places.openPages(slot, sql))!;
  pages.hear(page(0.5), slot - 60_000);
  pages.hear(page(0.4), slot - 3 * 60_000);
  await pages.keep();
  assert.deepEqual([...(await places.placeReads(sql))].map(([k, q]) => [k, q.at, q.bid]), [["kalshi|BEST-1", iso(slot - 60_000), 0.5]]);
});

test("the Politics board's walk itself: the same six pages asked, with the listener and without", async () => {
  const src = readFileSync(new URL("../odds.functions.ts", import.meta.url), "utf8"), walk = src.slice(src.indexOf("async function kalshiPolitics"), src.indexOf("const fields: Field[] = [];", src.indexOf("async function kalshiPolitics")));
  assert.equal(walk.match(/await kalshi\(/g)?.length, 1, "one asking line in the walk, as before");
  assert.ok(walk.indexOf("pages?.hear(") > walk.indexOf("await kalshi("), "it hears what has come, and decides nothing");
  const own = readFileSync(new URL("./places.server.ts", import.meta.url), "utf8") + readFileSync(new URL("./places.ts", import.meta.url), "utf8");
  assert.doesNotMatch(own, /fetch\(|getJson|kalshi\(/, "nothing in this round's files can send a request");
});

// ------------------------------------------------------------------ B: the rows about news and price, and the whole chain

/** The next 15:03 UTC, the hour of the day from which each daily record is due, whenever the test runs. */
const DAY = 24 * HOUR, NOW = (Math.floor((Date.now() - 15 * HOUR) / DAY) + 1) * DAY + 15 * HOUR + 3 * 60_000, ago = (min: number) => iso(NOW - min * 60_000);
async function chain(on: boolean) {
  const sql = await migratedDb();
  const bet = async (venue: string, id: string, o: { change?: number; min?: number; chance?: number; readMin?: number } = {}) => {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
      values ($1, $2, $3, $4, 'Yes', 'Culture', 0.4, 0.39, 0.41, 9000, 9000, $5, '', '', null, 'AP', 300, 300, $6, true, $7)`, [venue, id, `E-${id}`, `Question ${id}`, iso(NOW + 20 * DAY), o.change ?? null, ago(o.min ?? 30)]);
    if (o.change != null) await sql.query(`insert into bet_media (venue, event_id, read, at) values ($1, $2, $3::jsonb, $4)`, [venue, `E-${id}`, JSON.stringify({ v: 1, state: "none", n7: 0, stance: [] }), ago(10)]);
    if (o.chance != null) await sql.query(`insert into bet_outside (venue, event_id, read) values ($1, $2, $3::jsonb)`, [venue, `E-${id}`, JSON.stringify({ v: 1, at: ago(1), family: "politics", familyLabel: "Politics", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "",
      rows: [{ source: "manifold", sourceName: "Manifold", kind: "crowd", relation: "same", why: "", question: "", url: `u/${id}`, asOf: ago(o.readMin ?? 35), pairs: [{ outcomeId: id, label: "", theirs: "Yes", chance: o.chance }], chance: null, note: "", traders: 200 }] })]);
  };
  for (let i = 0; i < 24; i += 1) await bet("polymarket", `Q${i}`, { chance: 0.6 + i / 100 });
  await bet("kalshi", "BARE", { change: 0.09, min: 82 });
  await bet("kalshi", "HELD", { change: 0.09, chance: 0.41 });
  await bet("kalshi", "OLD", { change: 0.09, chance: 0.41, readMin: 400 });
  await bet("polymarket", "coin", { change: -0.09 });
  await kv(sql, "kpm158-coins", { at: ago(20), version: "coins-own-v1", coins: {}, rows: { "polymarket|coin": [0.42, 0.4, 0.44, NOW + 5 * DAY] }, waiting: [], missed: 0, counts: {} });
  for (const key of [v2.VIEW2_SWITCH_KEY, cards.SWITCH_KEY, one.ONE_SWITCH_KEY]) await setSwitch(sql, key, true, NOW);
  if (on) {
    for (const what of ["prices", "chances"]) await places.setPlaces(sql, what, true);
    await kv(sql, places.CHECK_KEY, { v: 1, at: ago(6), wanted: 1, asked: 1, room: [9], got: 1, quotes: { BARE: { at: ago(6), price: 0.45, bid: 0.44, ask: 0.46, bidSize: 5, askSize: 5 } } });
  }
  await v2.makeView2(sql, NOW);
  const stored = (await v2.shownView2(sql, NOW))!, page = await one.oneShown(sql, stored, await one.addedOn(sql), {}, NOW);
  await cards.makeCards(sql, NOW);
  const all = async (q: string) => JSON.stringify(await sql.query(q));
  return { sql, stored, page, records: [JSON.stringify(stored), await all("select venue, event_id, day, outcome_id, chance_one, chance_two, bid, ask, quote_at, lean_one, lean_two, sources from outside_view2_marks order by venue, event_id"), await all("select venue, id, side, kind, rule, unit, price, fee, price_at, chance, words from bet_shown where what = 'lean' order by id")] };
}
const off = await chain(false), on = await chain(true);
const row = (c: typeof on, id: string) => c.page.rows.find((r) => r.leg.id === id)!;

test("the stored list and its records are the same with both switches on as with both off", () => {
  for (const x of off.records) assert.ok(x.length > 50, "nothing there: the comparison would prove nothing");
  assert.deepEqual(on.records, off.records);
});

test("on the page: the same rows in the same order; the old price is newer, and only a fresh held chance is used", () => {
  assert.deepEqual(on.page.rows.map((r) => [r.key, r.rank]), off.page.rows.map((r) => [r.key, r.rank]));
  assert.deepEqual([row(off, "BARE").leg.quoteAt, row(on, "BARE").leg.quoteAt], [ago(82), ago(6)]);
  assert.deepEqual(["BARE", "HELD", "OLD", "coin"].map((id) => row(off, id).one!.limit.is), ["none", "none", "none", "none"]);
  assert.deepEqual(["BARE", "HELD", "OLD", "coin"].map((id) => [row(on, id).one!.limit.is, row(on, id).one!.spare?.from]), [["none", undefined], ["doubt", "others"], ["none", undefined], ["doubt", "ours"]]);
});

test("the counts say why a price is old and what is held for the rows without a chance, with the switches off", async () => {
  type S = { switches: { prices: { on: boolean } }; kalshi: { over45Min: number; whyOld: unknown; oldByRow: unknown; laterReadHeldButNotUsed: number }; noChance: { rows: number; byKind: unknown; byCategory: unknown; held: unknown; limitsWithout: unknown; limitsWith: unknown } };
  const s = (await places.placesStatus(off.sql, NOW)) as unknown as S;
  assert.deepEqual([s.switches.prices.on, s.kalshi.over45Min, s.kalshi.oldByRow, s.kalshi.laterReadHeldButNotUsed], [false, 1, { divergence: 1 }, 0]);
  assert.equal(Object.values(s.kalshi.whyOld as Record<string, number>).reduce((a, b) => a + b, 0), 1);
  assert.deepEqual(s.noChance, { rows: 4, byKind: { "the price moved, no news found": 4 }, byCategory: { Culture: 4 }, held: { none: 1, "fresh, from other sources": 1, "only an old one from other sources": 1, "fresh, our own coin chance": 1 }, inOurTables: { coin_chances: 0, score_chances: 0, own_game_chances: 0, bet_refs: 0 }, limitsWithout: { "none: no chance of ours": 4 }, limitsWith: { "none: no chance of ours": 2, doubt: 2 } });
  assert.match(String(((await places.placesStatus(await migratedDb(), NOW)) as { list: string }).list), /next half-hourly run/);
});

test("the names kept beside the list are its Kalshi bets", async () => {
  const [r] = (await off.sql.query("select value from kv where key = $1", [places.NAMES_KEY])) as Array<{ value: { at: string; ids: string[] } }>;
  assert.deepEqual([r.value.at, [...r.value.ids].sort()], [off.stored.at, ["BARE", "HELD", "OLD"]]);
});

test("two runs, one of which crosses into the next slot of the request count, still compare equal", async () => {
  type Slots = Record<string, Record<string, Record<string, number>>>;
  const slots = (n: number): { key: string; value: { retry: object; buckets: Slots } } => ({ key: "exchange-requests:a", value: { retry: {}, buckets: n === 1 ? { "1": { kalshi: { other: 5, alone: 2 }, polymarket: { other: 1 } } } : { "1": { kalshi: { other: 3 } }, "2": { polymarket: { other: 1 }, kalshi: { alone: 2, other: 2 } } } } });
  assert.deepEqual(JSON.stringify(oneSlot(slots(2))), JSON.stringify(oneSlot(slots(1))));
  const more = slots(2); more.value.buckets["2"].kalshi.other = 3;
  assert.notEqual(JSON.stringify(oneSlot(more)), JSON.stringify(oneSlot(slots(1))), "one request more is still seen");
});
