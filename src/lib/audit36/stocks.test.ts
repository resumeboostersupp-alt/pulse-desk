// audit36: the judges of four records of stocks, on made-up rows in an in-memory Postgres: a real effect passes, none does
// not, short ones are too few; the day; a planted mistake in the second program; the bars held to the register's words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports } from "../test-pglite.ts";
import { freshStore, joinsSettlement, spied, store, stream, withoutCounts, type Row } from "../algo11/made-up.ts";
import { neweyWestT, sessionAfter } from "../signals/forward.ts";
import { spearman } from "../catalyst-size.ts";
import { holmAdjust } from "../explosive-rules.ts";
import { bhAdjust } from "../algo1/scan.ts";
import { bh, holm, nwAgain, rankAgain, same, sessionsIn } from "./sums.ts";

aliasImports();
const S = await import("./stocks.ts"), B = await import("./stocks-b.ts"), { stockJudges } = await import("./stocks-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts");
type Second = import("./stocks-judge.server.ts").SecondStocks;
const get = async (sql: Sql, id: string, at: string, second: Second = {}) => (await readOnce(sql, stockJudges(sql, Date.parse(at), second), Date.parse(at), { only: id }))[0]!;
const insert = (sql: Sql, table: string, cols: string, rows: readonly Record<string, unknown>[]) => {
  const names = cols.split(", ").map((c) => c.split(" ")[0]!).join(", ");
  return sql.query(`insert into ${table} (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols})`, [JSON.stringify(rows)]);
};
const closes = async (sql: Sql, of: Map<string, Map<string, number>>) => {
  const rows = [...of].flatMap(([symbol, v]) => [...v].map(([day, close]) => ({ symbol, day, close: close * 2, adj_factor: 0.5, source: "made-up" })));
  for (let i = 0; i < rows.length; i += 5000) await insert(sql, "closes_daily", "symbol text, day date, close float8, adj_factor float8, source text", rows.slice(i, i + 5000));
};
const name = (i: number) => `T${String(i).padStart(3, "0")}`;

test("the sums done twice agree with the repo's own on ties, short runs and long lags", () => {
  const r = stream(5), xs = Array.from({ length: 70 }, () => Math.round(r() * 9) - 4), ys = xs.map((x) => Math.round(x * 0.5 + r() * 6));
  for (const [n, lag] of [[70, 0], [70, 4], [70, 19], [12, 19], [3, 4]] as const) same(neweyWestT(xs.slice(0, n), lag), nwAgain(xs.slice(0, n), lag));
  same(spearman(xs, ys), rankAgain(xs, ys));
  assert.equal(rankAgain([1, 1, 1], [1, 2, 3]), null);
  const ps = [0.01, 0.04, 0.03, 0.03, 1, 0.2];
  same(holm(ps), holmAdjust(ps));
  same(bh(ps), bhAdjust(ps));
  assert.throws(() => same({ a: [1, 2] }, { a: [1, 2.001] }), /do not agree \(a, 1\)/);
  assert.throws(() => same({ a: 1 }, { a: 1, b: null }), /do not agree/);
});

test("the words are the register's: days, floors, lags, bars and costs", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries;
  const holds = (id: string, words: readonly string[]) => { const e = JSON.stringify(entries.find((x) => x.id === id)); for (const w of words) assert.ok(e.includes(w), `${id}: ${w}`); };
  const { media6: m, indicator: i, chance: c, formula: f } = S.RULES;
  holds(S.MEDIA6_ID, [`Judged once on ${m.on} on as-of times up to ${m.lastAsOf}`, `First as-of ${m.firstAsOf}`, `at least ${m.minSessions} scored sessions`, `t >= ${m.t}`, `with ${m.lag} lags`, `at least ${m.minNames} stocks`, "0.2% round-trip cost", "at q = 0.10", `fewer than ${m.kill.sessions} sessions by ${m.kill.by}`, "13:30 UTC open"]);
  holds(S.INDICATOR_ID, [`Judged once on ${i.on}`, `Sessions from ${i.from} to ${i.to}`, `at least ${i.minSessions} sessions with a flagged stock and ${i.minFlagged} flagged stock-sessions`, `Newey-West t (lag ${i.lag}) is 2.0 or more`, "Holm at 0.05 across the six", `over the ${i.yearDays} calendar days`, `the ${i.strengthDays}-day return`, "within 5% of the 52-week closing high", "more than 5 points ahead of SPY"]);
  holds(S.CHANCE_ID, [`${c.closed} sessions whose windows have closed, or ${c.on}`, `Under ${c.minScored} scored sessions`, `lag ${c.lag}`, "with t >= 2.0", "sessions before the fifth closed one are not scored", "0.5 chance + 0.5 baseline", `model version ${c.version}`]);
  holds(S.FORMULA_ID, [`when ${f.shared} shared sessions are graded or on ${f.on}`, `lag ${f.lag}`, "t of d is 2.0 or more", "|t| >= 3 rule", "the formula's own mean over the shared sessions is above 0"]);
});

test("a news row counts for the session it was known before; a weekend's last row is the one read", () => {
  const row = (asOf: string, known = asOf, v = 1) => ({ s: "A", asOf: `${asOf}:00.000Z`, known: `${known}:00.000Z`, v: [v, v, v, v], novel: 0, reader: "r" });
  assert.deepEqual(["2027-01-08T12:32", "2027-01-09T12:32", "2027-01-11T12:32", "2027-01-11T21:30", "2027-01-09T22:00", "2027-01-19T12:32"].map((t) => S.closedBefore(t)), ["2027-01-07", "2027-01-08", "2027-01-08", "2027-01-11", "2027-01-08", "2027-01-15"]);
  const got = S.featureRows([row("2027-01-09T12:32"), row("2027-01-11T13:02", "2027-01-11T13:03", 2), row("2027-01-10T12:32"), row("2027-01-12T13:29", "2027-01-12T13:31")]);
  assert.deepEqual([[...got.used].map(([d, rs]) => [d, rs.map((r) => r.v[0])]), got.late, got.older], [[["2027-01-08", [2]]], 1, 2]);
});

/** `n` stocks whose surprise, seen before the open, moves the next five sessions by `push`. */
async function newsStore(push: number, days: number, n = 40): Promise<Sql> {
  const sql = await freshStore(), r = stream(11), all = sessionsIn("2026-12-10", "2027-06-29"), px = new Map<string, Map<string, number>>([["SPY", new Map(all.map((d, i) => [d, 400 + i]))]]), rows: Record<string, unknown>[] = [];
  const level = Array.from({ length: n }, () => 0);
  for (let s = 0; s < n; s++) px.set(name(s), new Map());
  const asked = sessionsIn("2026-12-15", "2027-06-22").slice(0, days);
  for (const d of all) {
    for (let s = 0; s < n; s++) px.get(name(s))!.set(d, 50 * Math.exp(level[s]!));
    const next = sessionAfter(d, 1);
    if (!asked.includes(next)) { for (let s = 0; s < n; s++) level[s]! += 0.01 * (r() - 0.5); continue; }
    for (let s = 0; s < n; s++) {
      const v = Math.round(20 * (r() - 0.5)) / 10;
      rows.push({ kind: "equity", entity: name(s), as_of: `${next}T12:32:00Z`, known_at: `${next}T12:33:00Z`, reader: "rules-v3", version: "v", level: s % 7 ? v / 2 : null, change: -v, surprise: v, buzz: r(), novel_24h: s % 2 });
      level[s]! += push * v + 0.01 * (r() - 0.5);
    }
  }
  for (let i = 0; i < rows.length; i += 3000) await insert(sql, "entity_sentiment_features", "kind text, entity text, as_of timestamptz, known_at timestamptz, reader text, version text, level float8, change float8, surprise float8, buzz float8, novel_24h int", rows.slice(i, i + 3000));
  await closes(sql, px);
  return sql;
}
test("news readings: one that leads its stock passes, its mirror and noise do not, and short ones are too few", async () => {
  const sql = await newsStore(0.006, 130), { spy, asked } = spied(sql);
  const shut = await get(spy, S.MEDIA6_ID, "2027-06-29T23:59:00Z");
  assert.deepEqual([shut.look, shut.gate.open, shut.counts.units, shut.counts.dueDays], [null, false, 40 * 129, 129], "06-22 is the last morning read");
  assert.ok(!asked.some((q) => joinsSettlement(q) || /surprise|\blevel\b|adj_factor/.test(q)), "counts only");
  const e = await get(sql, S.MEDIA6_ID, "2027-06-30T08:00:00Z"), c = e.look!.cell;
  assert.deepEqual([c.own!["S1 surprise"], c.own!["S2 change"], c.own!["S3 level"], c.own!["S4 buzz"], c.dueDays, c.barsOk], ["passes", "does not pass", "passes", "does not pass", 129, true]);
  const also = e.look!.also as { cells: Array<{ medianNames: number; sessions: number }>; shareWithANewStory: number; readers: object };
  assert.deepEqual([also.cells[0]!.medianNames, also.cells[2]!.medianNames, also.shareWithANewStory, also.readers], [40, 34, 0.5, { "rules-v3": 5160 }]);
  assert.deepEqual((await get(sql, S.MEDIA6_ID, "2027-08-01T00:00:00Z", { features: () => [] })).look!.cell, c, "read once and kept");
  const few = (await get(await newsStore(0.006, 55), S.MEDIA6_ID, "2027-06-30T08:00:00Z")).look!.cell;
  assert.deepEqual([few.own!["S1 surprise"], few.enough, few.barsOk, few.dueDays], ["too few to tell", false, false, 55]);
});

/** Stocks scanned each session; a surge is followed by `push` over the next sessions. Closes start early enough for a year's high. */
async function scanStore(push: number, n = 36, from = "2025-11-03"): Promise<Sql> {
  const sql = await freshStore(), r = stream(23), all = sessionsIn(from, "2027-06-30"), px = new Map<string, Map<string, number>>([["SPY", new Map(all.map((d) => [d, 400]))]]), rows: Record<string, unknown>[] = [];
  for (let s = 0; s < n; s++) {
    const v = new Map<string, number>();
    let p = s === 0 ? 4 : 50, left = 0;
    for (const d of all) {
      p *= 1 + 0.01 * (r() - 0.5) + (left > 0 ? push / 5 : 0) + (s === 1 ? 0.002 : 0); left--;
      if (!(s === 2 && d > "2027-04-01")) v.set(d, p);
      if (d < "2026-12-22" || (s === 2 && d > "2027-04-01")) continue;
      const surge = r() < 0.1;
      if (surge) left = 5;
      rows.push({ symbol: name(s), day: d, close: p, ret1: 0, ret5: 0, ret20: 0, surge, plunge: r() < 0.1, high63: r() < 0.01, low63: false });
    }
    px.set(name(s), v);
  }
  for (let i = 0; i < rows.length; i += 3000) await insert(sql, "screen_days", "symbol text, day date, close float8, ret1 float8, ret5 float8, ret20 float8, surge boolean, plunge boolean, high63 boolean, low63 boolean", rows.slice(i, i + 3000));
  await closes(sql, px);
  return sql;
}
test("six shown readings: the one with an edge passes, one without does not, rare ones are too few; lost closes are counted", async () => {
  const sql = await scanStore(0.04), { spy, asked } = spied(sql);
  const shut = await get(spy, S.INDICATOR_ID, "2027-06-29T12:00:00Z");
  assert.deepEqual([shut.look, shut.counts.dueDays], [null, sessionsIn("2026-12-22", "2027-06-23").length]);
  assert.ok(!asked.some((q) => joinsSettlement(q) || /adj_factor/.test(q)), "counts only");
  const e = await get(sql, S.INDICATOR_ID, "2027-06-30T21:30:00Z"), w = e.look!.cell.own!, also = e.look!.also as { unlabelled: number; sessionsNotOver: number; cells: Array<{ id: string; flagged: number }>; twentySessionsDescribedOnly: unknown[] };
  assert.deepEqual(S.READINGS6.slice(0, 4).map((k) => w[k]), ["passes", "does not pass", "too few to tell", "too few to tell"]);
  assert.deepEqual([also.unlabelled, also.sessionsNotOver, also.twentySessionsDescribedOnly.length], [5, 5, 6], "the stock that stopped, on its last five days");
  assert.ok(also.cells[4]!.flagged > 300 && also.cells[5]!.flagged > 60, "the two chips are worked out from the closes");
  assert.equal((await get(await scanStore(0), S.INDICATOR_ID, "2027-06-30T21:30:00Z")).look!.cell.own![S.READINGS6[0]], "does not pass");
});
test("the two chips read closes up to the session only, and need a whole year and 91 days", () => {
  const days = sessionsIn("2025-06-02", "2027-02-26"), at = new Map(days.map((d, i) => [d, i])), day = "2027-01-15";
  const make = (f: (d: string) => number) => Float64Array.from(days, f), of = new Map([["SPY", make(() => 100)], ["A", make((d) => (d > day ? 900 : d > "2026-12-01" ? 96 : 100))], ["B", make((d) => (d < "2026-01-16" ? NaN : 96))], ["C", make((d) => (d < "2026-01-16" ? 200 : d < "2026-11-01" ? 90 : 96))]]), c = { days, at, of };
  assert.deepEqual([S.chipsOf(c, "A", day), S.chipsOf(c, "B", day), S.chipsOf(c, "C", day), S.chipsOf(c, "none", day)], [[true, false], [null, false], [true, true], [null, null]], "C's old 200 was 365 days back");
});

/** Sessions of the stock model: each stock has a true chance, and the model says it (`knows`) or noise. */
async function chanceStore(knows: boolean, sessions: number, n = 30): Promise<Sql> {
  const sql = await freshStore(), r = stream(31), all = sessionsIn("2026-12-15", "2027-06-30"), px = new Map<string, Map<string, number>>([["SPY", new Map(all.map((d) => [d, 100]))]]), rows: Row[] = [];
  for (let s = 0; s < n; s++) { const up = s % 2 === 0; let p = 50; px.set(name(s), new Map(all.map((d) => [d, (p *= 1 + (up ? 0.004 : -0.004) + 0.02 * (r() - 0.5))]))); }
  for (const d of all.slice(0, sessions)) rows.push({ kind: "learn1-wl-day", subject: "stocks", slot: d, made_at: `${d}T22:00:00Z`, due_at: `${sessionAfter(d, 20)}T21:00:00Z`, quoted: n, hit: null, outcome: { day: d },
    detail: { version: "wl-1", day: d, rows: Array.from({ length: n }, (_, s) => [name(s), knows ? (s % 2 === 0 ? 0.8 : 0.2) : 0.05 + 0.9 * r(), 0, 0, 50]) } });
  rows.push({ ...rows[0]!, slot: "2026-12-14", detail: { version: "wl-0", day: "2026-12-14", rows: [] } });
  await store(sql, rows);
  await closes(sql, px);
  return sql;
}
test("the model's chance: nearer than the base rate passes, noise is beaten by it, and it opens at sixty closed sessions", async () => {
  const sql = await chanceStore(true, 70), { spy, asked } = spied(sql), now = `${sessionAfter("2026-12-15", 79)}T23:00:00Z`;
  await sql`update estimates set graded_at = due_at where slot < ${sessionAfter("2026-12-15", 59)} and slot > '2026-12-14'`;
  const shut = await get(spy, S.CHANCE_ID, now);
  assert.deepEqual([shut.look, shut.counts.graded, shut.gate.open], [null, 59, false]);
  assert.ok(!asked.some((q) => joinsSettlement(q) || /adj_factor/.test(q)), "counts only");
  await sql`update estimates set graded_at = due_at where slot = ${sessionAfter("2026-12-15", 59)}`;
  await sql`delete from closes_daily where day > ${now.slice(0, 10)}::date`;
  const e = await get(sql, S.CHANCE_ID, now), a = e.look!.also as { closed: number; scored: number; knownThen: { scored: number }; versions: object };
  assert.deepEqual([e.look!.cell.own!.verdict, e.look!.cell.dueDays, a.closed, a.scored, a.knownThen.scored, a.versions], ["passes", 56, 60, 56, 36, { "wl-0": 1, "wl-1": 70 }]);
  const noise = (await get(await chanceStore(false, 90), S.CHANCE_ID, "2027-06-30T12:00:00Z")).look!.cell;
  assert.deepEqual([noise.own!.verdict, noise.own!.against, noise.own!.mix], ["does not pass", "the base rate was closer than the model", "the mix was closer than the model"]);
  assert.equal((await get(await chanceStore(true, 43), S.CHANCE_ID, "2027-06-30T12:00:00Z")).look!.cell.own!.verdict, "too few to tell", "39 scored");
});

const ten = (kind: string, i: number, mean: number | null, more: { placebo?: number; n?: number; names?: string[] } = {}): Row => {
  const d = sessionsIn("2027-01-04", "2027-12-30")[i]!;
  return { kind, subject: "stocks", slot: d, made_at: `${d}T21:00:00Z`, due_at: `${d}T21:00:00Z`, quoted: mean, hit: null, detail: {}, outcome: { day: d, top: { n: more.n ?? 10, mean, hits: 5 }, placebo: { n: 10, mean: more.placebo ?? 0 }, unlabelled: 0, names: (more.names ?? ["A", "B"]).map((s) => [s, 0]) } };
};
async function tens(n: number, edge: number, more: { own?: number; placebo?: (i: number) => number; empty?: number } = {}): Promise<Sql> {
  const sql = await freshStore(), r = stream(41), rows: Row[] = [];
  for (let i = 0; i < n; i++) { const b = (more.own ?? 0) + 0.02 * (r() - 0.5); rows.push(ten("learn5-formula-20", i, b + edge + 0.01 * (r() - 0.5), { placebo: more.placebo?.(i) ?? 0.01 * (r() - 0.5) }), ten("screener4-best-20", i, i === more.empty ? null : b, { n: i === more.empty ? 0 : 10, names: ["B", "C"], placebo: 0.01 * (r() - 0.5) })); }
  await store(sql, rows);
  await sql`update estimates set graded_at = due_at`;
  return sql;
}
test("the formula's ten: forty shared sessions open it; ahead passes, ahead of a loss does not, a drifting placebo voids it", async () => {
  const { spy, asked } = spied(await tens(40, 0.02, { empty: 7 })), at = "2027-05-01T00:00:00Z";
  const shut = await get(spy, S.FORMULA_ID, at);
  assert.deepEqual([shut.look, shut.counts.units, shut.counts.graded], [null, 40, 39], "a list with no result is not shared");
  assert.ok(!asked.some((q) => joinsSettlement(withoutCounts(q))), "counts only");
  const word = async (sql: Sql, day = at) => (await get(sql, S.FORMULA_ID, day)).look!.cell.own!.verdict;
  const good = (await get(await tens(40, 0.02), S.FORMULA_ID, at)).look!;
  assert.deepEqual([good.cell.own!.verdict, good.cell.rows, (good.also as { bothLists: number }).bothLists], ["passes", 40, 1]);
  assert.equal(await word(await tens(45, 0)), "does not pass");
  assert.equal(await word(await tens(45, 0.02, { own: -0.05 })), "does not pass", "better than a loss is still a loss");
  assert.equal(await word(await tens(45, 0.02, { placebo: (i) => 0.01 + 0.001 * (i % 3) })), "void");
  assert.equal(await word(await tens(12, 0.02), "2027-09-30T00:00:00Z"), "too few to tell");
});

test("a mistake planted in the second program keeps nothing", async () => {
  const sql = await tens(45, 0.02), wrong = await get(sql, S.FORMULA_ID, "2027-05-01T00:00:00Z", { formula: (f, b, g) => ({ ...B.formulaAgain(f, b, g), shared: 44 }) });
  assert.match(wrong.gate.why, /could not be read: the two programs do not agree \(shared\)/);
  assert.equal(wrong.look, null);
  const planted: Array<[string, Second]> = [
    [S.MEDIA6_ID, { features: (rows, c) => B.featureAgain(rows.slice(1), c) }], [S.INDICATOR_ID, { readings: (rows, c) => B.readingAgain(rows, c, 4) }], [S.CHANCE_ID, { chance: (d, c) => B.chanceAgain(d.slice(1), c) }],
  ];
  for (const [id, second] of planted) {
    const e = await get(id === S.MEDIA6_ID ? await newsStore(0.006, 62) : id === S.INDICATOR_ID ? await scanStore(0.04, 12) : await chanceStore(true, 50), id, "2027-06-30T21:30:00Z", second);
    assert.match(e.gate.why, /do not agree/, id);
  }
});
