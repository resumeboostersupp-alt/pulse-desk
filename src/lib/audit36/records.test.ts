// audit36: the judges of four forward records, on made-up rows in an in-memory Postgres.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports } from "../test-pglite.ts";
import { freshStore, iso, joinsSettlement, spied, store, stream, withoutCounts, type Row } from "../algo11/made-up.ts";
import { EVENT_RECORD_RULE } from "../news-events.ts";
import { sessionsIn } from "./sums.ts";

aliasImports();
const R = await import("./records.ts"), { recordJudges } = await import("./records-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts");
type Second = import("./records-judge.server.ts").SecondRecords;
const DAY = 86_400_000, NOW = "2027-04-01T00:00:00Z";
const get = async (sql: Sql, id: string, at = NOW, second: Second = {}) => (await readOnce(sql, recordJudges(sql, second), Date.parse(at), { only: id }));
const quietly = (asked: readonly string[]) => assert.ok(!asked.some((q) => joinsSettlement(withoutCounts(q))), asked.find((q) => joinsSettlement(withoutCounts(q))) ?? "");
const day = (i: number, from = "2026-12-10") => iso(Date.parse(from) + i * DAY).slice(0, 10);

test("the numbers are the register's", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
  const holds = (id: string, words: readonly string[]) => { const e = JSON.stringify(entries.find((x) => x.id === id)); for (const w of words) assert.ok(e.includes(w), `${id}: ${w}`); };
  const { calls: c, fed: f, coins: k } = R.RULE;
  holds(R.NEWS_ID, [`has ${EVENT_RECORD_RULE.decideAt} rows with a 20-session excess, or on ${EVENT_RECORD_RULE.endDay}`, `fewer than ${EVENT_RECORD_RULE.minSessions} sessions`, "|t| >= 2 and both halves"]);
  holds(R.CALLS_ID, [`at ${c.at} graded calls or on ${c.on}`, `at least ${c.t}`, `Fewer than ${c.few} graded calls`, "0.10% round-trip cost"]);
  holds(R.FED_ID, [`${f.pairs} graded pairs from at least ${f.months} question months`, "the grading after 2027-12-31", "2,000 draws", `seed ${f.seed}`, "90% two-sided", `below ${f.fewPairs} pairs or fewer than ${f.fewMonths} question months`]);
  holds(R.COINS_ID, [`Judged once, on ${k.on}`, `at least ${k.days} counted days`, "t >= 2.0 for both", "between 0.5 and 1.5", "200 draws (mulberry32, seed 20261207 + h)", "more than 10% of draws"]);
});

async function items(sessions: number, lean: number, more: (i: number) => object = () => ({})): Promise<Sql> {
  const sql = await freshStore(), r = stream(7), days = sessionsIn("2026-12-08", "2027-12-20").slice(0, sessions);
  const rows = days.flatMap((d, i) => [0, 1, 2].map((k) => ({ day: d, symbol: `S${k}`, kind: k < 2 ? "contract" : "fda", item: "x", source: k ? "a" : "b", at: d, writtenAt: d, r1: 0.02 * (r() - 0.5), b1: 0, r5: lean + 0.02 * (r() - 0.5), b5: 0, r20: lean + 0.02 + 0.03 * (r() - 0.5), b20: 0.02, ...more(i) })));
  await sql`insert into kv (key, value, at) values ('news-events-forward', ${JSON.stringify({ rows, days })}::jsonb, now())`;
  return sql;
}
test("news items: each kind opens by itself at a hundred; the sign may be either; few sessions are too few", async () => {
  const sql = await items(60, -0.01);
  const [contract, fda, offering] = await get(sql, R.NEWS_ID);
  assert.deepEqual([contract!.counts.graded, contract!.look!.cell.own, fda!.look, fda!.counts.graded, offering!.counts.units], [120, { "1 session": "does not pass", "5 sessions": "passes", "20 sessions": "passes" }, null, 60, 0]);
  assert.ok((contract!.look!.also as { sources: object }).sources, "the sources are kept");
  const shut = await items(40, -0.01), s = spied(shut);
  assert.ok((await get(s.spy, R.NEWS_ID)).every((e) => e.look == null));
  assert.ok(s.asked.length > 0 && !s.asked.some((q) => /select value from kv|->>?'[rb](1|5|20)'/.test(q)), "the rows themselves are not fetched");
  const late = (await get(await items(20, 0.01), R.NEWS_ID, "2027-12-31T00:00:00Z"))[0]!.look!.cell;
  assert.deepEqual([late.own!["5 sessions"], late.enough], ["too few to tell", false]);
});

const callDay = (i: number, calls: Array<{ id: string; call: 1 | -1; s: 1 | -1; r: number }> | null): Row => { const d = sessionsIn("2026-12-08", "2027-12-31")[i]!; return { kind: "explosive-direction-day", subject: "explosive-direction", slot: d, made_at: `${d}T22:00:00Z`, due_at: `${d}T23:00:00Z`, quoted: calls?.length ?? 0, hit: null, detail: {}, outcome: calls ? { day: d, calls } : { gaveUp: true } }; };
async function called(days: number, each: number, right: number): Promise<Sql> {
  const sql = await freshStore(), r = stream(13);
  await store(sql, [...Array.from({ length: days }, (_, i) => callDay(i, Array.from({ length: each }, (_, k) => { const call = r() < 0.5 ? 1 : -1, good = r() < right; return { id: `M${k}`, call, s: r() < 0.5 ? 1 : -1, r: (good ? call : -call) * 0.02 * (0.5 + r()) }; }))), callDay(days, null)]);
  await sql`update estimates set graded_at = due_at`;
  return sql;
}
test("commodity calls: several a session, so the count is calls; it opens at 150, reads no later day, and must beat both plain ways", async () => {
  const shutSql = await called(29, 5, 0.9), { spy, asked } = spied(shutSql), shut = (await get(spy, R.CALLS_ID))[0]!;
  assert.deepEqual([shut.look, shut.counts.units, shut.counts.graded, shut.counts.dueDays], [null, 30, 145, 29]);
  quietly(asked);
  const good = (await get(await called(40, 5, 0.8), R.CALLS_ID))[0]!.look!, also = good.also as { givenUp: number; markets: object };
  assert.deepEqual([good.cell.own!.verdict, good.cell.rows, good.cell.dueDays, also.givenUp, Object.keys(also.markets).length], ["passes", 150, 30, 1, 5]);
  assert.equal((await get(await called(40, 5, 0.5), R.CALLS_ID))[0]!.look!.cell.own!.verdict, "does not pass");
  assert.equal((await get(await called(7, 5, 0.9), R.CALLS_ID, "2027-12-31T00:00:00Z"))[0]!.look!.cell.own!.verdict, "too few to tell");
  // The call is only the way of the move: right, yet no better than "same way".
  assert.equal(R.callsWord(R.callsRead([{ day: "d", calls: Array.from({ length: 50 }, () => ({ id: "A", call: 1 as const, s: 1 as const, r: 0.02 })) }])), "does not pass");
});

async function rates(months: number, edge: number): Promise<Sql> {
  const sql = await freshStore(), r = stream(19), rows: Row[] = [];
  for (let m = 0; m < months; m++) for (let k = 0; k < 6; k++) for (let d = 0; d < 2; d++) {
    const q = `U${m}-${k}`, y = (k + m) % 2 === 0, due = `2027-${String(m + 1).padStart(2, "0")}-28T13:00:00Z`, at = (n: number) => iso(Date.parse(due) - n * DAY), ours = 0.5 + (y ? edge : -edge) + 0.02 * r();
    rows.push({ kind: "cflmi-ue", subject: q, slot: at(6 - 2 * d).slice(0, 10), made_at: at(6 - 2 * d), due_at: due, quoted: ours, hit: y, detail: { month: `2027-${String(m + 1).padStart(2, "0")}`, forecast: 4.25, rung: { op: "above", x: 4 + k / 10 } } });
    // The first price after ours is the one it meets; a later one, all but sure, is not.
    rows.push({ kind: "crowd", subject: q, slot: `${q}-${d}`, made_at: at(5 - 2 * d), due_at: due, quoted: 0.5, hit: y, detail: { group: "Economy" } });
    if (d) rows.push({ kind: "crowd", subject: q, slot: `${q}-late`, made_at: at(1), due_at: due, quoted: y ? 0.99 : 0.01, hit: y, detail: { group: "Economy" } });
  }
  rows.push({ kind: "cflmi-ue", subject: "ALONE", slot: "2027-01-02", made_at: "2027-01-02T00:00:00Z", due_at: "2027-01-28T13:00:00Z", quoted: 0.5, hit: true, detail: { month: "2027-01" } });
  await store(sql, rows);
  return sql;
}
test("the Fed's forecast: paired with the first later price, drawn by month; nearer passes, farther does not", async () => {
  const four = await rates(4, 0.2), { spy, asked } = spied(four), shut = (await get(spy, R.FED_ID))[0]!;
  assert.deepEqual([shut.look, shut.counts.units, shut.counts.graded, shut.counts.dueDays], [null, 49, 48, 4]);
  quietly(asked);
  const good = (await get(await rates(5, 0.2), R.FED_ID))[0]!.look!, also = good.also as { low: number; withoutALaterPrice: number; byDistance: Record<string, { price: number }> };
  assert.deepEqual([good.cell.own!.verdict, good.cell.rows, good.cell.dueDays, also.withoutALaterPrice], ["passes", 60, 5, 1]);
  assert.ok(also.low > 0 && Object.values(also.byDistance).every((x) => x.price === 0.25));
  assert.equal((await get(await rates(5, -0.1), R.FED_ID))[0]!.look!.cell.own!.verdict, "does not pass");
  assert.equal((await get(await rates(2, 0.2), R.FED_ID, "2028-01-01T00:00:00Z"))[0]!.look!.cell.own!.verdict, "too few to tell");
  const pair = (month: string, ours: number) => ({ q: month, day: month, month, ours, price: 0.5, y: 1 as const, forecast: null, rung: null });
  assert.equal(R.fedWord(R.fedRead(["a", "b", "c", "d"].flatMap((m, i) => Array.from({ length: 6 }, () => pair(m, i === 0 ? 0.9 : 0.49))))), "too few to tell", "one month carries it: the interval straddles nought");
});

async function drivers(days: number, knows: boolean, n = 12): Promise<Sql> {
  const sql = await freshStore(), r = stream(29), rows: Row[] = [];
  for (let i = 0; i < days; i++) for (let c = 0; c < n; c++) {
    const d = day(i), sure = 0.25 + 0.5 * r(), up = r() < sure, said = knows ? sure : 0.25 + 0.5 * r(), p = up ? 102 : 98;
    rows.push({ kind: "coin-drivers-day", subject: `C${String(c).padStart(2, "0")}`, slot: d, made_at: `${day(i + 1)}T00:10:00Z`, due_at: `${day(i + 2)}T00:10:00Z`, quoted: 100, hit: null,
      detail: { vol90: 0.03, forecasts: [1, 7, 30].map((h) => ({ h, base: 0.5, momentum: 0.5 + 0.02 * (r() - 0.5), pA: said, pB: 0.5 + 0.1 * (r() - 0.5), q10: -0.05, q50: 0, q90: 0.05 })) },
      outcome: c === 0 && i === 0 ? { p0: null, p: {}, gaveUp: [] } : { p0: 100, p: { 1: p, 7: p, ...(i < 100 ? { 30: p } : {}) }, gaveUp: i < 100 ? [] : [30] } });
  }
  await store(sql, rows);
  await sql`update estimates set graded_at = due_at`;
  return sql;
}
test("the coin models: one that knows passes, one that guesses has no edge, a horizon short of days is too few", async () => {
  const sql = await drivers(130, true), { spy, asked } = spied(sql), shut = (await get(spy, R.COINS_ID, "2027-06-29T00:00:00Z"))[0]!;
  assert.deepEqual([shut.look, shut.counts.units, shut.counts.dueDays], [null, 1560, 130]);
  quietly(asked);
  const e = (await get(sql, R.COINS_ID, "2027-06-30T00:00:00Z"))[0]!.look!, also = e.also as { noStartPrice: number; gaveUp: object; daysMissed: number; ranges: Array<{ inside: number }>; cells: Array<{ slope: number }> };
  assert.deepEqual(e.cell.own, { "fixed weights, 1 day": "passes", "fixed weights, 7 days": "passes", "fixed weights, 30 days": "too few to tell", "fitted model, 1 day": "no edge", "fitted model, 7 days": "no edge", "fitted model, 30 days": "too few to tell" });
  assert.deepEqual([also.noStartPrice, also.gaveUp, also.daysMissed, also.ranges[0]!.inside], [1, { 30: 360 }, 0, 1]);
  assert.ok(Math.abs(also.cells[0]!.slope - 1) < 0.25);
});
test("the coin models: a gain that comes from the day and not the coin is void", () => {
  const r = stream(37), rows = Array.from({ length: 130 }, (_, i) => { const up = r() < 0.5; return Array.from({ length: 6 }, (_, c) => { const y = r() < 0.9 ? up : !up; return { coin: `C${c}`, day: day(i), vol90: 1, p0: 100, p: { 1: y ? 101 : 99 }, f: [{ h: 1, base: 0.5, momentum: 0.5, pA: up ? 0.85 : 0.15, pB: 0.5, q10: null, q50: null, q90: null }] }; }); }).flat();
  const c = R.coinCells(rows)[0]!;
  assert.deepEqual([c.verdict, c.placeboPassing], ["void", 200], "shuffling inside a day changes nothing");
});
test("a mistake planted in the second program keeps nothing", async () => {
  const plans: Array<[string, () => Promise<Sql>, string, Second]> = [
    [R.NEWS_ID, () => items(60, 0.01), NOW, { news: (rows, k) => R.newsAgain(rows.slice(3), k) }], [R.CALLS_ID, () => called(40, 5, 0.8), NOW, { calls: (d) => R.callsAgain(d.slice(1)) }],
    [R.FED_ID, () => rates(5, 0.2), NOW, { fed: (p) => R.fedAgain(p.slice(1)) }], [R.COINS_ID, () => drivers(20, true), "2027-06-30T00:00:00Z", { coins: (rows, p) => R.coinAgain(rows.slice(2), p) }],
  ];
  for (const [id, make, at, second] of plans) { const e = (await get(await make(), id, at, second))[0]!; assert.match(e.gate.why, /the two programs do not agree/, id); assert.equal(e.look, null); }
});
