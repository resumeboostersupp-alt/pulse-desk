// The outside view on the boards (betsmedia3 stage B): the stored row per event, the board's order, filters and header
// counts, and the additions to market sentiment. The step and the page run against an in-memory Postgres with every
// migration applied; neither may ask an outside host.
//   node --experimental-strip-types --test src/lib/bet-outside/view.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { passes, rowOf, sortCards, summarise, type ViewRow } from "./view-board.ts";
import { outsideView } from "./outside-view.ts";
import type { OutsideRow, OutsideSummary } from "./outside-read.ts";
import { readMedia, type Article } from "../bet-media/read.ts";
import { marketSentiment } from "../bet-media/sentiment.ts";

aliasImports();
const { writeOutsideViews, viewRows } = await import("./view.server.ts");
const { valueBoard } = await import("../bet-value.server.ts");

const NOW = Date.now();
const soon = (h: number) => new Date(NOW + h * 3600_000).toISOString();
const row = (source: string, kind: OutsideRow["kind"], outcomeId: string, chance: number, more: Partial<OutsideRow> = {}): OutsideRow => ({ source, sourceName: source, kind, relation: "same", why: "Same question", question: "q", url: `https://${source}.example/q`, asOf: new Date(NOW - 3600_000).toISOString(), pairs: [{ outcomeId, label: "x", theirs: "x", chance }], chance: null, note: kind === "exchange" ? "the other exchange, real money" : "play money", traders: null, ...more });
const r = (key: string, over: Partial<ViewRow>): [string, ViewRow] => {
  const [venue, eventId] = key.split("|");
  return [key, { venue, eventId, at: "2026-12-12T12:00:00.000Z", outcomeId: "o", label: "o", market: 0.3, chance: null, gap: null, cost: null, spread: null, sources: 0, proxies: 0, weight: 0, verdict: "thin", beyond: false, stale: 0, coverage7: 0, stanceYes: 0, stanceNo: 0, stanceNeutral: 0, stanceWord: "none", ...over }];
};

test("the board's rules: a card with nothing never outranks a card with something; filters are off unless asked; the header counts what has nothing", () => {
  const cards = ["k|a", "k|b", "k|c", "k|d", "k|e"].map((key) => ({ key }));
  const rows = new Map<string, ViewRow>([
    r("k|b", { chance: 0.4, gap: 0.1, cost: 0.02, sources: 2, weight: 1.7, verdict: "higher", beyond: true, coverage7: 4, stanceYes: 3, stanceNo: 0, stanceNeutral: 1, stanceWord: "leans yes" }),
    r("k|c", { chance: 0.28, gap: -0.02, cost: 0.03, sources: 1, weight: 1, verdict: "agree", coverage7: 0 }),
    r("k|d", { coverage7: 9, stanceYes: 1, stanceNo: 2, stanceNeutral: 6, stanceWord: "mixed" }),
    r("k|e", { proxies: 1 }),
  ]);
  assert.deepEqual(sortCards(cards, rows, "default").map((c) => c.key), ["k|a", "k|b", "k|c", "k|d", "k|e"]);
  assert.deepEqual(sortCards(cards, rows, "gap").map((c) => c.key), ["k|b", "k|c", "k|a", "k|d", "k|e"], "largest gap first; the rest in the given order");
  assert.deepEqual(sortCards(cards, rows, "outside").map((c) => c.key).slice(0, 2), ["k|b", "k|c"]);
  assert.deepEqual(sortCards(cards, rows, "sources").map((c) => c.key).slice(0, 2), ["k|b", "k|c"]);
  assert.deepEqual(sortCards(cards, rows, "coverage").map((c) => c.key).slice(0, 2), ["k|d", "k|b"]);
  assert.deepEqual(sortCards(cards, rows, "media").map((c) => c.key).slice(0, 2), ["k|b", "k|d"], "the lean, not the count");
  const keep = (f: Parameters<typeof passes>[1]) => cards.filter((c) => passes(rows.get(c.key), f)).map((c) => c.key);
  assert.equal(keep({}).length, 5, "every filter is off by default");
  assert.deepEqual(keep({ view: true }), ["k|b", "k|c"]);
  assert.deepEqual(keep({ media: true }), ["k|b", "k|d"]);
  assert.deepEqual(keep({ beyond: true }), ["k|b"]);
  assert.deepEqual(keep({ view: true, media: true }), ["k|b"]);
  const s = summarise(cards.map((c) => c.key), rows);
  assert.deepEqual([s.events, s.withView, s.withMedia, s.withAny, s.none, s.beyond, s.proxyOnly, s.leansYes, s.leansNo], [5, 2, 2, 4, 1, 1, 1, 1, 0]);
  assert.deepEqual(s.byVerdict, { agree: 1, higher: 1, lower: 0, disagree: 0 });
  assert.equal(s.meanGap, 0.06);
  assert.match(s.line, /^Of 5 open events, 1 has no outside evidence at all\. 2 have an outside view/);
  assert.match(s.line, /1 gap is larger than fees and spread \(untested\)/);
  assert.ok(!/\bbet (yes|no)\b|\bbuy\b|\bsell\b/i.test(s.line));
  assert.match(summarise(["k|a"], new Map()).line, /No outside-view record is stored yet/);
  // No evidence at all is no row.
  const focus = { id: "A", label: "A", price: 0.3, bid: 0.29, ask: 0.31 };
  assert.equal(rowOf("kalshi", "E", outsideView("kalshi", focus, { rows: [], state: "none" }, null, NOW), 0, "t"), null);
  const withRow = rowOf("kalshi", "E", outsideView("kalshi", focus, { rows: [row("polymarket", "exchange", "A", 0.4)], state: "same" }, null, NOW), 0, "t")!;
  assert.deepEqual([withRow.chance, withRow.gap, withRow.sources, withRow.verdict, withRow.beyond], [0.4, 0.1, 1, "higher", true]);
  assert.equal(rowOf("kalshi", "E", outsideView("kalshi", focus, { rows: [], state: "none" }, null, NOW), 3, "t")!.coverage7, 3, "coverage alone is evidence");
});

test("market sentiment, item 4: volume against the event's own usual, the book as a number, the price against the first story", () => {
  const path: Array<[number, number]> = [];
  for (let h = 24; h >= 0; h--) path.push([NOW - h * 3600_000, h > 10 ? 0.3 : 0.36]);
  const base = { venue: "kalshi", outcomes: [{ id: "A", label: "Vance", price: 0.36, bid: 0.35, ask: 0.37, bidSize: 900, askSize: 300, changeDay: null, changeHour: null }], dollarsDay: 60_000, openInterest: null, paths: { "kalshi|A": path }, weekAgo: {}, before: null, now: NOW };
  const s = marketSentiment({ ...base, usual: { dollarsDay: 15_000, days: 6 } }, { lastDay: [NOW - 4 * 3600_000] });
  assert.deepEqual(s.volume, { ratio: 4, usual: 15_000, days: 6, word: "far above usual" });
  assert.equal(s.book?.imbalance, 0.5);
  assert.equal(s.news?.word, "the price moved before the first story");
  assert.equal(s.news?.hours, -6);
  assert.match(s.line, /\$60k traded in the last day \(far above usual: 4\.0 times its \$15k a day over 6 days\)/);
  assert.equal(marketSentiment({ ...base, usual: { dollarsDay: 15_000, days: 2 } }).volume, null, "fewer than three earlier days is not a usual");
  assert.equal(marketSentiment(base).news, null, "no story, nothing to compare");
  assert.equal(marketSentiment({ ...base, usual: { dollarsDay: 15_000, days: 6 } }, { lastDay: [NOW - 12 * 3600_000] }).news?.word, "the price moved after the first story");
  assert.equal(marketSentiment({ ...base, usual: { dollarsDay: 15_000, days: 6 } }, { lastDay: [NOW - 10.5 * 3600_000] }).news?.word, "the price moved with the first story");
});

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, eventId: string, event: string, outcome: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, change_hour, fee_rate, seen_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, 'https://x', $12, '', '', null, null, null, $13)`,
      [venue, id, eventId, event, outcome, o.category ?? "Economics", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.vol ?? 1000, o.closes ?? soon(240), o.exclusive ?? false, new Date(NOW).toISOString()],
    );
  await bet("kalshi", "KXCUT-1", "KXCUT", "Fed rate cut before 2027? (Before 2027)", "Cuts", { price: 0.3, bid: 0.29, ask: 0.31, vol: 5 });
  await bet("kalshi", "KXGDP-1", "KXGDP", "US GDP growth above 3% in Q4?", "Above 3%", { price: 0.5, bid: 0.49, ask: 0.51, vol: 50000 });
  await bet("kalshi", "KXQUIET-1", "KXQUIET", "Will a thing nobody covers happen?", "Yes", { price: 0.2, bid: 0.19, ask: 0.21, vol: 70000 });
  await bet("kalshi", "KXPROXY-1", "KXPROXY", "Will the other thing happen by March?", "Yes", { price: 0.6, bid: 0.59, ask: 0.61, vol: 10 });
  const outside = (eventId: string, rows: OutsideRow[], state: OutsideSummary["state"]) => sql.query(`insert into bet_outside (venue, event_id, read) values ('kalshi', $1, $2::jsonb)`, [eventId, JSON.stringify({ v: 1, at: new Date(NOW).toISOString(), state, rows, consensus: null, family: "economy", why: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null } })]);
  await outside("KXCUT", [row("polymarket", "exchange", "KXCUT-1", 0.42), row("manifold", "crowd", "KXCUT-1", 0.38, { traders: 400 })], "same");
  await outside("KXPROXY", [row("manifold", "crowd", "", 0.7, { relation: "proxy", chance: 0.7, pairs: [], why: "A related question" })], "proxy");
  const e = { title: "Fed rate cut before 2027? (Before 2027)", subject: "Economy", closesAt: soon(240), outcomes: [{ id: "KXCUT-1", label: "Cuts" }] };
  const art = (title: string, outlet: string, hoursAgo: number): Article => ({ id: title, title, outlet, source: "coindesk", url: `https://www.coindesk.com/${encodeURIComponent(title)}`, at: new Date(NOW - hoursAgo * 3600_000).toISOString() });
  const read = readMedia(e, [art("Fed raises benchmark interest rates by 25 basis points, as expected", "CoinDesk", 5), art("Fed Raises Rates by a Quarter Point Despite Trump Pressure, Lifting Benchmark to 4%-4.25%", "Benzinga", 8), art("Fed hikes rates again as inflation stays hot", "Decrypt", 30)], NOW, e.outcomes);
  assert.equal(read.state, "coverage");
  await sql.query(`insert into bet_media (venue, event_id, read) values ('kalshi', 'KXCUT', $1::jsonb)`, [JSON.stringify(read)]);
  return sql;
}

test("the step writes one row per event with outside evidence, the board sorts and filters by it across pages, and neither asks anyone", async () => {
  const sql = await seeded();
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network in this test");
  }) as typeof fetch;
  try {
    // Before the step has run: the board still answers, and says the record is not stored yet.
    const before = await valueBoard(sql, { venue: "kalshi", hasView: true });
    assert.equal(before.cards.length, 0);
    assert.match(before.viewSummary.line, /No outside-view record is stored yet/);
    assert.match(await writeOutsideViews(sql, { now: NOW, ladder: false }), /^outside views: 2 of 4 events have outside evidence \(1 with an outside view, 1 with coverage, 1 gaps beyond fees and spread\); (view marks wait for 12:00 UTC|\d+ view marks for \d{4}-\d\d-\d\d|view marks written today \(\d+\))$/);
    const rows = await viewRows(sql, "kalshi");
    assert.deepEqual([...rows.keys()].sort(), ["kalshi|KXCUT", "kalshi|KXPROXY"]);
    const cut = rows.get("kalshi|KXCUT")!;
    assert.equal(cut.outcomeId, "KXCUT-1");
    assert.equal(cut.sources, 2);
    assert.ok(Math.abs(cut.chance! - (0.42 * 1 + 0.38 * 0.4) / 1.4) < 1e-3);
    assert.equal(cut.verdict, "higher");
    assert.equal(cut.beyond, true);
    assert.equal(cut.coverage7, 3);
    assert.ok(cut.stanceNo >= 2, "three hike headlines are against a cut");
    assert.equal(cut.stanceWord, "leans no");
    const proxy = rows.get("kalshi|KXPROXY")!;
    assert.deepEqual([proxy.chance, proxy.sources, proxy.proxies, proxy.verdict], [null, 0, 1, "thin"]);
    // The board: default order is the usual one; sorting by gap brings the one covered card to the top of page one.
    const plain = await valueBoard(sql, { venue: "kalshi" });
    assert.deepEqual(plain.cards.map((c) => c.eventId), ["KXGDP", "KXQUIET", "KXPROXY", "KXCUT"], "most traded first, as before: the one covered event is last");
    assert.deepEqual((await valueBoard(sql, { venue: "kalshi", sort: "coverage" })).cards.map((c) => c.eventId), ["KXCUT", "KXGDP", "KXQUIET", "KXPROXY"], "the covered event first, the rest in the usual order");
    assert.deepEqual((await valueBoard(sql, { venue: "kalshi", sort: "gap", offset: 0 })).cards[0].eventId, "KXCUT");
    assert.equal(plain.sort, "default");
    assert.deepEqual([plain.viewSummary.events, plain.viewSummary.withView, plain.viewSummary.withMedia, plain.viewSummary.none, plain.viewSummary.beyond, plain.viewSummary.proxyOnly], [4, 1, 1, 2, 1, 1]);
    assert.match(plain.viewSummary.line, /^Of 4 open events, 2 have no outside evidence at all/);
    assert.equal(plain.viewRows["kalshi|KXCUT"].sources, 2);
    assert.equal(plain.viewRows["kalshi|KXQUIET"], undefined);
    assert.equal(plain.readings["kalshi|KXCUT"].view?.verdict, "higher", "the card and its stored row agree");
    assert.equal(plain.readings["kalshi|KXCUT"].voices?.experts.n, 1);
    assert.equal(plain.readings["kalshi|KXCUT"].voices?.public.n, 1);
    const only = await valueBoard(sql, { venue: "kalshi", hasView: true });
    assert.deepEqual(only.cards.map((c) => c.eventId), ["KXCUT"]);
    assert.deepEqual([only.total, only.scope], [1, 4]);
    assert.equal(only.viewSummary.events, 4, "the header counts the whole scope, not the filtered list");
    assert.deepEqual((await valueBoard(sql, { venue: "kalshi", beyond: true, hasMedia: true })).cards.map((c) => c.eventId), ["KXCUT"]);
    assert.equal((await valueBoard(sql, { venue: "kalshi", subject: "Sports", hasView: true })).cards.length, 0);
    assert.equal((await valueBoard(sql, { venue: "kalshi", sort: "drop table" })).sort, "default", "an unknown order is the default");
    // An event that loses its evidence loses its row; a closed event too.
    await sql.query(`delete from bet_outside where event_id = 'KXPROXY'`);
    assert.match(await writeOutsideViews(sql, { now: NOW + 1000, ladder: false }), /^outside views: 1 of 4 events/);
    assert.deepEqual([...(await viewRows(sql)).keys()], ["kalshi|KXCUT"]);
    assert.equal(calls.length, 0, "neither the step nor the page asks an outside host");
  } finally {
    globalThis.fetch = real;
  }
});
