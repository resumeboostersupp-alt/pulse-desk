// The picks step against an in-memory Postgres (PGLite) with every migration applied: picks are written once and
// before their outcome, graded only from stored results, and the page's picture is one kv row. Nothing here asks an
// exchange or an outside source anything.
//   node --experimental-strip-types --test src/lib/top-picks.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { E4_DAY_KIND, E4_VIEW_KEY, type E4Day, type E4Row, type E4View } from "./explosive4.ts";
import { PICK_KIND, TEST_ID, TOP_N } from "./top-picks.ts";
import { BETS_DONE_KEY, VIEW_KEY, buildView, gradeTopPicks, readTopPicks, riskStripFor, runTopPicks, sectionRecords, topStocks, type TopPicksView } from "./top-picks.server.ts";

// A fixed afternoon after the record starts; the database's own clock is the real one, so closes are set far ahead.
const NOW = Date.UTC(2027, 0, 12, 15, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86400_000;
// Thirty days after the later of NOW and the real clock (ops1, 2026-12-19): the graders read "closed" by the database's
// own now(), so a close fixed at NOW + 30 days would have read as closed from 2027-02-11 and been graded early.
const closes = iso(Math.max(NOW, Date.now()) + 30 * DAY);

const liveRef = (id: string, o: Record<string, unknown> = {}) => ({ venue: "kalshi", id, eventId: `EV-${id}`, event: `Question ${id}`, outcome: "Yes", url: "https://x", closesAt: closes, family: "crypto", p: 0.6, low: 0.55, high: 0.65, arms: [{ id: "deribit-haircut", source: "Deribit", chance: 0.6, asOf: iso(NOW) }], inputs: [{ name: "Forward", value: "$101,200" }], asOf: iso(NOW - 60_000), at: iso(NOW - 300_000), bid: 0.48, ask: 0.5, feeRate: null, quoteAt: iso(NOW - 300_000), staleQuote: false, changeDay: null, changeHour: null, bidSize: 300, askSize: 120, gap: {}, flag: null, insight: null, ...o });

async function kv(sql: Sql, key: string, value: unknown) {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}
async function bet(sql: Sql, venue: string, id: string, o: Record<string, unknown> = {}) {
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, seen_at)
     values ($1, $2, $3, $4, 'Yes', 'Crypto', 0.5, $5, $6, 1000, 0, $7, 'https://x', $8, $9, $10, 300, 120, now())`,
    [venue, id, `EV-${id}`, o.event ?? `Question ${id}`, o.bid ?? 0.48, o.ask ?? 0.5, closes, o.key ?? "", o.fee ?? null, o.settles ?? ""],
  );
}
const e4row = (id: string, p: number, o: Partial<E4Row> = {}): E4Row => ({ id, yahoo: id, name: `${id} Inc`, group: "stocks", cls: "stock", band: "10to50", price: 20, barDay: "2027-01-11", p, movePct: 25, reasons: ["Tight range for 20 sessions", "Short-sale share rising"], catalyst: null, implied: null, context: [], ...o });

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const refs = [liveRef("A", { low: 0.58 }), liveRef("B", { low: 0.56 }), liveRef("C", { p: 0.5, low: 0.45, high: 0.55 }), liveRef("D", { staleQuote: true }), liveRef("E", { low: 0.45, high: 0.75 })];
  await kv(sql, "bet-models-live", { at: iso(NOW - 300_000), records: [], refs, crowds: [{ venue: "kalshi", id: "A", source: "Manifold", chance: 0.62 }], cross: [], flags: [], watch: [], counts: [], note: "" });
  await bet(sql, "kalshi", "A", { key: "q-a", settles: "CoinDesk BRTI", bid: 0.48, ask: 0.5 });
  await bet(sql, "polymarket", "PA", { key: "q-a", settles: "Binance BTC/USDT", bid: 0.55, ask: 0.57, fee: 0.01, event: "Question A" });
  await bet(sql, "kalshi", "B");
  await bet(sql, "kalshi", "F", { key: "q-f", settles: "Federal Reserve" });
  await bet(sql, "polymarket", "PF", { key: "q-f", settles: "federalreserve.gov", fee: 0.01 });
  await sql.query(`insert into arb_sightings (key, kind, first_seen, last_seen, checks, best_profit) values ('cross|A|PA', 'cross', now() - interval '2 days', now() - interval '1 day', 3, 0.04)`);
  return sql;
}

test("a run writes the day's bet picks once, before any outcome, and keeps the page's picture", async () => {
  const sql = await seeded();
  const note = await runTopPicks(sql, NOW);
  assert.match(note, /^picks: 2 bet candidates of 3 ranked/);
  assert.match(note, /wrote 2 bets \(snapshot 2027-01-12\)/);
  const rows = (await sql.query(`select subject, slot, quoted, detail, graded_at, due_at from estimates where kind = $1 order by (detail->>'rank')::int`, [PICK_KIND])) as Array<Record<string, any>>;
  assert.deepEqual(rows.map((r) => r.subject), ["bets:kalshi:A", "bets:kalshi:B"]);
  const d = typeof rows[0].detail === "string" ? JSON.parse(rows[0].detail) : rows[0].detail;
  assert.equal(rows[0].slot, "2027-01-12");
  assert.equal(rows[0].quoted, 0.5);
  assert.equal(rows[0].graded_at, null);
  assert.equal(d.section, "bets");
  assert.equal(d.testId, TEST_ID.bets);
  assert.equal(d.side, "yes");
  assert.equal(d.first, true);
  assert.equal(d.family, "crypto");
  assert.ok(d.cost > 0.5 && d.cost < 0.53 && Math.abs(d.nearEdge - (0.58 - d.cost)) < 1e-9);
  assert.ok(d.model && d.version && d.pictureAt && d.writtenAt);
  assert.deepEqual(d.sources, { agree: 3, of: 3 });
  // A second run the same day writes nothing more, even with a better quote.
  await kv(sql, "bet-models-live", { at: iso(NOW + 600_000 - 60_000), records: [], refs: [liveRef("Z", { low: 0.59 })], crowds: [] });
  const again = await runTopPicks(sql, NOW + 600_000);
  assert.match(again, /wrote 0 bets/);
  assert.equal(((await sql.query(`select 1 from estimates where kind = $1`, [PICK_KIND])) as unknown[]).length, 2);
  // The next day the same bet is written again but is no longer its first pick.
  await kv(sql, "bet-models-live", { at: iso(NOW + DAY - 60_000), records: [], refs: [liveRef("A", { low: 0.58 })], crowds: [] });
  await runTopPicks(sql, NOW + DAY);
  const later = (await sql.query(`select detail->>'first' as first from estimates where kind = $1 and subject = 'bets:kalshi:A' order by slot`, [PICK_KIND])) as Array<{ first: string }>;
  assert.deepEqual(later.map((r) => r.first), ["true", "false"]);
  const done = (await sql.query(`select value from kv where key = $1`, [BETS_DONE_KEY])) as Array<{ value: any }>;
  assert.equal((typeof done[0].value === "string" ? JSON.parse(done[0].value) : done[0].value).day, "2027-01-13");
});

test("before the snapshot hour nothing is written, and the page still ranks", async () => {
  const sql = await seeded();
  const morning = Date.UTC(2027, 0, 12, 9, 0, 0);
  await kv(sql, "bet-models-live", { at: iso(morning - 60_000), records: [], refs: [liveRef("A", { low: 0.58, quoteAt: iso(morning - 60_000) })], crowds: [] });
  assert.match(await runTopPicks(sql, morning), /wrote 0 bets,/);
  const view = await readTopPicks(sql, morning);
  assert.equal(view.bets.candidates, 1);
  assert.deepEqual(view.bets.writtenToday, []);
});

test("the picture: ranked rows with their risk strip, the best-price table with rule differences, and honest empty states", async () => {
  const sql = await seeded();
  await runTopPicks(sql, NOW);
  const view = await readTopPicks(sql, NOW);
  assert.equal(view.v, 1);
  assert.deepEqual(view.bets.rows.map((r) => [r.id, r.band]), [["A", "A"], ["B", "A"], ["E", "B"], ["D", "none"], ["C", "none"]]);
  assert.deepEqual(view.bets.rows.map((r) => r.rank), [1, 2, 3, null, null]);
  assert.deepEqual(view.bets.writtenToday.sort(), ["kalshi:A", "kalshi:B"]);
  const a = view.bets.rows[0];
  // Deribit, Manifold and Polymarket's higher price all sit above the cost.
  assert.deepEqual([a.sources.agree, a.sources.of], [3, 3]);
  assert.ok(a.sources.names.includes("Polymarket's price"));
  const rules = a.risk.find((i) => i.id === "rules");
  assert.equal(rules?.level, "warn");
  assert.match(rules!.text, /Binance BTC\/USDT/);
  assert.equal(view.bets.rows.find((r) => r.id === "B")!.risk.find((i) => i.id === "settles")?.level, "note");
  // Best price: A's pair is a gap between listings that settle differently; F's two spellings are the same source.
  assert.equal(view.prices.pairs, 2);
  const pa = view.prices.rows.find((r) => r.key === "q-a")!;
  assert.equal(pa.yes.best, "kalshi");
  assert.equal(pa.no.best, "polymarket");
  assert.ok((pa.pairAfterFees as number) > 0);
  assert.equal(pa.gapLabel, "not a lock-in: the rules differ");
  assert.deepEqual(pa.sightings && [pa.sightings.spells, pa.sightings.best], [1, 0.04]);
  const pf = view.prices.rows.find((r) => r.key === "q-f")!;
  assert.equal(pf.rules.source, "same");
  assert.equal(pf.gapLabel, "none");
  assert.equal(view.prices.rows[0].key, "q-a");
  // No big-move list stored, no monthly list stored: each section says why and shows no row.
  assert.equal(view.movers.rows.length, 0);
  assert.match(view.movers.note ?? "", /not stored a list yet/);
  assert.equal(view.stocks.rows.length, 0);
  assert.match(view.stocks.note ?? "", /has not written a monthly list yet/);
  assert.equal(view.coins.rows.length, 0);
  assert.equal(view.records.length, 4);
  assert.ok(view.records.every((r) => r.state === "collecting"));
  // The kept copy is what a page view reads.
  const kept = (await sql.query(`select value from kv where key = $1`, [VIEW_KEY])) as Array<{ value: any }>;
  assert.equal((typeof kept[0].value === "string" ? JSON.parse(kept[0].value) : kept[0].value).bets.candidates, 2);
});

test("an old reference picture ranks nothing and says how old it is", async () => {
  const sql = await seeded();
  await kv(sql, "bet-models-live", { at: iso(NOW - 9 * 3600_000), records: [], refs: [liveRef("A")], crowds: [] });
  const { view } = await buildView(sql, NOW);
  assert.equal(view.bets.rows.length, 0);
  assert.match(view.bets.note ?? "", /9 hours old/);
  assert.match(await runTopPicks(sql, NOW), /wrote 0 bets,/);
});

test("the stock list empty live: the reason is shown, no row is faked; with a scored list the top ten carry the strip", async () => {
  const sql = await seeded();
  const empty: E4View = { v: 1, builtAt: iso(NOW), stocks: { day: "2027-01-11", rows: [], scored: 0, note: "No charted stock carries the bar readings yet (they are added as the board reads each chart)." }, assets: { day: null, rows: [], scored: 0, note: "The breakout collector has not stored the coin and futures readings yet." } };
  await kv(sql, E4_VIEW_KEY, empty);
  let view = (await buildView(sql, NOW)).view;
  assert.equal(view.movers.rows.length, 0);
  assert.match(view.movers.note ?? "", /No stock is scored right now/);
  assert.match(view.movers.note ?? "", /listing source/);
  assert.match(view.movers.note ?? "", /No row is shown from an older list/);
  assert.match(view.coins.note ?? "", /has not stored the coin/);
  // A scored list.
  const stocks = Array.from({ length: 14 }, (_, i) => e4row(`S${String(i).padStart(2, "0")}`, 0.4 - i * 0.02, i === 0 ? { implied: { p: 0.2, source: "options chain", asOf: null, detail: "" }, context: [{ label: "News coverage spike", value: "9 stories", source: "", asOf: null }], catalyst: { what: "earnings (confirmed)", date: "2027-01-15", source: "stored catalysts" } } : {}));
  const coins = ["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "ADA-USD", "DOGE-USD"].map((id, i) => e4row(id, 0.3 - i * 0.02, { group: "coins", cls: "coin", band: null, movePct: 18 }));
  await kv(sql, E4_VIEW_KEY, { ...empty, stocks: { day: "2027-01-11", rows: stocks, scored: 14, note: null }, assets: { day: "2027-01-11", rows: coins, scored: 6, note: null } });
  await kv(sql, "catalysts-next", { at: iso(NOW), day: "2027-01-11", recs: { S00: { e: ["2027-01-15", "a", 1] }, S01: { e: ["2027-03-01", "b", 0] } } });
  await kv(sql, "cheap-context", { symbols: { S00: { shares: { at: NOW, data: { growth: 0.4, nowAsOf: "2026-11-01", runwayQuarters: 1.5, cashAsOf: "2026-09-30", noBurn: false } }, filings: { at: NOW, data: { offerings365: 2 } } } }, finra: null, ranAt: NOW, note: null });
  await kv(sql, "explosive-board", { day: "2027-01-11", builtAt: iso(NOW), rows: [{ s: "S00", dollarVol: 600_000 }, { s: "S01", dollarVol: 80_000_000 }] });
  await kv(sql, "feed:squeeze-threshold", { at: iso(NOW), days: [{ day: "2027-01-11", nasdaq: ["S00"], nyse: [], nyseMarkets: 1 }] });
  await sql.query(`insert into estimates (kind, subject, slot, due_at, detail) values ('halt', 'S00', '2027-01-12T10:31:00', now(), '{"code":"LUDP"}'::jsonb)`);
  view = (await buildView(sql, NOW)).view;
  assert.equal(view.movers.rows.length, TOP_N.movers);
  assert.deepEqual(view.movers.rows.slice(0, 2).map((r) => [r.id, r.rank]), [["S00", 1], ["S01", 2]]);
  const top = view.movers.rows[0];
  assert.equal(top.p, 0.4);
  // The model, the options chain (20% is above the history base rate) and the news spike; the earnings date is a model input and is not counted.
  assert.deepEqual([top.sources.agree, top.sources.of], [3, 3]);
  assert.match(top.catalyst ?? "", /2027-01-15/);
  const warn = new Set(top.risk.filter((i) => i.level === "warn").map((i) => i.id));
  for (const id of ["earnings", "halt", "threshold", "runway", "shares", "offerings", "volume"]) assert.ok(warn.has(id), id);
  assert.ok(top.risk.some((i) => i.id === "either-way"));
  const second = view.movers.rows[1];
  assert.equal(second.risk.find((i) => i.id === "earnings")?.level, "clear");
  assert.equal(second.risk.find((i) => i.id === "volume")?.level, "clear");
  assert.equal(second.risk.find((i) => i.id === "runway")?.level, "unread");
  // Coins: the model did not pass on history, so the order is shown and the number is not.
  assert.equal(view.coins.rows.length, TOP_N.coins);
  assert.equal(view.coins.model.showNumber, false);
  assert.ok(view.coins.rows.every((r) => r.p === null));
  // The market page's strip is the same stored read.
  const strip = await riskStripFor(sql, "s00", NOW);
  assert.equal(strip.find((i) => i.id === "threshold")?.level, "warn");
  assert.deepEqual(await riskStripFor(sql, "not a symbol;", NOW), []);
});

test("list picks are copied once from the big-move record and graded from that record's own outcome", async () => {
  const sql = await seeded();
  const day: E4Day = { day: "2027-01-11", group: "stocks", v: "2026-11", rows: Array.from({ length: 45 }, (_, i) => [`S${String(i).padStart(2, "0")}`, `S${String(i).padStart(2, "0")}`, 0.5 - i * 0.01, null, 0.25, "2027-01-11"]) };
  const coinDay: E4Day = { day: "2027-01-11", group: "coins", v: "2026-11", rows: Array.from({ length: 16 }, (_, i) => [`C${String(i).padStart(2, "0")}-USD`, `C${i}-USD`, 0.3 - i * 0.01, null, 0.2, "2027-01-11"]) };
  for (const d of [day, coinDay]) await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, $2, $3, now() + interval '15 days', $4, $5::jsonb)`, [E4_DAY_KIND, d.group, d.day, d.rows.length, JSON.stringify(d)]);
  // A record from before the picks record starts is never copied.
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, 'stocks', '2026-12-09', now(), 1, $2::jsonb)`, [E4_DAY_KIND, JSON.stringify({ ...day, day: "2026-12-09" })]);
  assert.match(await runTopPicks(sql, NOW), /wrote 2 bets \(snapshot 2027-01-12\), 15 list/);
  assert.match(await runTopPicks(sql, NOW + 600_000), /, 0 list/);
  const picks = (await sql.query(`select subject, detail->>'rank' as rank, detail->>'testId' as test from estimates where kind = $1 and subject like 'movers:%' order by (detail->>'rank')::int`, [PICK_KIND])) as Array<Record<string, string>>;
  assert.equal(picks.length, 10);
  assert.deepEqual(picks.slice(0, 2).map((p) => p.subject), ["movers:S00", "movers:S01"]);
  assert.equal(picks[0].test, TEST_ID.movers);
  assert.equal(((await sql.query(`select 1 from estimates where kind = $1 and subject like 'coins:%'`, [PICK_KIND])) as unknown[]).length, 5);
  // Nothing is graded until explosive4's own record is.
  assert.deepEqual(await gradeTopPicks(sql), { bets: 0, lists: 0, stocks: 0 });
  const big: Record<string, 0 | 1> = {};
  day.rows.forEach((r, i) => {
    if (i !== 9) big[r[0]] = i < 4 || i === 20 ? 1 : 0;
  });
  await sql.query(`update estimates set graded_at = now(), outcome = $1::jsonb where kind = $2 and subject = 'stocks' and slot = '2027-01-11'`, [JSON.stringify({ gradedAt: iso(NOW), big, missing: 1 }), E4_DAY_KIND]);
  assert.equal((await gradeTopPicks(sql)).lists, 10);
  const graded = (await sql.query(`select subject, hit, outcome from estimates where kind = $1 and subject like 'movers:%' order by (detail->>'rank')::int`, [PICK_KIND])) as Array<Record<string, any>>;
  assert.deepEqual(graded.map((g) => g.hit), [true, true, true, true, false, false, false, false, false, null]);
  const rec = (await sectionRecords(sql, NOW + 20 * DAY)).find((r) => r.section === "movers")!;
  assert.equal(rec.state, "collecting");
  assert.equal(rec.written, 1);
  assert.equal(rec.graded, 1);
  assert.equal(rec.picksGraded, 9);
  assert.equal(rec.hits, 4);
  assert.ok(Math.abs((rec.baseRate as number) - 1 / 35) < 1e-9);
  assert.ok(Math.abs((rec.gap as number) - (4 / 9 - 1 / 35)) < 1e-9);
});

test("bet picks are graded from the stored result, net of the fee; a bet with no result waits", async () => {
  const sql = await seeded();
  await runTopPicks(sql, NOW);
  await sql.query(`update estimates set due_at = now() - interval '1 day' where kind = $1`, [PICK_KIND]);
  assert.equal((await gradeTopPicks(sql)).bets, 0);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'A', true)`);
  assert.equal((await gradeTopPicks(sql)).bets, 1);
  const [a] = (await sql.query(`select hit, outcome, detail->>'cost' as cost from estimates where kind = $1 and subject = 'bets:kalshi:A'`, [PICK_KIND])) as Array<Record<string, any>>;
  const out = typeof a.outcome === "string" ? JSON.parse(a.outcome) : a.outcome;
  assert.equal(a.hit, true);
  assert.ok(Math.abs(out.result - (1 - Number(a.cost))) < 1e-9);
  assert.ok(Math.abs(out.perDollar - (1 - Number(a.cost)) / Number(a.cost)) < 1e-9);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'B', false)`);
  await gradeTopPicks(sql);
  // A graded row is never graded twice.
  assert.deepEqual(await gradeTopPicks(sql), { bets: 0, lists: 0, stocks: 0 });
  const rec = (await sectionRecords(sql, NOW + 40 * DAY)).find((r) => r.section === "bets")!;
  assert.equal(rec.units, 2);
  assert.equal(rec.graded, 2);
  assert.equal(rec.hits, 1);
  assert.ok((rec.realised as number) < 0 && (rec.realised as number) > -0.03);
  assert.match(rec.line, /2 picks written, 2 settled: the picked side won 1 of 2/);
  // No result 30 days after the close: closed without a score.
  const sql2 = await seeded();
  await runTopPicks(sql2, NOW);
  await sql2.query(`update estimates set due_at = now() - interval '31 days' where kind = $1`, [PICK_KIND]);
  assert.equal((await gradeTopPicks(sql2)).bets, 2);
  const closed = (await sql2.query(`select hit, outcome from estimates where kind = $1`, [PICK_KIND])) as Array<Record<string, any>>;
  assert.ok(closed.every((c) => c.hit === null && (typeof c.outcome === "string" ? JSON.parse(c.outcome) : c.outcome).void === true));
  assert.equal((await sectionRecords(sql2, NOW)).find((r) => r.section === "bets")!.graded, 0);
});

test("monthly picks: the engine's ten highest scores, written once per month and graded from its own stored returns", async () => {
  const sql = await seeded();
  const buy = Array.from({ length: 14 }, (_, i) => ({ symbol: `M${String(i).padStart(2, "0")}`, name: `Monthly ${i}`, sector: "Tech", close: 50 + i, score: 1 - i * 0.05, place: i + 1, monthsHeld: 2, readings: [{ label: "12-month return", push: 0.4, rank: 0.93 }, { label: "Low volatility", push: -0.1, rank: 0.2 }] }));
  assert.deepEqual(topStocks([{ ...buy[3], score: null }, buy[1], buy[0]]).map((b) => b.symbol), ["M00", "M01"]);
  await kv(sql, "picks-state", { asOf: "2026-12", first: false, buy });
  for (const b of buy) await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('picks-buy', $1, '2026-12', now() + interval '40 days', $2, $3::jsonb)`, [b.symbol, b.close, JSON.stringify({ ...b, month: "2026-12", side: "buy" })]);
  // A month before the record starts is never copied.
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('picks-buy', 'OLD', '2026-11', now(), 1, '{"score": 9}'::jsonb)`);
  assert.match(await runTopPicks(sql, NOW), /10 monthly stocks.*, 10 monthly;/);
  assert.match(await runTopPicks(sql, NOW + 600_000), /, 0 monthly;/);
  const view = await readTopPicks(sql, NOW + 600_000);
  assert.equal(view.stocks.month, "2026-12");
  assert.deepEqual(view.stocks.rows.slice(0, 2).map((r) => r.symbol), ["M00", "M01"]);
  assert.deepEqual(view.stocks.rows[0].reasons, ["12-month return (rank 93 of 100)"]);
  assert.match(view.stocks.model.headline, /average stock/);
  assert.equal(view.stocks.model.testId, "2026-12-02-picks-engine");
  const rows = (await sql.query(`select subject, quoted, detail from estimates where kind = $1 and subject like 'stocks:%' order by (detail->>'rank')::int`, [PICK_KIND])) as Array<Record<string, any>>;
  assert.equal(rows.length, 10);
  assert.equal(rows[0].subject, "stocks:M00");
  assert.equal(rows[0].quoted, 50);
  // The engine grades its month; the picks follow from its stored returns, less the 0.30% cost.
  for (const [i, b] of buy.entries()) await sql.query(`update estimates set graded_at = now(), hit = $2, outcome = $3::jsonb where kind = 'picks-buy' and subject = $1 and slot = '2026-12'`, [b.symbol, i < 6, JSON.stringify(i === 9 ? { noPrice: true } : { ret: i < 6 ? 0.05 : 0.021, yard: 0.02 })]);
  assert.equal((await gradeTopPicks(sql)).stocks, 10);
  const graded = (await sql.query(`select hit from estimates where kind = $1 and subject like 'stocks:%' order by (detail->>'rank')::int`, [PICK_KIND])) as Array<{ hit: boolean | null }>;
  // 2.1% less 0.30% is under the 2% average: not a hit, though the raw return beat it.
  assert.deepEqual(graded.map((g) => g.hit), [true, true, true, true, true, true, false, false, false, null]);
  const rec = (await sectionRecords(sql, NOW + 40 * DAY)).find((r) => r.section === "stocks")!;
  assert.equal(rec.graded, 1);
  assert.ok(Math.abs((rec.gap as number) - ((6 * 0.05 + 3 * 0.021) / 9 - 0.003 - 0.02)) < 1e-9);
  assert.equal(rec.picksGraded, 9);
});

test("a database with nothing stored: every section has an empty state and the run does not throw", async () => {
  const sql = await migratedDb();
  const note = await runTopPicks(sql, NOW);
  assert.match(note, /^picks: 0 bet candidates of 0 ranked, 0 matched questions, 0 movers, 0 monthly stocks, 0 coins; wrote 0 bets, 0 list, 0 monthly; graded 0$/);
  const view: TopPicksView = await readTopPicks(sql, NOW);
  assert.match(view.bets.note ?? "", /No reference has been worked out yet/);
  assert.match(view.prices.note ?? "", /No question on both exchanges has two stored prices/);
  assert.equal(view.records.length, 4);
});

// graderfix 2026-12-09: the best-price table paired quotes with no age limit.
test("best price: a pair is shown only when both quotes were read in the last 12 hours and within 2 hours of each other", async () => {
  const sql = await seeded();
  // G: Polymarket's quote is a day old. H: the two were read three hours apart.
  await bet(sql, "kalshi", "G", { key: "q-g", settles: "Federal Reserve" });
  await bet(sql, "polymarket", "PG", { key: "q-g", settles: "Federal Reserve", fee: 0.01 });
  await sql.query(`update bets set seen_at = now() - interval '26 hours' where id = 'PG'`);
  await bet(sql, "kalshi", "H", { key: "q-h", settles: "Federal Reserve" });
  await bet(sql, "polymarket", "PH", { key: "q-h", settles: "Federal Reserve", fee: 0.01 });
  await sql.query(`update bets set seen_at = now() - interval '3 hours' where id = 'PH'`);
  await runTopPicks(sql, NOW);
  const view = await readTopPicks(sql, NOW);
  assert.deepEqual(view.prices.rows.map((r) => r.key).sort(), ["q-a", "q-f"], "before the fix q-g and q-h were listed too");
  assert.equal(view.prices.pairs, 2);
  const row = view.prices.rows[0];
  assert.ok(row.kalshi.seenAt && row.polymarket.seenAt, "each quote carries the time it was read");
  // With every pair stale the table says so instead of showing old prices.
  await sql.query(`update bets set seen_at = now() - interval '13 hours'`);
  await sql.query(`delete from kv where key = $1`, [VIEW_KEY]);
  const built = await buildView(sql, NOW);
  assert.equal(built.view.prices.rows.length, 0);
  assert.match(built.view.prices.note ?? "", /two stored prices read in the last 12 hours and within 2 hours of each other/);
});
