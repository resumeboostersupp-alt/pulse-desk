// algo22: "explode next", props where usage and matchup agree, and NFL role news over made-up rows: one short of each
// count, at it and past it, the switch, the one read, and that no answer is selected before a look is open. In-memory
// Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import type { OnceCell } from "../algo11/cells.ts";
import { DAY, freshStore, H, iso, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { enoughAt, explodeRead, ownTopFifth, type Report } from "./explode.ts";
import { ids } from "./ids.ts";
import { gapOf, NO_CHECK, propsRead, propsRule, roleRead, roleRule, type PropUnit, type RoleEvent } from "./nfl.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { setJudge } = await import("../algo21/switch.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const NOW = Date.parse("2027-02-10T12:00:00Z"), T0 = Date.parse("2027-01-04T21:40:00Z"), LAST = Date.parse("2027-11-03T01:00:00Z");
type Kept = { cell: OnceCell; also: Record<string, unknown> } | null;
const read = async (sql: Sql, id: string, dry = false, now = NOW) => { const [e] = (await algo11Looks(sql, now, { only: id, dry })).entries; return { ...e, look: e.look as Kept }; };
const readsAnswer = (q: string) => /outcome->>'move'|e\.hit,|select value from kv where key = [^;]*role/.test(q);
const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;

test("the figures are the entries' own words, and each reading is registered", () => {
  const words = (id: string) => JSON.stringify(entries.find((e) => e.id === id));
  assert.match(words(ids.explode), /G >= 400 graded reports and the top fifth holds >= 80 of them, or on 2027-09-30/); assert.match(words(ids.explode), />= 1\.5 times/);
  assert.match(words(ids.props), /400 graded agreeing units/); assert.match(words(ids.props), /200 draws, seed 20261207/); assert.match(words(ids.role), /150 graded coach-attributed events/);
  assert.equal(propsRule.endsOn, "2027-11-03", "wholly after week 8's Monday"); assert.equal(roleRule.endsOn, propsRule.endsOn);
  for (const id of ["explode-next", "props-usage-matchup", "nfl-role-news"]) assert.ok(entries.some((e) => e.id === `2026-12-29-algo22-${id}-rows`), id);
});

// ---------------------------------------------------------------- explode next
const report = (i: number, o: Partial<Report> = {}): Report => ({ subject: `S${i}`, slot: "", gradedAt: i, day: "2027-01-04", reportDate: i % 2 ? "2027-01-05" : "2027-01-06", move: 0.05, rank: (i % 100) + 1, listSize: 100, topFifth: i % 100 < 20, ownTop: i % 100 < 20, bucket: "10+", lit: [], ...o });
test("explode next: the shortest run with 400 and 80, and the stock's own moves alone rank by value then symbol", () => {
  assert.equal(enoughAt(Array.from({ length: 399 }, () => true)), null); assert.equal(enoughAt(Array.from({ length: 500 }, () => true)), 400);
  assert.equal(enoughAt(Array.from({ length: 600 }, (_, i) => i >= 400)), 480, "80 of the top fifth are reached later");
  assert.deepEqual([...ownTopFifth([{ subject: "B", own: 1 }, { subject: "A", own: 1 }, { subject: "Z", own: 3 }, { subject: "C", own: 1 }, { subject: "D", own: 0.5 }, { subject: "E", own: 1 }])], ["Z", "A"]);
});
test("explode next: every bar counts", () => {
  const big = (top: number, rest: number, own = true) => Array.from({ length: 400 }, (_, i) => report(i, { move: (Math.floor(i / 2) % 50 < 10 ? Math.floor(i / 100) * 10 + (Math.floor(i / 2) % 50) : 1000 + i) < 0 ? 0 : (i * 7919) % 100 < (i % 100 < 20 ? top : rest) ? 0.3 : 0.05, ownTop: own ? i % 100 < 20 : (i * 7919) % 100 < 20 }));
  const good = Array.from({ length: 400 }, (_, i) => report(i, { move: i % 100 < 20 ? (i % 4 < 2 ? 0.3 : 0.05) : i % 10 === 5 || i % 10 === 4 ? 0.3 : 0.05 }));
  const r = explodeRead(good);
  assert.deepEqual([r.shareTop, r.shareRest, r.word], [0.5, 0.2, "PASSES"]);
  assert.equal(explodeRead(good.map((x) => ({ ...x, ownTop: x.move >= 0.25 }))).word, "DID NOT PASS", "the stock's own moves alone did better");
  assert.equal(explodeRead(good.map((x) => (x.reportDate === "2027-01-05" && x.topFifth ? { ...x, move: 0.05 } : x))).word, "DID NOT PASS", "one half only");
  assert.equal(explodeRead(good.slice(0, 199)).word, "TOO FEW TO TELL"); assert.equal(explodeRead([]).word, "TOO FEW TO TELL");
  assert.equal(explodeRead(big(0, 0)).word, "DID NOT PASS");
});
const c4 = (i: number, o: { day?: string; date?: string; hit?: boolean | null; at?: number; move?: number } = {}): Row => ({
  kind: "c4-explode", subject: `S${String(i).padStart(4, "0")}`, slot: `${o.day ?? "2027-01-04"}:${o.date ?? "2027-01-05"}`, made_at: iso(T0), due_at: iso(T0 + 3 * DAY + (o.at ?? i) * 1000), quoted: 0.05,
  detail: { rank: (i % 500) + 1, listSize: 500, topFifth: i % 5 === 0, own: 1 + (i % 7) / 10, bucket: "10+", factors: [{ key: "base", lit: true }, { key: "own", lit: i % 2 === 0 }] }, hit: o.hit === undefined ? false : o.hit, outcome: { move: o.move ?? (i % 5 === 0 ? 0.3 : 0.05) },
});
test("explode next: superseded and moved reports do not count, 400 open it, read once, off by default", async () => {
  const sql = await freshStore();
  await store(sql, [...Array.from({ length: 399 }, (_, i) => c4(i)), c4(9000, { day: "2027-01-02", date: "2027-01-05" })]);
  await store(sql, Array.from({ length: 30 }, (_, i) => c4(i, { day: "2027-01-03", hit: null })));
  await sql`update estimates set graded_at = now(), outcome = '{"ungraded":"superseded by a later row before the report"}'::jsonb where hit is null`;
  const { spy, asked } = spied(sql), a = await read(spy, ids.explode);
  assert.deepEqual([a.counts.units, a.counts.graded, a.gate.open, a.look], [400, 399, false, null]); assert.match(String(a.counts.note), /^80 of the 80 top-fifth ones it also needs; 1 more had changed their date$/);
  await store(sql, [c4(399, { at: 5000 }), c4(400, { at: 5001 })]);
  const off = await read(spy, ids.explode);
  assert.deepEqual([off.gate.open, off.look], [false, null]); assert.match(off.gate.why, /switched off/); assert.ok(!asked.some(readsAnswer));
  await setJudge(sql, ids.explode, true);
  const k = (await read(sql, ids.explode)).look!;
  assert.deepEqual([k.cell.rows, k.also.written], [400, { rows: 432, reports: 402, dateMoved: 1 }]);
  await sql`update estimates set outcome = '{"move": 0.9}'::jsonb`;
  assert.deepEqual((await read(sql, ids.explode)).look!.cell, k.cell); assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);
});

// ---------------------------------------------------------------- props
function units(n: number, lean: number, seed = 5): PropUnit[] {
  const r = stream(seed);
  return Array.from({ length: n }, (_, i) => { const side = i % 2 ? ("up" as const) : ("down" as const), mid = 0.45 + r() * 0.1, p = mid + (side === "up" ? lean : -lean); return { subject: `G${i % 40}|rush|p${i}`, game: `G${i % 40}`, kickoff: T0 + (i % 40) * DAY, mid, side, yes: r() < p, stat: "rush" }; });
}
test("props: a real lean passes, none does not, a lean every row has is void, and too few say so", () => {
  const others = (n: number) => units(n, 0, 77).map((u) => ({ ...u, subject: `${u.subject}x`, side: null }));
  const good = units(400, 0.2), flat = units(400, -0.02);
  assert.equal(propsRead(good, [...good, ...others(1600)]).word, "PASS"); assert.equal(propsRead(flat, [...flat, ...others(1600)], 20).word, "NO EDGE");
  const allUp = Array.from({ length: 1200 }, (_, i): PropUnit => ({ subject: `G${i % 40}|rush|p${i}`, game: `G${i % 40}`, kickoff: T0 + (i % 40) * DAY, mid: 0.5, side: i < 400 ? "up" : null, yes: (i * 7919) % 10 < 8, stat: "rush" }));
  assert.equal(propsRead(allUp.filter((u) => u.side), allUp).word, "VOID", "any row would have done as well");
  assert.equal(propsRead(good.slice(0, 149), good, 5).word, "TOO FEW TO TELL"); assert.equal(propsRead([], [], 5).word, "TOO FEW TO TELL");
  assert.ok(gapOf({ mid: 0.5, yes: true }, "up") > 0 && gapOf({ mid: 0.5, yes: true }, "down") < 0);
});
const agree = (i: number, side: Side | null, hit: boolean | null = true): Row => ({ kind: "props-agree", subject: `G${i % 30}|rush|p${i}`, slot: "unit", made_at: iso(T0), due_at: iso(T0 + 2 * DAY + i * 1000), quoted: 0.5, detail: { side, kickoff: iso(T0 + DAY + (i % 30) * H), stat: "rush", last3: 0.5, season: 0.4, rank: 3, teams: 32, pos: "RB", usageWeek: 14 }, hit });
type Side = "up" | "down";
test("props: 400 settled agreeing rows open it, the first 400 are read once, and week 8 is the last day", async () => {
  const sql = await freshStore();
  await store(sql, [...Array.from({ length: 399 }, (_, i) => agree(i, i % 2 ? "up" : "down")), ...Array.from({ length: 200 }, (_, i) => agree(1000 + i, null)), agree(3000, "up", null)]);
  await setJudge(sql, ids.props, true);
  const { spy, asked } = spied(sql), a = await read(spy, ids.props);
  assert.deepEqual([a.counts.units, a.counts.graded, a.gate.open], [400, 399, false]); assert.match(a.gate.why, /or 2027-11-03$/); assert.ok(!asked.some(readsAnswer));
  assert.equal((await read(sql, ids.props, true, LAST)).gate.open, true, "on the last day it reads what there is");
  await store(sql, [agree(4000, "up"), agree(4001, "up")]);
  const k = (await read(sql, ids.props)).look!, also = k.also as { bySide: Record<string, { units: number }>; trendAlone: { units: number }; written: { rows: number } };
  assert.deepEqual([k.cell.rows, also.bySide.up.units + also.bySide.down.units, also.trendAlone.units, also.written.rows], [400, 400, 200, 602]);
  await sql`update estimates set hit = false where hit is not null`;
  assert.deepEqual((await read(sql, ids.props)).look!.cell, k.cell); assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);
});

// ---------------------------------------------------------------- role news
const event = (i: number, o: Partial<RoleEvent> = {}): RoleEvent => ({ url: `u${i}`, hash: String(i).padStart(4, "0"), key: `p${i}`, team: "SEA", game: `g${i % 20}`, week: `2026|${10 + (i % 10)}`, kickoff: T0 + (i % 70) * DAY, claim: i % 2 ? "bigger" : "smaller", storedAt: T0, excess: 0.05 + (i % 3) / 100, raw: 0.1, props: [{ subject: `g${i % 20}|rush|p${i}`, mid: 0.5, hit: i % 10 === 0 ? true : i % 2 === 1 }], ...o });
test("role news: words that come true pass, words that do not do not, and without its check on chance no word is given", () => {
  const es = Array.from({ length: 150 }, (_, i) => event(i)), still = () => ({ excess: 0, week: "2026|1" });
  const good = roleRead(es, still, 150, 20);
  assert.deepEqual([good.a.word, good.b.word, good.b.units, good.b.mean!.toFixed(6)], ["PASSED", "PASSED", 150, "0.400000"]);
  assert.equal(roleRead(es.map((e) => ({ ...e, excess: -0.02 })), still, 150, 5).a.word, "DID NOT PASS");
  assert.equal(roleRead(es, still, 39, 5).a.word, NO_CHECK);
  assert.equal(roleRead(es, (e, r) => ({ excess: 0.04 + r() / 100, week: e.week }), 150, 20).a.word, "VOID", "any other game does the same");
  assert.equal(roleRead(es.slice(0, 39), still, 39, 5).a.word, "TOO FEW TO TELL"); assert.equal(roleRead(es.slice(0, 99), still, 99, 5).b.word, "TOO FEW TO TELL");
  const twice = roleRead([event(1), event(1, { url: "again", hash: "9" })], still, 0, 1);
  assert.equal(twice.b.units, 1, "one prop named by two headlines counts once");
  assert.equal(roleRead(es.map((e, i) => (i < 30 ? { ...e, excess: null } : e)), still, 120, 5).used, 120);
});
test("role news: 150 graded coach rows open it; reporters, late items and given-up rows do not count; read once", async () => {
  const sql = await freshStore();
  const row = (i: number, o: Record<string, unknown> = {}) => ({ url: `https://made.up/${i}`, version: "role-v1", player: `Made Up${i}`, key: `made up${i}`, team: "SEA", pos: "WR", claim: "bigger", speaker: "head coach", coach: true, source: i < 60 ? "cbs" : "google-news", published: iso(T0), storedAt: iso(T0 + i * 1000), writtenAt: iso(T0), gameId: `g${i % 16}`, season: 2026, week: 15 + (i % 3), kickoff: iso(T0 + DAY + (i % 3) * 7 * DAY), baseline: { snap: 0.5, opp: 5, n: 3, throughWeek: 14 }, graded: { at: iso(T0 + 30 * DAY + i * 1000), snap: 0.6, opp: 6, played: true, signedSnap: 0.1, signedOpp: 1, controls: i % 10 ? 5 : 2, excessSnap: i % 10 ? 0.05 : null, excessOpp: 1, props: [] }, ...o });
  const rows = [...Array.from({ length: 149 }, (_, i) => row(i)), row(500, { coach: false, speaker: "reporter" }), row(501, { storedAt: iso(T0 + 90 * DAY) }), row(502, { graded: { at: iso(T0), ungraded: "made up" } }), row(503, { graded: undefined })];
  const put = (r: unknown[]) => sql`insert into kv (key, value, at) values ('nfl-role-news-forward', ${JSON.stringify({ rows: r })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await put(rows); await setJudge(sql, ids.role, true);
  const { spy, asked } = spied(sql), a = await read(spy, ids.role);
  assert.deepEqual([a.counts.units, a.counts.graded, a.counts.note, a.gate.open], [151, 149, "1 could not be graded", false]); assert.ok(!asked.some(readsAnswer));
  await put([...rows, row(700), row(701)]);
  const k = (await read(sql, ids.role)).look!, also = k.also as { a: { dropped: number }; aroundTheSourceStop: { upToIt: { graded: number }; after: { graded: number } }; reporters: { graded: number } };
  assert.deepEqual([k.cell.rows, k.cell.own!["a, snap share"], k.cell.own!["b, prop price"]], [150, NO_CHECK, "TOO FEW TO TELL"], "no games stored: no check on chance, no word");
  assert.deepEqual([also.a.dropped, also.aroundTheSourceStop.upToIt.graded, also.aroundTheSourceStop.after.graded, also.reporters.graded], [16, 60, 90, 1]);
  await put([...rows, row(700), row(701)].map((x) => ({ ...x, claim: "smaller" }))); assert.deepEqual((await read(sql, ids.role)).look!.cell, k.cell, "kept");
});
