// bets6 (owner 2026-12-19: "Continue upgrading our kalshi and polymarket tabs"): the verdict rule's forward record in a
// bettor's words (how often each edge kind's BUYs won against what their prices implied), per exchange, on the boards'
// record line. Pure rules on made-up rows.
//   node --experimental-strip-types --test src/lib/bets6.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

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
  assert.match(recordLine("history", rec, null, "kalshi"), /^not tested yet: Kalshi BUYs so far 300 graded, won 45% vs 60% its prices implied, .*worse than its prices implied so far, judged 2027-06-30/);
  assert.match(recordLine("history", rec, null, "polymarket"), /^not tested yet: Polymarket BUYs so far 50 graded, won 60% vs 60%/);
  // No split for this exchange: every exchange's.
  assert.match(recordLine("history", { own: rec.own }, null, "kalshi"), /^not tested yet: BUYs so far 350 graded/);
  // A judged state still wins.
  assert.match(recordLine("history", { own: { history: { ...rec.own.history, state: "did not pass" } } }, null, "kalshi"), /^tested: did not pass/);
});

test("the board's record line: this exchange's kinds, the worse ones first", async () => {
  const { aliasImports } = await import("./test-pglite.ts");
  aliasImports();
  const { hitSummary } = await import("./bet-verdict.ts");
  const { boardRecord } = await import("./bets-board.server.ts");
  const { recordSentence } = await import("./bet-verdict.ts");
  const k = { history: hitSummary(rows(300, 135, 0.6), "history"), cross: hitSummary(rows(40, 40, 0.97, { kind: "cross", result: 0.02 }), "cross") };
  const b = boardRecord({ record: { byVenue: { kalshi: k } } }, "kalshi");
  assert.deepEqual(b.kinds.map((x) => x.kind), ["history", "cross", "fair"]);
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
