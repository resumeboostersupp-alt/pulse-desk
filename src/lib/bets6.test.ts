// bets6 (owner 2026-12-19: "Continue upgrading our kalshi and polymarket tabs"): the verdict rule's forward record in a
// bettor's words (how often each edge kind's BUYs won against what their prices implied), per exchange, on the boards'
// record line. Pure rules on made-up rows.
//   node --experimental-strip-types --test src/lib/bets6.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdClockBefore } from "./test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

type G = import("./bet-verdict.ts").GradedVerdict;
const row = (i: number, over: Partial<G> = {}): G => {
  const day = `2026-12-${String(1 + (i % 18)).padStart(2, "0")}`;
  return { kind: "history", result: 0, placebo: null, edge: 0.03, closeDay: day, closesAt: `${day}T20:00:00.000Z`, venue: "kalshi", price: 0.5, won: false, ...over };
};
/** n rows bought at `price` of which `wins` won, each graded at its own result after a 1¢ fee. */
const rows = (n: number, wins: number, price: number, over: Partial<G> = {}) =>
  Array.from({ length: n }, (_, i) => {
    const won = i < wins;
    return row(i, { price, won, result: (won ? 1 : 0) - price - 0.01, ...over });
  });

test("hitSummary: hit rate against the prices paid, and 'worse' only at a clustered t of 2 or more", async () => {
  const { hitSummary } = await import("./bet-verdict.ts");
  // 300 BUYs at 60¢ that won 45%: clearly worse than their prices implied.
  const bad = hitSummary(rows(300, 135, 0.6), "history");
  assert.equal(bad.graded, 300);
  assert.equal(bad.hits, 135);
  assert.ok(Math.abs((bad.hitRate as number) - 0.45) < 1e-9);
  assert.ok(Math.abs((bad.implied as number) - 0.6) < 1e-9);
  assert.ok(Math.abs((bad.gap as number) - -0.15) < 1e-9);
  assert.ok((bad.gapT as number) <= -2, String(bad.gapT));
  assert.equal(bad.worse, true);
  // 20 BUYs a little under their price: too few to call worse.
  const thin = hitSummary(rows(20, 9, 0.5), "history");
  assert.equal(thin.worse, false);
  // Winning as often as the price implied is not worse.
  assert.equal(hitSummary(rows(300, 180, 0.6), "history").worse, false);
  // A cross pair's price implies nothing about winning: no implied chance and never "worse".
  const cross = hitSummary(rows(300, 30, 0.97, { kind: "cross" }), "cross");
  assert.equal(cross.implied, null);
  assert.equal(cross.worse, false);
  // Voided rows (no result) are left out; other kinds are not counted.
  const mixed = hitSummary([...rows(10, 5, 0.5), row(99, { result: null, won: null }), ...rows(5, 5, 0.5, { kind: "fair" })], "history");
  assert.equal(mixed.graded, 10);
  // Nothing graded.
  const none = hitSummary([], "fair");
  assert.deepEqual([none.graded, none.hitRate, none.implied, none.mean, none.worse], [0, null, null, null, false]);
});

test("hitWords: count, hit rate against the prices, mean after fees, and the warning", async () => {
  const { hitSummary, hitWords } = await import("./bet-verdict.ts");
  assert.equal(hitWords(null), "none graded yet");
  assert.equal(hitWords(hitSummary(rows(300, 135, 0.6), "history")), "300 graded, won 45% vs 60% its prices implied, -16¢ a share after fees: worse than its prices implied so far");
  assert.equal(hitWords(hitSummary(rows(300, 285, 0.97, { kind: "cross", result: 0.02 }), "cross")), "300 graded, 95% paid back their dollar, +2¢ a share after fees");
});

test("verdictRecord keeps the registered cells and adds the hit summaries, in all and per exchange", async () => {
  const { verdictRecord } = await import("./bet-verdict.ts");
  const all = [...rows(200, 80, 0.5), ...rows(100, 60, 0.5, { venue: "polymarket" })];
  const rec = verdictRecord(all, Date.parse("2026-12-19T00:00:00Z"));
  assert.equal(rec.cells.history.state, "collecting");
  assert.equal(rec.cells.history.graded, 300);
  assert.equal(rec.hits?.history.graded, 300);
  assert.equal(rec.byVenue?.kalshi.history.graded, 200);
  assert.ok(Math.abs((rec.byVenue?.kalshi.history.hitRate as number) - 0.4) < 1e-9);
  assert.equal(rec.byVenue?.kalshi.history.worse, true);
  assert.equal(rec.byVenue?.polymarket.history.worse, false);
  // Rows read before bets6 (no venue, price or won) still give the registered cells, and no split.
  const old = verdictRecord(all.map(({ venue: _v, price: _p, won: _w, ...r }) => r), Date.parse("2026-12-19T00:00:00Z"));
  assert.equal(old.cells.history.graded, 300);
  assert.deepEqual(old.byVenue, {});
  assert.equal(old.hits?.history.hitRate, null);
});

test("recordLine: a market quotes its own exchange's BUYs of the edge's kind", async () => {
  const { hitSummary, recordLine } = await import("./bet-verdict.ts");
  const k = hitSummary(rows(300, 135, 0.6), "history");
  const p = hitSummary(rows(50, 30, 0.6, { venue: "polymarket" }), "history");
  const rec = { own: { history: { graded: 350, mean: -0.1, state: "collecting", hits: hitSummary([...rows(300, 135, 0.6), ...rows(50, 30, 0.6)], "history") } }, byVenue: { kalshi: { history: k }, polymarket: { history: p } } };
  assert.match(recordLine("history", rec, null, "kalshi"), /^not tested yet: Kalshi BUYs so far 300 graded, judged 2027-06-30/);
  assert.match(recordLine("history", rec, null, "polymarket"), /^not tested yet: Polymarket BUYs so far 50 graded, judged/);
  // No split for this exchange: every exchange's.
  assert.match(recordLine("history", { own: rec.own }, null, "kalshi"), /^not tested yet: BUYs so far 350 graded/);
  // A judged state still wins.
  assert.match(recordLine("history", { own: { history: { ...rec.own.history, state: "did not pass" } } }, null, "kalshi"), /^tested: did not pass/);
});

test("the board's record line: this exchange's kinds as counts while open, a judged failure first and with its result", async () => {
  const { aliasImports } = await import("./test-pglite.ts");
  aliasImports();
  const { hitSummary } = await import("./bet-verdict.ts");
  const { boardRecord } = await import("./bets-board.server.ts");
  const { recordSentence } = await import("./bet-verdict.ts");
  const k = { history: hitSummary(rows(300, 135, 0.6), "history"), cross: hitSummary(rows(40, 40, 0.97, { kind: "cross", result: 0.02 }), "cross") };
  const open = boardRecord({ record: { byVenue: { kalshi: k } } }, "kalshi");
  assert.deepEqual(open.kinds.map((x) => [x.kind, x.words, x.worse]), [["history", "300 graded", false], ["cross", "40 graded", false], ["fair", "none graded yet", false], ["ladder", "none graded yet", false]], "tests1: no result of an open test");
  const b = boardRecord({ record: { byVenue: { kalshi: k }, own: { history: { graded: 300, mean: -0.16, state: "did not pass" } } } }, "kalshi");
  assert.match(b.kinds[0].words, /won 45% vs 60% its prices implied/);
  assert.deepEqual(b.kinds.map((x) => x.kind), ["history", "cross", "fair", "ladder"]);
  assert.equal(boardRecord({ record: {}, ladderWords: "12 graded so far" }, "kalshi").kinds[0].kind, "ladder");
  assert.equal(b.kinds[0].worse, true);
  assert.equal(b.kinds[2].words, "none graded yet");
  // No record at all (an older kv): every kind says so.
  assert.ok(boardRecord(null, "polymarket").kinds.every((x) => x.words === "none graded yet"));
  assert.match(recordSentence(b, "Kalshi"), /^Kalshi's BUYs so far \(not tested yet, judged 2027-06-30\): history at this price 300 graded/);
});

test("wonOf: a single side won when result + cost is its dollar; a pair when both legs paid its dollar back", async () => {
  const { aliasImports } = await import("./test-pglite.ts");
  aliasImports();
  const { wonOf } = await import("./bet-verdict-job.server.ts");
  assert.equal(wonOf({ kind: "history", result: 0.58, cost: 0.42 }), true);
  assert.equal(wonOf({ kind: "history", result: -0.42, cost: 0.42 }), false);
  assert.equal(wonOf({ kind: "cross", result: 0.03, cost: 0.47, other_cost: 0.5 }), true);
  assert.equal(wonOf({ kind: "cross", result: -0.97, cost: 0.47, other_cost: 0.5 }), false);
  assert.equal(wonOf({ kind: "fair", result: null, cost: 0.3 }), null);
});

// ------------------------------------------------------------------ items 3 and 4: depth behind a BUY, the quote's time

const NOW = Date.parse("2026-12-19T18:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const mkt = (over: Record<string, unknown> = {}) => ({ venue: "kalshi", id: "K-1", event: "Highest temperature in Chicago today?", category: "Climate and Weather", price: 0.2, bid: 0.19, ask: 0.21, bidSize: 2000, askSize: 2000, feeRate: 0.07, closesAt: new Date(NOW + 3 * 86400000).toISOString(), seenAt: ago(10), volumeDay: 5000, ...over });
type Cell = import("./bet-value.ts").RecordCell;
const cell = (over: Partial<Cell> = {}): Cell => ({ venue: "kalshi", subject: "Weather", band: 1, n: 400, questions: 150, won: 0.34, wonLo: 0.3, wonHi: 0.38, price: 0.18, paid: 0.2, result: 0.14, resultLo: 0.05, resultHi: 0.2, verdict: "beat", from: "2026-12-09", to: "2026-12-13", ...over });

test("fillFor: contracts and dollars at the price a BUY pays, and whether $25 fits there", async () => {
  const { fillFor } = await import("./bets6.ts");
  const yes = fillFor(mkt(), "yes")!;
  assert.equal(yes.price, 0.21);
  assert.equal(yes.contracts, 2000);
  assert.equal(yes.fills, true);
  assert.equal(yes.wants, 120);
  assert.equal(yes.words, "2,000 contracts ($420) at 21¢: $25 fills at the price, no slippage");
  // No is bought at one less the bid, from the contracts at the bid.
  const no = fillFor(mkt({ bidSize: 50 }), "no")!;
  assert.ok(Math.abs(no.price - 0.81) < 1e-9);
  assert.equal(no.contracts, 50);
  assert.equal(no.fills, true);
  const thin = fillFor(mkt({ askSize: 60 }), "yes")!;
  assert.equal(thin.fills, false);
  assert.equal(thin.words, "only 60 contracts ($13) at 21¢: $25 (120 contracts) would not fill at the price");
  // No size listed: unknown, never called short.
  const unknown = fillFor(mkt({ askSize: null }), "yes")!;
  assert.equal(unknown.fills, null);
  assert.match(unknown.words, /not listed/);
  assert.equal(fillFor(mkt({ ask: null }), "yes"), null);
});

test("shownVerdict: a BUY that cannot fill $25 shows NO BET with the depth; the registered verdict is kept beside it", async () => {
  const { verdictFor } = await import("./bet-verdict.ts");
  const { shownVerdict } = await import("./bets6.ts");
  const m = mkt({ askSize: 60 });
  const raw = verdictFor(m, { cells: [cell()] }, NOW);
  assert.equal(raw.call, "BUY YES"); // $12.60 resting clears the registered $10 floor
  const shown = shownVerdict(raw, m, NOW);
  assert.equal(shown.call, "NO BET");
  assert.equal(shown.wasCall, "BUY YES");
  assert.match(shown.reason, /^only 60 contracts \(\$13\) at 21¢: \$25 \(120 contracts\) would not fill at the price: not acted on$/);
  assert.equal(shown.kind, null);
  assert.equal(shown.edges.length, raw.edges.length);
  // Deep enough: the BUY stands with its depth and both times.
  const ok = shownVerdict(verdictFor(mkt(), { cells: [cell()] }, NOW), mkt(), NOW);
  assert.equal(ok.call, "BUY YES");
  assert.equal(ok.fill?.fills, true);
  assert.equal(ok.quoteAt, ago(10));
  assert.equal(ok.at, new Date(NOW).toISOString());
  // NO BET passes through with its times.
  const none = shownVerdict(verdictFor(mkt(), { cells: [] }, NOW), mkt(), NOW);
  assert.equal(none.call, "NO BET");
  assert.equal(none.fill, undefined);
});

test("minutesPastCadence: zero within the half-hour re-read, minutes past it after", async () => {
  const { minutesPastCadence } = await import("./bets6.ts");
  assert.equal(minutesPastCadence(ago(10), NOW), 0);
  assert.ok(Math.abs((minutesPastCadence(ago(38), NOW) as number) - 8) < 1e-9);
  assert.equal(minutesPastCadence(null, NOW), null);
});

// ------------------------------------------------------------------ item 2: ladder contradictions (register 2026-12-19-bets6-ladder-forward)

const rung = (id: string, outcome: string, bid: number, ask: number, over: Record<string, unknown> = {}) => ({ ...mkt({ id, bid, ask, price: (bid + ask) / 2, feeRate: 0.035, event: "S&P 500 close on Friday?", category: "Financials" }), eventId: "EV-1", outcome, ...over });

test("ladderEdges: an easier rung priced under a harder one locks a gap after both fees, named on both rungs", async () => {
  const { ladderEdges } = await import("./bets6.ts");
  // "Above 6,000" must be at least as likely as "Above 6,100", yet its ask (40¢) is under the other's bid (45¢).
  const rows = [rung("K-6000", "Above 6,000", 0.38, 0.4), rung("K-6100", "Above 6,100", 0.45, 0.47), rung("K-6200", "Above 6,200", 0.2, 0.22)];
  const got = ladderEdges(rows, NOW);
  const easy = got.get("kalshi|K-6000")!;
  const hard = got.get("kalshi|K-6100")!;
  assert.equal(easy.kind, "ladder");
  assert.equal(easy.side, "yes");
  assert.equal(hard.side, "no");
  assert.equal(easy.other?.id, "K-6100");
  assert.equal(hard.other?.id, "K-6000");
  // 40 + 55 = 95¢ before fees; each 2,000-contract leg at the 0.035 series rate rounds up per order.
  assert.ok(easy.edge > 0.03 && easy.edge < 0.035, String(easy.edge));
  assert.equal(easy.contracts, 2000);
  assert.match(easy.reason, /^ladder: "Above 6,000" happens whenever "Above 6,100" does, yet costs less/);
  assert.equal(got.has("kalshi|K-6200"), false);
  // In order: no edge.
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.5, 0.52), rung("B", "Above 6,100", 0.4, 0.42)], NOW).size, 0);
  // Different shapes, events or exchanges are never one ladder.
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4), rung("B", "Above 6,100 in March", 0.45, 0.47)], NOW).size, 0);
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4), rung("B", "Above 6,100", 0.45, 0.47, { eventId: "EV-2" })], NOW).size, 0);
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4), rung("B", "Above 6,100", 0.45, 0.47, { venue: "polymarket" })], NOW).size, 0);
  // An old quote, quotes read far apart, a rung closing within ten minutes, or an untraded rung: no edge.
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4, { seenAt: ago(60) }), rung("B", "Above 6,100", 0.45, 0.47)], NOW).size, 0);
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4, { seenAt: ago(44) }), rung("B", "Above 6,100", 0.45, 0.47, { seenAt: ago(0) })], NOW).size, 2);
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4, { closesAt: new Date(NOW + 5 * 60000).toISOString() }), rung("B", "Above 6,100", 0.45, 0.47)], NOW).size, 0);
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.38, 0.4, { volumeDay: 0 }), rung("B", "Above 6,100", 0.45, 0.47)], NOW).size, 0);
  // Below-ladders run the other way: "Below 3%" is easier than "Below 2.5%".
  const down = ladderEdges([rung("D3", "Below 3%", 0.3, 0.32), rung("D25", "Below 2.5%", 0.4, 0.42)], NOW);
  assert.equal(down.get("kalshi|D3")?.side, "yes");
  assert.equal(down.get("kalshi|D25")?.side, "no");
  // Too wide to be one bet (over 25¢ after fees): left out.
  assert.equal(ladderEdges([rung("A", "Above 6,000", 0.1, 0.12), rung("B", "Above 6,100", 0.6, 0.62)], NOW).size, 0);
});

test("shownVerdict with a ladder edge: makes the call where bets5 found none, agrees or cancels, never beats a veto", async () => {
  const { verdictFor } = await import("./bet-verdict.ts");
  const { ladderEdges, shownVerdict } = await import("./bets6.ts");
  const rows = [rung("K-6000", "Above 6,000", 0.38, 0.4), rung("K-6100", "Above 6,100", 0.45, 0.47)];
  const edges = ladderEdges(rows, NOW);
  const none = verdictFor(rows[0], { cells: [] }, NOW);
  assert.equal(none.call, "NO BET");
  const v = shownVerdict(none, rows[0], NOW, edges.get("kalshi|K-6000")!, null);
  assert.equal(v.call, "BUY YES");
  assert.equal(v.kind, "ladder");
  assert.match(v.record, /^not tested yet \(judged 2027-06-30\)/);
  assert.equal(shownVerdict(verdictFor(rows[1], { cells: [] }, NOW), rows[1], NOW, edges.get("kalshi|K-6100")!, "not tested yet: 3 graded so far").record, "not tested yet: 3 graded so far");
  // A bets5 BUY on the other side: edges disagree.
  const noEdge = { kind: "history" as const, side: "no" as const, edge: 0.03, price: 0.62, fee: 0.01, cost: 0.63, reason: "history says No" };
  const hist = { ...none, call: "BUY NO" as const, kind: "history" as const, edge: 0.03, reason: "history says No", record: "x", edges: [noEdge] };
  const split = shownVerdict(hist, rows[0], NOW, edges.get("kalshi|K-6000")!, null);
  assert.equal(split.call, "NO BET");
  assert.match(split.reason, /^edges disagree: ladder contradiction after fees says Yes, history at this price says No$/);
  // The same side: the BUY stands, with both edges listed.
  const agree = shownVerdict({ ...hist, call: "BUY YES", edges: [{ ...noEdge, side: "yes" }] }, rows[0], NOW, edges.get("kalshi|K-6000")!, null);
  assert.equal(agree.call, "BUY YES");
  assert.equal(agree.kind, "history");
  assert.equal(agree.edges.length, 2);
  // A veto (old quote) stands.
  const old = { ...rows[0], seenAt: ago(90) };
  assert.equal(shownVerdict(verdictFor(old, { cells: [] }, NOW), old, NOW, edges.get("kalshi|K-6000")!, null).call, "NO BET");
  // A pair that holds for fewer contracts than $25 buys: NO BET with the pair's size.
  const thinRows = [rung("A", "Above 6,000", 0.38, 0.4, { askSize: 30 }), rung("B", "Above 6,100", 0.45, 0.47)];
  const thin = shownVerdict(verdictFor(thinRows[0], { cells: [] }, NOW), thinRows[0], NOW, ladderEdges(thinRows, NOW).get("kalshi|A")!, null);
  assert.equal(thin.call, "NO BET");
  assert.equal(thin.wasCall, "BUY YES");
  assert.match(thin.reason, /^(only 30 contracts|the pair holds for only 30 contracts)/);
});

test("ladderRecord: collecting before the judge date; judged once after it by the registered bar", async () => {
  const { ladderRecord } = await import("./bets6.ts");
  const rows = Array.from({ length: 40 }, (_, i) => {
    const day = `2027-0${1 + (i % 5)}-${String(1 + (i % 12)).padStart(2, "0")}`;
    return { kind: "ladder", result: i % 10 === 0 ? -0.95 : 0.04, edge: 0.04, closeDay: day, closesAt: `${day}T20:00:00.000Z`, won: i % 10 !== 0 };
  });
  const before = ladderRecord(rows, Date.parse("2027-02-01T00:00:00Z"));
  assert.equal(before.state, "collecting");
  assert.match(before.line, /^not tested yet: 40 graded so far, judged 2027-06-30$/);
  const after = ladderRecord(rows, Date.parse("2027-07-01T00:00:00Z"));
  assert.equal(after.state, "did not pass");
  assert.match(after.line, /4 paid nothing \(not one ladder\)/);
  const good = ladderRecord(rows.map((r) => ({ ...r, result: 0.04 + (r.closeDay.endsWith("1") ? 0.01 : 0), won: true })), Date.parse("2027-07-01T00:00:00Z"));
  assert.equal(good.state, "passed");
  assert.equal(ladderRecord(rows.slice(0, 10), Date.parse("2027-07-01T00:00:00Z")).state, "too few to tell");
  assert.equal(ladderRecord([], Date.now()).line, "not tested yet: none graded yet, judged 2027-06-30");
});

test("the grading queue asks about every market a written BUY verdict names, and both legs of a pair", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const closed = new Date(Date.now() - 30 * 3600000).toISOString();
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge) values ('kalshi', 'K-H', 'history', 'yes', $1, 0.4, 0.01, 0.41, 0.03)`, [closed]);
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge, other_venue, other_id, other_side, other_cost) values ('kalshi', 'K-L1', 'ladder', 'yes', $1, 0.4, 0.01, 0.41, 0.04, 'kalshi', 'K-L2', 'no', 0.55)`, [closed]);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: ["K-H", "K-L1", "K-L2"].filter((t) => url.includes(t)).map((ticker) => ({ ticker, result: "yes", status: "finalized" })) });
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
  try {
    assert.match(await server.gradeBets(sql, Date.now() + 20000), /^bets graded 3 of 3 closed/);
  } finally {
    globalThis.fetch = real;
  }
  const got = (await sql<{ id: string; yes: boolean }>`select id, yes from bet_results order by id`).map((r) => `${r.id}:${r.yes}`);
  assert.deepEqual(got, ["K-H:true", "K-L1:true", "K-L2:true"]);
});

// ------------------------------------------------------------------ item 5: BUY filters on the board (edge size, record)

test("the board's BUY filters: edge after fees at least, and kinds whose test was judged and did not pass left out", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  // A matched pair with a locked gap of about 5¢ (as in bet-verdict.server.test.ts).
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, closes_at, url, exclusive, seen_at, match_key, fee_rate, settles)
     values ('kalshi', 'K-PAIR', 'KE', 'Will it rain in Paris on Friday?', 'Yes', 'Climate and Weather', 0.44, 0.43, 0.45, 2000, 2000, 5000, now() + interval '3 days', '', false, now() - interval '5 minutes', 'rain-paris-friday', 0.07, 'Meteo-France'),
            ('polymarket', 'P-PAIR', 'PE', 'Will it rain in Paris on Friday?', 'Yes', 'Weather', 0.525, 0.52, 0.53, null, null, 8000, now() + interval '3 days', '', false, now() - interval '6 minutes', 'rain-paris-friday', 0, 'Meteo-France')`,
  );
  const { marketBoard } = await import("./bets-board.server.ts");
  const only = await marketBoard(sql as never, { venue: "kalshi", bets: true });
  assert.deepEqual(only.rows.map((r) => r.id), ["K-PAIR"]);
  assert.equal(only.rows[0].verdict?.fill?.fills, true);
  assert.ok(only.record?.kinds.some((k) => k.kind === "ladder"));
  assert.deepEqual(only.buyFilters, { minEdge: 0, trusted: false, worse: [] });
  assert.deepEqual((await marketBoard(sql as never, { venue: "kalshi", bets: true, minEdge: 0.05 })).rows.map((r) => r.id), ["K-PAIR"]);
  assert.deepEqual((await marketBoard(sql as never, { venue: "kalshi", bets: true, minEdge: 0.1 })).rows.map((r) => r.id), []);
  // Nothing graded worse yet: the record filter keeps it.
  assert.deepEqual((await marketBoard(sql as never, { venue: "kalshi", bets: true, trusted: true })).rows.map((r) => r.id), ["K-PAIR"]);
  // tests1: a kind behind its prices stays while its test is open; judged and not passed, the filter leaves it out.
  const rows = (await sql.query(`select * from bets`)) as Array<Record<string, unknown>>;
  const worse = { graded: 300, hits: 100, hitRate: 0.33, implied: null, mean: -0.2, gap: null, gapT: null, worse: true };
  // A database each: the board keeps a connection's record for a while.
  const boardWith = async (state: string) => {
    const db = await migratedDb();
    for (const r of rows) {
      const cols = Object.keys(r);
      await db.query(`insert into bets (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((c) => r[c]));
    }
    await db.query(`insert into kv (key, value, at) values ('bets5-verdict-record', $1::jsonb, now())`, [JSON.stringify({ registerId: "2026-12-14-bets5-verdict-forward", judged: state !== "collecting", cells: { cross: { graded: 300, mean: -0.2, state } }, line: "", byVenue: { kalshi: { cross: worse } } })]);
    return marketBoard(db as never, { venue: "kalshi", bets: true, trusted: true });
  };
  const open = await boardWith("collecting");
  assert.deepEqual([open.buyFilters?.worse, open.rows.map((r) => r.id)], [[], ["K-PAIR"]]);
  const hidden = await boardWith("did not pass");
  assert.deepEqual(hidden.buyFilters?.worse, ["cross"]);
  assert.deepEqual(hidden.rows.map((r) => r.id), []);
  assert.equal(hidden.record?.kinds[0].kind, "cross");
});
