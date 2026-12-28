// src4 (free sources round 4 of 10, 2026-12-25): the props gate's archive route, the Sleeper pre-kickoff record, and
// their wiring. Run through scripts/src4-suite.test.mjs (no real network). Fixtures are hand-made in the shapes
// Kalshi's docs and Sleeper's docs show (no data was fetched from a builder's machine).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { quoteAt } from "../props-gate.ts";
import { ARCHIVE_SLOT, EMPTY_SLOT, GATE_ARCHIVE_SWITCH, MAX_ARCHIVE_EVENTS, closeOf, emptyEventStep, historicalCandlesPath, historicalEventMarketsPath, quoteAtAny } from "./gate-archive.ts";
import { src4Params } from "./params.ts";
import { judgedNow, nyDay, playerKey, readCell, readLine, seeded, sleeperIndex, sleeperPropsPlan, verdictOf, type SleeperPair } from "./sleeper-props.ts";
import type { LateBoardGame } from "../models3/props-late.ts";
import type { SleeperPlayer } from "../src1/parse.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const P = src4Params.sleeperProps;
const H = 3_600_000;

// ------------------------------------------------------------------ the props gate's archive route

test("archive candles: the archive's close (dollars) reads like the live close_dollars; blanks are none, never 0", () => {
  assert.equal(closeOf({ close_dollars: "0.4500" }), 0.45);
  assert.equal(closeOf({ close: "0.4500" }), 0.45);
  assert.ok(Number.isNaN(closeOf({ close: "" })));
  assert.ok(Number.isNaN(closeOf({ close: null })));
  assert.ok(Number.isNaN(closeOf(undefined)));
  const when = 1_764_000_000;
  const live = [
    { end_period_ts: when - 7200, yes_bid: { close_dollars: "0.40" }, yes_ask: { close_dollars: "0.44" } },
    { end_period_ts: when, yes_bid: { close_dollars: "0.41" }, yes_ask: { close_dollars: "0.45" } },
    { end_period_ts: when + 3600, yes_bid: { close_dollars: "0.90" }, yes_ask: { close_dollars: "0.95" } },
  ];
  // Kalshi's archive shape (docs: MarketCandlestickHistorical, BidAskDistributionHistorical open/low/high/close).
  const archived = live.map((c) => ({ end_period_ts: c.end_period_ts, yes_bid: { open: "0.30", low: "0.30", high: "0.99", close: c.yes_bid.close_dollars }, yes_ask: { open: "0.31", low: "0.31", high: "0.99", close: c.yes_ask.close_dollars }, price: { close: null }, volume: "10.00", open_interest: "5.00" }));
  assert.deepEqual(quoteAtAny(archived, when), { bid: 0.41, ask: 0.45 });
  assert.deepEqual(quoteAtAny(archived, when), quoteAt(live, when), "the same quote as the live route gives (the definition is unchanged)");
  assert.deepEqual(quoteAtAny(live, when), quoteAt(live, when));
  assert.equal(quoteAtAny(archived, when - 9000), null, "no candle at or before T-6h: none");
  assert.equal(quoteAtAny([{ end_period_ts: when, yes_bid: { close: "0.41" }, yes_ask: { close: "" } }], when), null, "a blank side: none");
  // The live quoteAt reads only close_dollars: on archive candles it finds nothing (why the archive needs its own reader).
  assert.equal(quoteAt(archived as never, when), null);
});

test("archive routes: the docs' paths, one event or one market each, hourly candles over the six hours to T-6h", () => {
  assert.equal(historicalEventMarketsPath("KXNFLRSHYDS-26NOV02BALMIA"), "/historical/markets?event_ticker=KXNFLRSHYDS-26NOV02BALMIA&limit=200");
  assert.equal(historicalEventMarketsPath("E", "abc=="), "/historical/markets?event_ticker=E&limit=200&cursor=abc%3D%3D");
  assert.equal(historicalCandlesPath("KXNFLRSHYDS-26NOV02BALMIA-DHENRY-75", 100, 21700), "/historical/markets/KXNFLRSHYDS-26NOV02BALMIA-DHENRY-75/candlesticks?start_ts=100&end_ts=21700&period_interval=60");
});

test("an event with no live markets: asked of the archive only with the switch on, at most a few a run, and only once", () => {
  assert.equal(emptyEventStep({ archiveOn: false, archiveAsked: 0, alreadyArchived: false }), "leave for later");
  assert.equal(emptyEventStep({ archiveOn: true, archiveAsked: 0, alreadyArchived: false }), "ask archive");
  assert.equal(emptyEventStep({ archiveOn: true, archiveAsked: MAX_ARCHIVE_EVENTS, alreadyArchived: false }), "leave for later");
  assert.equal(emptyEventStep({ archiveOn: true, archiveAsked: 0, alreadyArchived: true }), "skip");
});

test("props gate wiring: an empty live event is never written done; archived markets read the archive's candles; the switch is read", () => {
  const src = read("src/lib/props-gate.server.ts");
  assert.match(src, /from "@\/lib\/src4\/gate-archive"/);
  assert.match(src, /if \(!markets\.length\) \{[\s\S]*?emptyEventStep\([\s\S]*?EMPTY_SLOT[\s\S]*?continue;[\s\S]*?historicalEventMarketsPath\(eventTicker, mc\)/, "empty live answer: archive or 'empty' marker, never 'done'");
  assert.match(src, /if \(fromArchive\) \{\s*const data = \(await kalshiGet\(historicalCandlesPath\(rung\.ticker, when - 6 \* 3600, when\)\)\)[\s\S]*?quoteAtAny\(/);
  assert.match(src, /\.\.\.\(fromArchive \? \{ source: "kalshi archive \(\/historical\)" \} : \{\}\)/, "an archived unit says where its quote came from");
  assert.match(src, /select value from kv where key = \$\{GATE_ARCHIVE_SWITCH\}/);
  assert.match(src, /retry && emptyEventStep/, "an event written done with 0 players, or marked empty, is asked of the archive once");
  assert.match(src, /kind = 'props-gate-event' and slot = 'done'/, "the page counts done events only, not the new markers");
  // Every Kalshi request still goes through the site's one queue (audit22's caller name), never another client.
  assert.match(src, /return kalshi\(path, "other", "props gate"\);/);
  assert.doesNotMatch(src, /fetch\(/);
  assert.equal(GATE_ARCHIVE_SWITCH, "src4-gate-archive");
  assert.notEqual(ARCHIVE_SLOT, EMPTY_SLOT);
});

// ------------------------------------------------------------------ the Sleeper pre-kickoff record

const NOW = Date.parse("2027-01-03T15:00:00Z"); // a Sunday, 10:00 in New York
const players: SleeperPlayer[] = [
  { id: "1", name: "D.J. Moore", team: "CHI", position: "WR", injury: null, newsAt: null },
  { id: "2", name: "Derrick Henry", team: "BAL", position: "RB", injury: "Questionable", newsAt: null },
  { id: "3", name: "Josh Allen", team: "BUF", position: "QB", injury: null, newsAt: null },
  { id: "4", name: "Josh Allen", team: "JAX", position: "LB", injury: null, newsAt: null },
  { id: "5", name: "Kenneth Walker III", team: "SEA", position: "RB", injury: "Out", newsAt: null },
];
const add = [{ id: "1", count: 9000 }, { id: "9", count: 50 }];
const drop = [{ id: "2", count: 40000 }, { id: "5", count: 30000 }, { id: "1", count: 100 }];

function game(key: string, kickoffMs: number, rows: Array<Partial<LateBoardGame["rows"][number]> & { player: string }>): LateBoardGame {
  return { key, day: nyDay(kickoffMs), label: key, when: new Date(kickoffMs).toISOString(), rows: rows.map((r, i) => ({ team: "", stat: "rush", threshold: 50, ours: 0.5, ticker: `${key}-${i}`, closes: new Date(kickoffMs + 4 * H).toISOString(), ...r })) };
}

test("names: one key for D.J. Moore / DJ Moore and Kenneth Walker III / Kenneth Walker; a shared name needs the team", () => {
  assert.equal(playerKey("D.J. Moore"), playerKey("DJ Moore"));
  assert.equal(playerKey("Kenneth Walker III"), playerKey("Kenneth Walker"));
  assert.equal(playerKey("Amon-Ra St. Brown"), "amonrastbrown");
  const idx = sleeperIndex(players, add, drop);
  assert.deepEqual(readLine(idx, "DJ Moore", "CHI").trend, { list: "add", count: 9000, rank: 1 }, "on both lists: the larger count's list");
  assert.equal(readLine(idx, "Derrick Henry", "BAL").trend?.list, "drop");
  assert.equal(readLine(idx, "Derrick Henry", "BAL").injury, "Questionable");
  assert.equal(readLine(idx, "Josh Allen", null).state, "ambiguous");
  assert.equal(readLine(idx, "Josh Allen", "BUF").state, "not listed");
  assert.equal(readLine(idx, "Saquon Barkley", "PHI").state, "not listed", "not in the kept file: on no list");
});

test("plan: only games 1 to 4 hours from kickoff, fresh lists and board, both lists kept; the price is never an input", () => {
  const games = [
    game("EARLY", NOW + 0.5 * H, [{ player: "Derrick Henry", team: "BAL" }]),
    game("SOON", NOW + 2 * H, [{ player: "Derrick Henry", team: "BAL" }, { player: "DJ Moore", team: "CHI", ours: null }, { player: "Josh Allen" }, { player: "Saquon Barkley", team: "PHI" }, { player: "Kenneth Walker", team: "SEA" }]),
    game("LATE", NOW + 6 * H, [{ player: "Derrick Henry", team: "BAL" }]),
  ];
  const lists = { add, drop, readAt: NOW - H };
  const plan = sleeperPropsPlan(games, NOW - 2 * H, lists, players, NOW);
  assert.equal(plan.why, null);
  assert.deepEqual(plan.rows.map((r) => r.ticker), ["SOON-0", "SOON-3", "SOON-4"]);
  assert.deepEqual(plan.skipped, { "no chance of ours": 1, "name shared by two kept players": 1 });
  const henry = plan.rows[0];
  assert.equal(henry.slot, "2027-01-03");
  assert.equal(henry.ours, 0.5);
  assert.equal(henry.due, new Date(NOW + 6 * H + 2 * H).toISOString(), "due two hours after the contract's close");
  assert.equal(henry.detail.list, "drop");
  assert.equal(henry.detail.rank, 1);
  assert.equal(henry.detail.v, P.version);
  assert.equal(henry.detail.registerId, P.registerId);
  assert.equal(henry.detail.unnamedListed, 1, "add id 9 is not in the kept players file yet");
  assert.equal(henry.detail.hoursToKickoff, 2);
  assert.equal(plan.rows[1].detail.list, null);
  assert.equal(plan.rows[2].detail.injury, "Out");
  assert.equal(sleeperPropsPlan(games, NOW - 13 * H, lists, players, NOW).why, "no Props board read in the last 12 hours");
  assert.equal(sleeperPropsPlan(games, NOW - H, { ...lists, readAt: NOW - 4 * H }, players, NOW).why, "no Sleeper lists read in the last 3 hours");
  assert.equal(sleeperPropsPlan(games, NOW - H, { ...lists, readAt: NOW + 60_000 }, players, NOW).why, "no Sleeper lists read in the last 3 hours", "a read after now is not used");
  assert.equal(sleeperPropsPlan(games, NOW - H, { ...lists, drop: [] }, players, NOW).why, "the kept Sleeper lists are not both there");
  assert.equal(sleeperPropsPlan([games[0], games[2]], NOW - H, lists, players, NOW).why, "no game 1 to 4 hours before kickoff");
  const src = read("src/lib/src4/sleeper-props.ts");
  const code = src.split("// ------------------------------------------------------------------ the registered test's read")[0].split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
  assert.doesNotMatch(code, /price|crowd|yes_bid|quoted/i, "the write never reads the exchange's price");
});

type Q = { text: string; vals: unknown[] };
function fakeSql(kv: Record<string, unknown>, rows: { counts?: unknown[]; graded?: unknown[] } = {}) {
  const calls: Q[] = [];
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    const text = strings.join("?");
    calls.push({ text, vals });
    if (/select value from kv where key/.test(text)) return kv[String(vals[0])] !== undefined ? [{ value: kv[String(vals[0])] }] : [];
    if (/insert into estimates/.test(text)) return [{ id: calls.length }];
    return [];
  }) as unknown as import("../db.ts").Sql & { query: (t: string, v: unknown[]) => Promise<unknown[]> };
  (sql as unknown as { query: (t: string, v: unknown[]) => Promise<unknown[]> }).query = async (text: string, vals: unknown[]) => {
    calls.push({ text, vals });
    if (/^select count/.test(text.trim())) return rows.counts ?? [];
    if (/^update estimates/.test(text.trim())) return [{ id: 1 }, { id: 2 }];
    return rows.graded ?? [];
  };
  return { sql, calls };
}

test("write: one insert per line (on conflict nothing), kind props-sleeper, quoted = ours; grade copies the crowd row's hit", async () => {
  const m = await import("./sleeper-props.server.ts");
  const g = game("SOON", NOW + 2 * H, [{ player: "Derrick Henry", team: "BAL", ours: 0.62 }, { player: "Saquon Barkley", team: "PHI" }]);
  const { sql, calls } = fakeSql({ "page:props": { at: NOW - H, data: { games: [g] } } });
  const note = await m.writeSleeperProps(sql, { now: NOW, sleeper: async () => ({ add, drop, readAt: NOW - H, players }) });
  assert.equal(note, "sleeper props: wrote 2 of 2 (1 on a list)");
  const ins = calls.filter((c) => /insert into estimates/.test(c.text));
  assert.equal(ins.length, 2);
  assert.match(ins[0].text, /on conflict \(kind, subject, slot\) do nothing/);
  assert.deepEqual(ins[0].vals.slice(0, 3), ["props-sleeper", "SOON-0", "2027-01-03"]);
  assert.equal(ins[0].vals[4], 0.62);
  assert.equal(JSON.parse(String(ins[0].vals[5])).list, "drop");
  const quiet = fakeSql({});
  assert.equal(await m.writeSleeperProps(quiet.sql, { now: NOW, sleeper: async () => ({ add, drop, readAt: NOW - H, players }) }), "sleeper props: no Props board read in the last 12 hours");
  const graded = await m.gradeSleeperProps(sql, NOW);
  assert.equal(graded, "; sleeper props graded 2");
  const up = calls.find((c) => /^update estimates/.test(c.text.trim()));
  assert.equal(up?.vals[1], "props-sleeper");
  assert.match(up?.text ?? "", /kind = 'crowd' and graded_at is not null/);
  const broken = (async () => { throw new Error("db down"); }) as unknown as import("../db.ts").Sql;
  assert.match(await m.writeSleeperProps(broken, { now: NOW }), /^sleeper props failed: db down/, "never throws");
});

test("the test's read: price = the last crowd row at or before the write; voids and unpriced rows left out and counted", async () => {
  const m = await import("./sleeper-props.server.ts");
  const graded = [
    { list: "drop", hit: false, ours: 0.6, game: "A", day: "2027-01-03", price: 0.5 },
    { list: "drop", hit: false, ours: 0.6, game: "B", day: "2027-01-03", price: 0.4 },
    { list: "drop", hit: null, ours: 0.6, game: "B", day: "2027-01-03", price: 0.4 },
    { list: null, hit: true, ours: 0.5, game: "A", day: "2027-01-03", price: 0.5 },
    { list: "add", hit: true, ours: 0.5, game: "A", day: "2027-01-03", price: null },
  ];
  const { sql, calls } = fakeSql({}, { counts: [{ written: 5, graded: 5, drop: 3, add: 1 }], graded });
  const out = await m.readSleeperProps(sql, NOW);
  assert.deepEqual(out.leftOut, { void: 1, noPrice: 1 });
  assert.equal(out.cells.drop.n, 2);
  // algo11: before the judging point the counts and nothing else; after it the figures.
  assert.deepEqual([out.verdict, Object.keys(out.cells.drop)], ["running", ["n", "games", "days"]]);
  const due = (await m.readSleeperProps(sql, Date.parse("2027-02-18T00:00:00Z"))).cells.drop as { meanPriceResid: number; meanOursResid: number };
  assert.ok(Math.abs(due.meanPriceResid - -0.45) < 1e-9);
  assert.ok(Math.abs(due.meanOursResid - -0.6) < 1e-9);
  const q = calls.find((c) => /c\.made_at <= l\.made_at/.test(c.text));
  assert.ok(q, "the price is the crowd row made at or before the record's write");
  assert.match(q!.text, /order by c\.made_at desc limit 1/);
});

test("stats: the interval is seeded (same every read); the verdict follows the registered rule", () => {
  const r1 = seeded(P.bootstrap.seed);
  const r2 = seeded(P.bootstrap.seed);
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  const pairs: SleeperPair[] = [];
  for (let g = 0; g < 12; g++) for (let i = 0; i < 4; i++) pairs.push({ list: "drop", y: i === 0 ? 1 : 0, price: 0.5, ours: 0.55, game: `G${g}`, day: `2027-01-0${(g % 5) + 1}` });
  const cell = readCell(pairs);
  assert.equal(cell.n, 48);
  assert.equal(cell.games, 12);
  assert.equal(cell.days, 5);
  assert.ok(Math.abs((cell.meanPriceResid ?? 0) - -0.25) < 1e-9);
  assert.deepEqual(readCell(pairs).ci, cell.ci, "the same interval on every read");
  assert.ok(cell.ci && cell.ci[1] < 0);
  assert.equal(judgedNow(cell, NOW), true, "40 graded drop lines over 4 days");
  assert.equal(verdictOf(cell, true), "passes");
  assert.equal(verdictOf(cell, false), "running");
  const flat = readCell(pairs.map((p) => ({ ...p, price: 0.2 })));
  assert.equal(verdictOf(flat, true), "does not pass");
  assert.equal(verdictOf(readCell(pairs.slice(0, 8)), true), "too few to tell");
  assert.equal(judgedNow(readCell(pairs.slice(0, 8)), NOW), false);
  assert.equal(judgedNow(readCell(pairs.slice(0, 8)), Date.parse("2027-02-17T00:00:00Z")), true, "or after the judging date");
});

test("wiring: src1's warm job writes and grades the record after its reads, from the store only", () => {
  const src = read("src/lib/src1.server.ts");
  assert.match(src, /if \(deps\.sql && \(!only \|\| only\.includes\("sleeper"\)\) && until - Date\.now\(\) > 3000\) \{\s*const m = await import\("\.\/src4\/sleeper-props\.server\.ts"\);[\s\S]*?writeSleeperProps\(deps\.sql, \{ now \}\)[\s\S]*?gradeSleeperProps\(deps\.sql, now\)/);
  const server = read("src/lib/src4/sleeper-props.server.ts");
  assert.doesNotMatch(server, /fetch\(|https?:\/\//, "no outside request");
  assert.match(server, /storeOnly: true/);
});

test("wiring: the archive route has its connections row on the exchange host (never probed: the Kalshi row is); MOS's row says retired", async () => {
  const { CONNECTIONS } = await import("../connections.ts");
  const c = CONNECTIONS.find((x) => x.id === "kalshi-archive-candles");
  assert.equal(c?.host, "api.elections.kalshi.com");
  assert.equal(c?.paced, undefined, "the Kalshi row is the one paced probe of the host");
  assert.match(c?.noProbe ?? "", /same Kalshi queue/);
  assert.match(CONNECTIONS.find((x) => x.id === "nws-mos")?.name ?? "", /retired/);
});
