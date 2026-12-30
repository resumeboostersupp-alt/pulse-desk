// algo26: no bookmaker's line from before a game meets a price from during it, in any place that reads the stored lines;
// what the judge does with rows already written against the rule; and the count of them, which reads no result.
// In-memory Postgres (PGLite) with every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { TICKER_MONTHS } from "../game-day.ts";
import { asideWords, familyRecord, type FlagRow } from "../bet-models/record.ts";
import { betsRecord, type BetPickRow } from "../top-picks.ts";
import { holdClockBefore } from "../test-clock.ts";

holdClockBefore("2027-04-15");
aliasImports();
const { runBetModels, modelBoard, modelRecords, liveKept } = await import("../bet-models/reference.server.ts");
const { buildBets, buildPrices } = await import("../top-picks.server.ts");
const { fairEdge } = await import("../bet-verdict.ts");
const { recordBuilder } = await import("../outside-record.ts");
const { strategyBoard } = await import("../bets-strategy.server.ts");
const { matchBetOutside, outsideForEvents } = await import("../bet-outside/outside.server.ts");
const { buildReads } = await import("../outside/the-odds-api.ts");
const { countAllStarts, countStarts, KICKOFF_SQL, NHL_SQL, RECORDS } = await import("./starts.server.ts");

const HOUR = 3600_000;
const now = Date.now();
const iso = (t: number) => new Date(t).toISOString();
/** A Kalshi game ticker whose New York start is `t` (to the minute). */
function ticker(series: string, t: number, teams: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "2-digit", month: "numeric", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${series}-${p.year}${TICKER_MONTHS[Number(p.month) - 1]}${p.day}${p.hour}${p.minute}${teams}`;
}
const PLAYING = ticker("KXAGAME", now - HOUR, "ANHNAG");
const SOON = ticker("KXBGAME", now + 0.5 * HOUR, "ANHNAG");
const LATER = ticker("KXCGAME", now + 5 * HOUR, "ANHNAG");

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  // Every game: a line of 70% stored `lineHours` ago and a price of 40 to 42 cents read a minute ago.
  const game = async (venue: string, id: string, lineHours: number, starts: number | null, key = "") => {
    await sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, change_day, change_hour, fee_rate, seen_at)
       values ($1, $2, $2, $3, 'Home', 'Sports', 0.41, 0.40, 0.42, 1000, 0, $4, 'https://x', $5, null, null, $6, $7)`,
      [venue, id, `Home vs Away ${id}`, iso(now + 72 * HOUR), key, venue === "polymarket" ? 0 : null, iso(now - 60_000)],
    );
    await sql.query(
      `insert into outside_marks (venue, id, source, day, at, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of, starts_at)
       values ($1, $2, 'the-odds-api', ($3::timestamptz)::date, $3, $2, $4, 'Home', 'https://x', 0.7, 0.69, 0.71, $5, 2, 'how', $6, $7)`,
      [venue, id, iso(now - lineHours * HOUR), `Home vs Away ${id}`, iso(now + 72 * HOUR), iso(now - lineHours * HOUR), starts == null ? null : iso(starts)],
    );
  };
  await game("kalshi", PLAYING, 6, null);
  await game("kalshi", SOON, 6, null);
  await game("kalshi", LATER, 6, null);
  await game("polymarket", "501", 6, now + 5 * HOUR);
  await game("polymarket", "502", 6, null);
  await game("polymarket", "503", 6, now - 2 * HOUR);
  return sql;
}

test("the step: a game under way, inside the hour or with no known start gives no reference, no flag and no pick", async () => {
  const sql = await seeded();
  const note = await runBetModels(sql, now, {});
  assert.match(note, /2 references \(sports 2\), 2 new today, 2 flagged \(2 new\)/);
  assert.match(note, /4 game lines not compared \(3 within the hour of the start or past it, 1 with no known start\)/);
  const flags = (await sql.query(`select id, starts_at, line_at, quote_at, at from bet_ref_flags order by id`)) as Array<Record<string, string>>;
  assert.deepEqual(flags.map((f) => f.id).sort(), ["501", LATER].sort());
  for (const f of flags) assert.ok(f.starts_at && f.line_at && f.quote_at && Date.parse(f.starts_at) > now + HOUR, "the three times are kept with the flag");
  assert.deepEqual(((await sql.query(`select id from bet_refs`)) as Array<{ id: string }>).map((r) => r.id).sort(), ["501", LATER].sort());
  const board = await modelBoard(sql, undefined, now);
  assert.deepEqual(new Set([...board.flags, ...board.watch].map((r) => r.id)), new Set(["501", LATER]));
  assert.deepEqual(new Map(board.past!.map((p) => [p.id, p.state])), new Map([[PLAYING, "started"], [SOON, "inside"], ["503", "started"]]));
  assert.ok(board.past!.every((p) => !("flag" in p) && !("gap" in p) && p.chance === 0.7 && p.lineAt), "a line and its time, and nothing worked out from it");
  assert.deepEqual((await buildBets(sql, now)).ranked.map((r) => r.id).sort(), ["501", LATER].sort());
});

test("a kept picture grows old: once the game is inside the hour it leaves the flags, the picks and the fair value", async () => {
  const sql = await seeded();
  await runBetModels(sql, now, {});
  const later = now + 4.5 * HOUR;
  const live = (await liveKept(sql, later))!;
  assert.deepEqual([live.refs.length, live.flags.length, live.watch.length], [0, 0, 0]);
  assert.equal(live.counts.find((c) => c.family === "sports")!.refs, 0);
  assert.deepEqual(new Map(live.past!.map((p) => [p.id, p.state])).get("501"), "inside");
  assert.deepEqual((await buildBets(sql, later)).ranked, []);
  const m = { venue: "polymarket", id: "501", event: "Home vs Away", category: "Sports", price: 0.41, bid: 0.4, ask: 0.42, bidSize: null, askSize: null, feeRate: 0, closesAt: null, seenAt: iso(later) };
  const ref = { family: "sports", p: 0.7, low: 0.67, high: 0.73, at: iso(later), asOf: iso(later), sources: ["x"], startsAt: iso(now + 5 * HOUR) };
  assert.equal(fairEdge(m, ref, later), null, "no BUY on a game inside the hour");
  assert.equal(fairEdge(m, ref, later - HOUR)?.side, "yes", "the same line is a fair value until then");
  assert.equal(fairEdge(m, { ...ref, startsAt: null }, later - HOUR), null);
  assert.equal(fairEdge(m, { ...ref, family: "weather", startsAt: undefined }, later)?.side, "yes", "no other family reads a start");
});

test("the matched-price table shows no line beside a price from during the game", async () => {
  const sql = await seeded();
  await sql.query(`update bets set match_key = 'one' where id in ($1, '501')`, [LATER]);
  await sql.query(`update bets set match_key = 'two' where id in ($1, '503')`, [PLAYING]);
  const rows = (await buildPrices(sql, now)).rows;
  assert.deepEqual(rows.map((r) => [r.key, r.books?.chance ?? null]).sort(), [["one", 0.7], ["two", null]]);
});

test("before migration 0378 the step still writes, and a Polymarket game waits for its start", async () => {
  const sql = await seeded();
  for (const [t, c] of [["outside_marks", "starts_at"], ["bet_refs", "starts_at"], ["bet_ref_flags", "starts_at"], ["bet_ref_flags", "line_at"], ["bet_ref_flags", "quote_at"]]) await sql.query(`alter table ${t} drop column ${c}`);
  await runBetModels(sql, now, {});
  assert.deepEqual(((await sql.query(`select id from bet_ref_flags`)) as Array<{ id: string }>).map((r) => r.id), [LATER]);
  assert.equal((await countAllStarts(sql)).records.find((r) => r.record === "flags" && "before" in r && r.before === 1) != null, true);
});

/** A flag written before the starts were kept. */
const oldFlag = (sql: Sql, venue: string, id: string, at: number) =>
  sql.query(`insert into bet_ref_flags (venue, id, family, at, side, price, fee, cost, p, low, high, edge, edge_near, closes_at, test_id) values ($1, $2, 'sports', $3, 'yes', 0.42, 0, 0.42, 0.7, 0.67, 0.73, 0.28, 0.25, $4, 't')`, [venue, id, iso(at), iso(now + 72 * HOUR)]);

test("the judge: a flag on a game counts only when stored times show it was written over an hour before the start", async () => {
  const sql = await seeded();
  await oldFlag(sql, "kalshi", PLAYING, now - 5 * 60_000);
  await oldFlag(sql, "kalshi", SOON, now - 5 * 60_000);
  await oldFlag(sql, "kalshi", LATER, now - 5 * 60_000);
  await oldFlag(sql, "polymarket", "502", now - 5 * 60_000);
  await oldFlag(sql, "polymarket", "777", now - 5 * 60_000);
  const r = (await modelRecords(sql, now)).find((x) => x.family === "sports")!;
  assert.equal(r.flags, 1);
  assert.deepEqual([r.aside!.started, r.aside!.inside, r.aside!.unknown], [1, 1, 2]);
  assert.match(r.line, /Left out: 4 flags not shown to be written over an hour before the game \(1 written after the start, 1 within the hour before it, 2 with no start on record\)\./);
  assert.equal(((await sql.query(`select 1 from bet_ref_flags`)) as unknown[]).length, 5, "no row is deleted");
});

test("the judge's figures: left-out flags are in no count, win or mean, and are read beside it", () => {
  const f = (o: Partial<FlagRow>): FlagRow => ({ family: "sports", at: "2026-12-20T00:00:00Z", side: "yes", cost: 0.4, closesAt: "2026-12-23T00:00:00Z", yes: true, start: "ahead", ...o });
  const rec = familyRecord("sports", [], [f({}), f({ yes: false, start: "started" }), f({ yes: null, start: "unknown" }), f({ yes: false, start: undefined })], Date.parse("2027-01-10T00:00:00Z"));
  assert.deepEqual([rec.flags, rec.graded, rec.won], [1, 1, 1]);
  assert.ok(Math.abs(rec.result! - 0.6) < 1e-9);
  assert.equal(rec.aside!.withThemGraded, 3);
  assert.ok(Math.abs(rec.aside!.withThem! - (0.6 - 0.4 - 0.4) / 3) < 1e-9);
  assert.match(asideWords(rec.aside!), /which decides nothing/);
  // Another family is read as it always was, with no start asked for.
  const w = familyRecord("weather", [], [f({ family: "weather", start: undefined })], Date.parse("2027-01-10T00:00:00Z"));
  assert.equal(w.flags, 1);
  assert.equal(w.aside, undefined);
});

test("the picks record keeps every pick, as registered, and reads it once more without the late games", () => {
  const p = (key: string, o: Partial<BetPickRow>): BetPickRow => ({ key, slot: "2026-12-20", first: true, side: "yes", cost: 0.4, chance: 0.6, nearEdge: 0.1, centreEdge: 0.2, closesAt: "2026-12-23T00:00:00Z", yes: true, ...o });
  const at = Date.parse("2027-01-10T00:00:00Z");
  const r = betsRecord([p("a", {}), p("b", { start: "ahead" }), p("c", { yes: false, start: "started" })], at);
  assert.equal(r.graded, 3);
  assert.match(r.line, /1 of the picks is on games and not shown to be written over an hour before the start\. Without it: \+60\.0¢ a share on 2 settled\./);
  assert.doesNotMatch(betsRecord([p("a", {}), p("b", { start: "ahead" })], at).line, /not shown to be written/);
});

test("the count: every record answers, each row stands in one place, and nothing about a result is read", async () => {
  const sql = await seeded();
  await oldFlag(sql, "kalshi", PLAYING, now - 5 * 60_000);
  await oldFlag(sql, "kalshi", LATER, now - 5 * 60_000);
  await oldFlag(sql, "polymarket", "502", now - 7 * HOUR);
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('pick', $1, '2026-12-20', now(), 0.4, $2::jsonb)`, [`bets:kalshi:${SOON}`, JSON.stringify({ family: "sports", venue: "kalshi", id: SOON, first: true, closesAt: iso(now + 72 * HOUR) })]);
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('best-bet', 'x', '2026-12-20', now(), 0.4, $1::jsonb)`, [JSON.stringify({ reason: "outside", first: true, legs: [{ venue: "kalshi", id: PLAYING }] })]);
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('props-book', 'x', 's', now(), 0.4, $1::jsonb), ('nfl-top', 'g', 'QB', now() + interval '10 hours', null, '{}'::jsonb)`, [JSON.stringify({ kickoff: iso(now + 0.5 * HOUR) })]);
  await sql.query(`insert into kv (key, value, at) values ('sports-favourites-forward', $1::jsonb, now())`, [JSON.stringify({ rows: { g: { start: now, writtenAt: now - 0.5 * HOUR } } })]);
  const got = await countAllStarts(sql);
  for (const r of got.records) assert.ok(!("failed" in r), JSON.stringify(r));
  const of = (name: string) => got.records.find((r) => r.record === name) as ReturnType<typeof countStarts>;
  const four = (r: { before: number; inside: number; started: number; unknown: number }) => [r.before, r.inside, r.started, r.unknown];
  assert.deepEqual(four(of("flags")), [2, 0, 1, 0], "the old Polymarket flag was written an hour before a later line, which shows the game had not started");
  assert.deepEqual(four(of("picks")), [0, 1, 0, 0]);
  assert.deepEqual(of("picks").firsts, { rows: 1, before: 0, inside: 1, started: 0, unknown: 0 });
  assert.deepEqual(four(of("best-bets")), [0, 0, 1, 0]);
  for (const r of got.records as Array<ReturnType<typeof countStarts>>) assert.equal(r.before + r.inside + r.started + r.unknown, r.rows);
  assert.deepEqual((got.kickoffs as Array<Record<string, unknown>>).map((k) => [k.kind, k.before, k.inside, k.started, k.unknown]), [["nfl-top", 1, 0, 0, 0], ["props-book", 0, 1, 0, 0]]);
  assert.deepEqual(got.nhl, [{ rows: 1, before: 0, inside: 1, started: 0, unknown: 0 }]);
  assert.deepEqual((await countAllStarts(sql, "flags", { from: "2020-01-01", to: "2020-02-01" })).records.map((r) => ("rows" in r ? r.rows : -1)), [0]);
  const daily = await countAllStarts(sql, "daily-prices");
  assert.deepEqual(daily.records.map((r) => [r.record, "failed" in r]), [["daily-prices", false]]);
  for (const q of [...RECORDS.map((r) => r.sql), KICKOFF_SQL, NHL_SQL]) assert.doesNotMatch(q, /bet_results|graded|\bhit\b|\boutcome\b|\bresult|\byes\b|\bprofit|'side'|\bside\b|\bprice\b|\bwon\b/i, q.slice(0, 80));
});

test("the question's outside reading: a line from before the start is said, and is no source beside the price", async () => {
  const sql = await seeded();
  const ref = (id: string) => sql.query(`insert into bet_refs (venue, id, family, day, at, event_id, event, outcome, p, low, high, source_as_of, test_id) values ('kalshi', $1, 'sports', ($2::timestamptz)::date, $2, $1, 'Home vs Away', 'Home', 0.7, 0.67, 0.73, $2, 't')`, [id, iso(now - 6 * HOUR)]);
  await ref(PLAYING);
  await ref(LATER);
  const event = (id: string) => ({ venue: "kalshi", eventId: id, title: "Home vs Away", subject: "Sports", closesAt: iso(now + 72 * HOUR), outcomes: [{ id, label: "Home" }], lead: [{ id, label: "Home" }], exchange: [], dollarsDay: 100 });
  const events = [event(PLAYING), event(LATER)];
  await matchBetOutside(sql, { fetch: (async () => new Response("{}", { status: 404 })) as typeof fetch, now, force: true, open: async () => events });
  const reads = await outsideForEvents(sql, events, now);
  const during = reads[`kalshi|${PLAYING}`], before = reads[`kalshi|${LATER}`];
  assert.deepEqual([during.state, during.rows.length, during.consensus], ["none", 0, null]);
  assert.match(during.past ?? "", /^The game was due to have started\. The bookmakers' line is from before the start.* Bookmakers' line read .* UTC: Home 70%\.$/);
  assert.deepEqual([before.state, before.rows.length, before.past], ["same", 1, undefined]);
});

test("the open gaps and the strategy board drop a line once its game is close; the paper record's own counts do not change", async () => {
  const mark = (id: string, starts: number | null) => ({ venue: "polymarket", id, source: "the-odds-api", at: iso(now - 6 * HOUR), event_id: id, event: "g", outcome: "Home", url: "", chance: 0.7, bid: 0.4, ask: 0.42, closes_at: iso(now + 72 * HOUR), yes: null, settled: false, starts_at: starts == null ? null : iso(starts) });
  const b = recordBuilder();
  for (const m of [mark("a", now + 5 * HOUR), mark("b", now - HOUR), mark("c", null)]) b.add(m as never, now);
  const r = b.finish(now);
  assert.equal(r.gaps.length, 1);
  assert.equal(r.sources[0].open, 3);
  const sql = await seeded();
  const rows = (await strategyBoard(sql, { venue: "polymarket", quality: false }, now)) as unknown as { rows?: Array<{ id: string; edge: { note?: string } }> };
  assert.equal(rows.rows?.length, 3);
  for (const x of rows.rows ?? []) assert.equal(/not shown usable/.test(x.edge.note ?? ""), x.id === "501", x.id);
});

test("the bookmaker reader hands on the start of the game it priced", () => {
  const commence = iso(now + 5 * HOUR);
  const books = ["a", "b", "c", "d"].map((k) => ({ key: k, title: k, asOf: iso(now), prices: { Home: 1.5, Away: 2.8 } }));
  const event = { id: "e", home: "Home", away: "Away", commence, books } as never;
  const reads = buildReads({ q: { venue: "kalshi", title: "Away at Home", category: "Sports", closesAt: null, rules: "", outcomes: [] }, route: { name: "NBA", kind: "two" } as never, event, picks: [{ label: "Home", side: "Home", price: 0.5 }] as never, fetchedAt: now, now, allowChance: true });
  assert.equal(reads.length, 1);
  assert.ok(reads[0].chance != null);
  assert.equal(reads[0].startsAt, commence);
});
