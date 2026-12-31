// audit35: the judge of nine news tests about bets, on made-up marks in an in-memory Postgres: cells that pass, fail and are
// too few; a planted mistake in the second program; the day, the last written day and the bars held to the register's words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports } from "../test-pglite.ts";
import { freshStore } from "../algo11/made-up.ts";
import type { OnceCell } from "../algo11/cells.ts";

aliasImports();
const { GAP_ID, LEAD_ID, LEAN_ID, MEDIA_VERSIONS, mediaJudges, mediaRows, moodRows } = await import("./media-judge.server.ts");
const { decide, entryOf, leanCells, MEDIA_RULE, mediaCells, moodCells, tradeCell } = await import("./media.ts");
const { leanAgain, mediaAgain, moodAgain, parted } = await import("./media-b.ts");
const { readOnce } = await import("../algo11/once.server.ts");
type MoodRow = import("./media.ts").MoodRow;

const V6 = "match 6 quality 2 tone 1", MEDIA_ID = "2026-12-14-bet-media-forward-v6";
const day = (i: number) => new Date(Date.parse("2026-12-15") + i * 86_400_000).toISOString().slice(0, 10);
const dice = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
type Row = Record<string, unknown>;
const insert = (sql: Sql, table: string, cols: string, rows: readonly Row[]) => {
  const names = cols.split(", ").map((c) => c.split(" ")[0]!);
  return sql.query(`insert into ${table} (${names.join(", ")}) select ${names.join(", ")} from jsonb_to_recordset($1::jsonb) as x(${cols})`, [JSON.stringify(rows)]);
};
const MEDIA = "venue text, event_id text, day date, subject text, outcome_id text, price float8, bid float8, ask float8, fee_rate float8, n1 int, n7 int, n14 int, usual float8, tone float8, tone_n int, tiers jsonb, versions text";
const MARKS = "venue text, id text, day date, price float8, bid float8, ask float8, category text, closes_at timestamptz, fee_rate float8, marked_at timestamptz";
const MOODS = "venue text, event_id text, outcome_id text, day date, at timestamptz, category text, mood jsonb, versions text";
const RESULTS = "venue text, id text, yes boolean, checked_at timestamptz";
const q = (price: number) => ({ price, bid: price - 0.01, ask: price + 0.01 });
const media = (event: string, d: number, price: number, more: Row = {}): Row => ({ venue: "polymarket", event_id: event, day: day(d), subject: "Politics", outcome_id: `${event}-o`, ...q(price), fee_rate: 0, n1: 1, n7: 3, n14: 6, usual: 1, tone: 0, tone_n: 4, tiers: { tier1: 1 }, versions: V6, ...more });
const mark = (id: string, d: number, price: number, more: Row = {}): Row => ({ venue: "polymarket", id, day: day(d), ...q(price), category: "Politics", closes_at: "2027-12-01T00:00:00Z", fee_rate: 0, marked_at: `${day(d)}T06:00:00Z`, ...more });
const mood = (event: string, d: number, score: number, word: string, more: Row = {}): Row => ({ venue: "polymarket", event_id: event, outcome_id: `${event}-o`, day: day(d), at: `${day(d)}T12:00:00Z`, category: "Politics", mood: { n: 4, score, word, source: "rules-v1", buzz: { ratio: 1 } }, versions: "v", ...more });
const result = (id: string, yes: boolean, at = "2027-06-20T00:00:00Z"): Row => ({ venue: "polymarket", id, yes, checked_at: at });
const words = (c: OnceCell) => c.own!;
const get = async (sql: Sql, id: string, at = "2027-06-30T12:00:00Z", second = {}) => (await readOnce(sql, mediaJudges(sql, second), Date.parse(at), { only: id }))[0]!;

/** 240 events, two starts: on its eighth day the tone of each turns by 0.5, and the price then goes the same way by `drift`. */
async function toned(drift: number, n = 240): Promise<Sql> {
  const sql = await freshStore(), d = dice(7), marks: Row[] = [], prices: Row[] = [], ends: Row[] = [];
  for (let i = 0; i < n; i++) {
    const e = `E${i}`, from = i % 2 ? 0 : 40 + (i % 5), up = i % 4 < 2 ? 1 : -1, noise = () => 0.02 * (d() - 0.5);
    for (let k = 0; k < 8; k++) marks.push(media(e, from + k, 0.5, { tone: k === 7 ? 0.5 * up : 0 }));
    // The next day from the event's own mark, the next week from the bet's daily one.
    marks.push(media(e, from + 8, 0.5 + up * drift + noise(), { tone: null }));
    prices.push(mark(`${e}-o`, from + 14, 0.5 + up * drift + noise()));
    if (i % 3) ends.push(result(`${e}-o`, d() < 0.5 + (up * drift * 6)));
  }
  await insert(sql, "bet_media_marks", MEDIA, marks);
  await insert(sql, "bet_marks", MARKS, prices);
  await insert(sql, "bet_results", RESULTS, ends);
  return sql;
}

test("the words are the register's: the day, the last written day, the versions and every bar", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; passRule: string; test: string; data: string }> }).entries;
  const of = (id: string) => entries.find((e) => e.id === id)!;
  for (const [id, versions] of MEDIA_VERSIONS) {
    const e = of(id);
    assert.ok(e.passRule.includes(`Judged once on ${MEDIA_RULE.on} on marks written by ${MEDIA_RULE.writtenBy}`), id);
    for (const w of ["at least 100 events in each half", "at least 60 counted days", "q = 0.10 across all eight cells"]) assert.ok(e.passRule.includes(w), `${id}: ${w}`);
    for (const w of ["at least +0.34", "at most -0.34", "no more than 1 point over the last 7 marks", "at least 3 and at least 3 times", "at least 7 earlier marked days", "at least 3 flagged and 30 unflagged"]) assert.ok(e.test.includes(w), `${id}: ${w}`);
    if (id !== MEDIA_VERSIONS[0]![0]) assert.ok(e.data.includes(`exactly "${versions}"`), id);
  }
  assert.ok(of(LEAD_ID).test.includes("d >= +0.34") && of(LEAD_ID).test.includes("ratio >= 3") && of(LEAD_ID).test.includes("ratio < 1.5") && of(LEAD_ID).passRule.includes(MEDIA_RULE.writtenBy));
  assert.ok(of(GAP_ID).test.includes("mid + 0.05 * score, 0.01, 0.99") && of(GAP_ID).passRule.includes("at least 200 settled events a half") && of(GAP_ID).passRule.includes("these four cells and the three"));
  assert.ok(of(LEAN_ID).passRule.includes("at least 150 settled events") && of(LEAN_ID).passRule.includes(`Judged once on ${MEDIA_RULE.on}`));
});

test("headline tone: a price that follows it passes, one that does not fails, and few events are too few", async () => {
  const good = words((await get(await toned(0.08), MEDIA_ID)).look!.cell);
  assert.deepEqual([good["S1 tone change, 24 hours"], good["S1 tone change, 7 days"], good["S2 more stories than usual, 24 hours"]], ["passes", "passes", "too few to tell"]);
  assert.equal(good["S3 tone against price, 24 hours"], "passes", "the price had not moved in the seven marks before");
  assert.equal(good["S1 tone change, to the end"], "too few to tell", "two events in three had ended: 80 a half");
  const flat = await get(await toned(0), MEDIA_ID);
  assert.deepEqual([words(flat.look!.cell)["S1 tone change, 24 hours"], flat.look!.cell.barsOk, flat.look!.cell.enough], ["does not pass", false, true]);
  assert.equal(words((await get(await toned(0.08, 180), MEDIA_ID)).look!.cell)["S1 tone change, 24 hours"], "too few to tell");
});

test("what a trade earns: the ask paid, the later bid fetched, each exchange's fee on both ways, and the No side", async () => {
  const sql = await freshStore(), k = { venue: "kalshi", fee_rate: 0.035 };
  await insert(sql, "bet_media_marks", MEDIA, [
    ...Array.from({ length: 7 }, (_, i) => media("K", i, 0.5, k)), media("K", 7, 0.5, { ...k, tone: 0.4 }), media("K", 8, 0.6, { ...k, tone: null }),
    ...Array.from({ length: 7 }, (_, i) => media("P", i, 0.5, { fee_rate: null })), media("P", 7, 0.5, { fee_rate: null, tone: -0.4 }),
    // Another matcher's mark of the same event is not this entry's, and a week-old tone of another outcome is no tone.
    media("Q", 0, 0.5, { versions: "match 5 quality 2 tone 1" }), media("Q", 7, 0.5, { tone: 0.9 }), media("R", 0, 0.5, { outcome_id: "R-other" }), media("R", 7, 0.5, { tone: 0.9 }),
  ]);
  await insert(sql, "bet_marks", MARKS, [mark("P-o", 8, 0.4, { bid: 0, ask: 0.45 }), mark("P-o", 14, 0.01, { bid: 0, ask: 1 })]);
  await insert(sql, "bet_results", RESULTS, [{ ...result("K-o", true), venue: "kalshi" }, result("P-o", true), result("Q-o", true, "2027-07-02T00:00:00Z")]);
  const rows = await mediaRows(sql, V6), cells = mediaCells(rows), by = Object.fromEntries(cells.map((c) => [c.id, c]));
  assert.deepEqual(parted(cells, mediaAgain(rows)), []);
  assert.equal(rows.filter((r) => r.event === "Q").length, 1);
  // Kalshi: 51c + 1.75c in, 59c - 1.7c out. Polymarket with no rate stored: No at 51c + 5% of .2499, out at 55c - 5% of .2475.
  const kalshi = 0.59 - 0.0170 - 0.51 - 0.0175, poly = 0.55 - 0.05 * 0.2475 - 0.51 - 0.05 * 0.2499;
  assert.equal(by["S1 tone change, 24 hours"]!.n, 2);
  assert.ok(Math.abs(by["S1 tone change, 24 hours"]!.mean! - (kalshi + poly) / 2) < 1e-4, String(by["S1 tone change, 24 hours"]!.mean));
  assert.ok(Math.abs(by["S1 tone change, 7 days"]!.mean! - (0 - 0.51 - 0.05 * 0.2499)) < 1e-6, "no ask left: the No side fetches nothing");
  assert.ok(Math.abs(by["S1 tone change, to the end"]!.mean! - (1 - 0.5275 + 0 - 0.51 - 0.05 * 0.2499) / 2) < 1e-6);
  assert.equal(rows.find((r) => r.event === "Q")!.yes, null, "known only after the day");
});

test("more stories than usual: compared with the same subject's other marks of that day, on sixty days", async () => {
  const build = async (days: number, extra: number) => {
    const sql = await freshStore(), d = dice(3), marks: Row[] = [], prices: Row[] = [];
    for (let e = 0; e < 36; e++) for (let i = 0; i < days + 7; i++) {
      const loud = i >= 7 && (e + i) % 12 === 0, p = 0.5;
      marks.push(media(`E${e}`, i, p, { /* a subject with a loud event and no other is no comparison */ subject: e < 35 ? "Politics" : "Weather", n1: loud || e === 35 ? 5 : 1, tone: null, outcome_id: `E${e}-${i}` }));
      prices.push(mark(`E${e}-${i}`, i + 1, p + (loud ? extra : 0) + 0.01 * d()));
    }
    await insert(sql, "bet_media_marks", MEDIA, marks);
    await insert(sql, "bet_marks", MARKS, prices);
    const rows = await mediaRows(sql, V6), cells = mediaCells(rows);
    assert.deepEqual(parted(cells, mediaAgain(rows)), []);
    return cells.find((c) => c.id === "S2 more stories than usual, 24 hours")!;
  };
  const good = await build(72, 0.05);
  assert.equal(good.verdict, "passes");
  assert.ok(Math.abs(good.mean! - 0.05) < 0.003, String(good.mean));
  assert.equal((await build(72, 0)).verdict, "does not pass");
  assert.equal((await build(40, 0.05)).verdict, "too few to tell");
});

/** 460 events, half early and half late. The mood of each turns by 0.5 on its second day; the price then goes its way. */
async function moody(drift: number, ends: number, n = 460): Promise<Sql> {
  const sql = await freshStore(), d = dice(11), moods: Row[] = [], prices: Row[] = [], results: Row[] = [];
  for (let i = 0; i < n; i++) {
    const e = `M${i}`, o = `${e}-o`, from = (i % 2 ? 10 : 80) + (i % 7), up = i % 4 < 2 ? 1 : -1;
    moods.push(mood(e, from, 0, "reporting"), mood(e, from + 1, 0.5 * up, up > 0 ? "leans yes" : "leans no", i % 5 ? {} : { mood: { n: 4, score: 0.5 * up, word: up > 0 ? "leans yes" : "leans no", source: "rules-v1", buzz: { ratio: 4 }, entry: { bid: 0.49, ask: 0.51, fee: 0, at: `${day(from + 1)}T11:00:00Z` } } }));
    prices.push(mark(o, from - 6, 0.5), mark(o, from + 1, 0.5), mark(o, from + 3, 0.5 + up * drift + 0.02 * (d() - 0.5)), mark(o, from + 8, 0.5 + up * drift + 0.02 * (d() - 0.5), { marked_at: `${day(from + 8)}T18:00:00Z` }));
    results.push(result(o, d() < 0.5 + up * ends));
  }
  await insert(sql, "bet_mood_marks", MOODS, moods);
  await insert(sql, "bet_marks", MARKS, prices);
  await insert(sql, "bet_results", RESULTS, results);
  return sql;
}

test("the news mood: all three entries, where the price and the end follow it and where they do not", async () => {
  const sql = await moody(0.08, 0.35), lead = await get(sql, LEAD_ID), gap = await get(sql, GAP_ID), lean = await get(sql, LEAN_ID);
  assert.deepEqual(words(lead.look!.cell), { "L1 mood change, 24 hours": "passes", "L2 mood change, 7 days": "passes", "L3 more stories than usual, 24 hours": "too few to tell" });
  assert.deepEqual(words(gap.look!.cell), { "G1 mood against price, 24 hours": "passes", "G2 mood against price, 7 days": "passes", "G3 mood against price, to the end": "passes", "G4 price nudged by the mood, closer than the price": "passes" });
  assert.deepEqual(words(lean.look!.cell), { "leans toward": "passes", "leans against": "passes" });
  assert.equal((lead.look!.also as { cells: unknown[] }).cells.length, 7, "both entries are corrected over all seven");
  assert.deepEqual((lead.look!.also as { entries: { from: object } }).entries.from, { daily: 368, kept: 92, "none in the day before": 460 });
  const none = await moody(0, 0);
  assert.equal(words((await get(none, LEAD_ID)).look!.cell)["L1 mood change, 24 hours"], "does not pass");
  assert.deepEqual([(await get(none, GAP_ID)).look!.cell.barsOk, words((await get(none, LEAN_ID)).look!.cell)], [false, { "leans toward": "does not pass", "leans against": "does not pass" }]);
  const few = await moody(0.08, 0.35, 180);
  for (const id of [LEAD_ID, GAP_ID, LEAN_ID]) assert.equal((await get(few, id)).look!.cell.enough, false, id);
});

test("an entry quote is the newest at or before the mark, two-sided and at most a day old; two readers are never pooled", async () => {
  const at = Date.parse("2027-01-10T12:00:00Z"), H = 3_600_000;
  const row = (quotes: Partial<MoodRow["quotes"]>, more: Partial<MoodRow> = {}): MoodRow => ({ venue: "kalshi", event: "E", id: "O", day: "2027-01-10", at, category: "", source: "rules-v1", n: 3, score: 0, word: "split", ratio: null, quotes: { tick: null, kept: null, daily: null, ...quotes }, later: { 1: null, 7: null }, price7: null, fee: null, yes: null, asked: { score1: null }, ...more });
  const good = (h: number, bid = 0.4) => ({ at: at - h * H, bid, ask: 0.5 });
  assert.equal(entryOf(row({ tick: good(3), kept: good(1), daily: good(6) }))?.from, "kept");
  assert.equal(entryOf(row({ tick: good(25), kept: good(-1), daily: good(2, 0) })), null, "too old, after the mark, no bid");
  const cells = moodCells([row({ tick: good(1) }), row({ tick: good(1) }, { source: "model:x", id: "P" })]);
  assert.equal(cells.length, 14);
  assert.ok(cells.some((c) => c.id.endsWith("(rules-v1)")) && cells.some((c) => c.id.endsWith("(model:x)")));
  // A mark of the day before by another reader gives no change.
  const sql = await freshStore();
  await insert(sql, "bet_mood_marks", MOODS, [mood("A", 0, 0, "split", { mood: { n: 3, score: 0, word: "split", source: "model:x" } }), mood("A", 1, 0.9, "leans yes"), mood("B", 1, 0.9, "leans yes", { outcome_id: "" })]);
  await insert(sql, "bet_ticks", "venue text, id text, at timestamptz, bid float8, ask float8", [{ venue: "polymarket", id: "A-o", at: `${day(1)}T11:00:00Z`, bid: 0.4, ask: 0.5 }, { venue: "polymarket", id: "A-o", at: `${day(2)}T12:00:00Z`, bid: null, ask: 0.1 }, { venue: "polymarket", id: "A-o", at: `${day(2)}T12:05:00Z`, bid: 0.9, ask: 0.95 }]);
  const rows = await moodRows(sql, MEDIA_RULE.writtenBy, true);
  assert.deepEqual([rows.length, rows[1]!.asked.score1, rows[1]!.quotes.tick?.bid, rows[1]!.later[1]], [2, null, 0.4, { bid: null, ask: 0.1 }], "the first quote a day later stands, with no bid");
  assert.equal(moodCells(rows).filter((c) => c.id.startsWith("L1")).reduce((a, c) => a + c.n, 0), 0);
  assert.deepEqual(parted(moodCells(rows), moodAgain(rows)), []);
});

test("the correction counts every cell, and a half that only just loses stops a pass", () => {
  const unit = (g: number, d: number, x: number) => ({ g: `g${g}`, day: day(d), group: "", x });
  const strong = tradeCell("strong", Array.from({ length: 240 }, (_, i) => unit(i, i % 2, 0.05 + 0.01 * (i % 3))), 100);
  const oneHalf = tradeCell("one half", Array.from({ length: 240 }, (_, i) => unit(i, i % 2, i % 2 ? 0.2 + 0.01 * (i % 3) : i % 4 ? 0.01 : -0.01)), 100);
  const weak = { ...strong, id: "weak", p: 0.04 };
  assert.deepEqual(decide([strong, oneHalf]).map((c) => c.verdict), ["passes", "does not pass"]);
  assert.equal(decide([weak]).at(0)!.verdict, "passes");
  assert.equal(decide([weak, { ...weak, p: 1 }, { ...weak, p: 1 }]).at(0)!.verdict, "does not pass", "0.04 against 0.10 / 3");
});

test("a planted mistake parts the two programs, and then nothing is kept", async () => {
  const sql = await toned(0.08);
  const r = await get(sql, MEDIA_ID, undefined, { media: (rows: Parameters<typeof mediaAgain>[0]) => mediaAgain(rows.map((x) => ({ ...x, fee: null }))) });
  assert.equal(r.look, null);
  assert.match(r.gate.why, /^could not be read: the two programs do not agree: S1 tone change, 24 hours/);
  assert.equal((await sql.query(`select 1 from kv where key like 'algo7-look:%'`)).length, 0);
  const m = await moody(0.08, 0.35), rows = await moodRows(m, MEDIA_RULE.writtenBy, true), leans = await moodRows(m, MEDIA_RULE.on, false);
  assert.deepEqual([parted(moodCells(rows), moodAgain(rows)), parted(leanCells(leans), leanAgain(leans))], [[], []]);
  assert.ok(parted(moodCells(rows), moodAgain(rows.map((x) => ({ ...x, asked: { score1: null } })))).includes("L1 mood change, 24 hours"), "the day before not found");
  assert.ok(parted(leanCells(leans), leanAgain(leans.map((x) => ({ ...x, yes: x.yes === null ? null : !x.yes })))).length === 2);
});

test("before the day only counts are read; marks written later never count; the first reading stands", async () => {
  const sql = await moody(0.08, 0.35);
  await insert(sql, "bet_media_marks", MEDIA, [media("X", 0, 0.5), media("X", 183, 0.5)]);
  await insert(sql, "bet_mood_marks", MOODS, [mood("X", 183, 0.5, "leans yes")]);
  const asked: string[] = [], spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as Sql;
  const early = await readOnce(spy, mediaJudges(spy), Date.parse("2027-06-29T23:00:00Z"));
  assert.deepEqual([early.length, early.every((e) => e.look === null), asked.some((t) => /bet_results|bet_ticks|bet_marks\b/.test(t))], [9, true, false]);
  const count = (id: string) => { const c = early.find((e) => e.registerId === id)!.counts; return [c.units, c.graded]; };
  assert.deepEqual([count(MEDIA_ID), count(LEAD_ID), count(LEAN_ID)], [[1, 1], [920, 920], [921, 461]], "day 183 is 2027-06-16: after the last written day, inside the calibration's");
  const first = await get(sql, LEAD_ID);
  await sql.query("delete from bet_mood_marks");
  assert.deepEqual((await get(sql, LEAD_ID, "2027-07-09T12:00:00Z")).look, first.look);
});
