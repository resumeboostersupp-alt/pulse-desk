// models8 (prediction models round 8, 2026-12-26): the props gate's exam reader (register 2026-12-26-models8-props-gate-
// exam-reader). Fixtures only: a made-up season, an in-memory Postgres with every migration, no request leaves the machine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { DECIDE_AT_SUPER_BOWL, SHUFFLES, decideGate, stacked } from "../props-gate.ts";
import { buildIndex, modelChance, type MGame, type Pos } from "../models7/props-model.ts";
import { GATE_PARAMS, GATE_PARAMS_HASH } from "../models7/params.ts";
import { priceUnit } from "../models7/freeze.server.ts";
import { SHUFFLE_RUNS, chancesHash, draws, examSummary, examUnits, forDecision, partnerPool, previousGame, seedOf, type ExamRow, type Injuries } from "./exam.ts";
import { EXAM_REGISTER_ID, eventWeek, injuriesFor, models8ExamCheck } from "./check.server.ts";
import { EXAM_INJURIES_2026 } from "./injuries-exam-2026.ts";

const script = await import(new URL("../../../scripts/props-exam-injuries.mjs", import.meta.url).href);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ROSTER: Array<[string, Pos, number, number]> = [["QB", "QB", 0.12, 0.0], ["RB1", "RB", 0.6, 0.1], ["RB2", "RB", 0.28, 0.05], ["WR1", "WR", 0.0, 0.3], ["WR2", "WR", 0.0, 0.22], ["WR3", "WR", 0.0, 0.12], ["TE1", "TE", 0.0, 0.18]];
const dayOf = (w: number) => new Date(Date.UTC(2026, 8, 13 + 7 * (w - 1))).toISOString().slice(0, 10);
function season(weeks = 15, seed = 7): { games: MGame[]; pos: Record<string, Pos> } {
  const r = rng(seed);
  const pos: Record<string, Pos> = {};
  const games: MGame[] = [];
  for (let w = 1; w <= weeks; w++) {
    const pairs = w % 2 ? [["KC", "DEN"], ["LAR", "WSH"]] : [["KC", "LAR"], ["DEN", "WSH"]];
    for (const [home, away] of pairs) {
      const lines = [];
      for (const t of [home, away]) {
        const carries = 22 + Math.floor(r() * 10);
        const targets = 30 + Math.floor(r() * 10);
        for (const [slot, p, cs, ts] of ROSTER) {
          const pid = `${t}-${slot}`;
          pos[pid] = p;
          const ra = Math.round(carries * cs * (0.7 + 0.6 * r()));
          const tgt = Math.round(targets * ts * (0.7 + 0.6 * r()));
          const rec = Math.round(tgt * (0.55 + 0.3 * r()));
          lines.push({ pid, name: `${t} ${slot} Player`, team: t, ra, ry: Math.round(ra * (2 + 4 * r())), tgt, rec, recy: Math.round(rec * (6 + 8 * r())) });
        }
      }
      games.push({ id: `g${w}-${home}`, week: w, home, away, date: dayOf(w), lines });
    }
  }
  return { games, pos };
}
const posOfFrom = (pos: Record<string, Pos>) => (pid: string): Pos | null => pos[pid] ?? null;
const B = 0.06767989503959435;

let n = 0;
function row(week: number, player: string, stat: ExamRow["stat"], extra: Partial<ExamRow> = {}): ExamRow {
  n += 1;
  return { subject: `G${week}|${stat}|${player}|${n}`, game: `G${week}`, stat, season: 2026, week, phase: "exam", player, threshold: stat === "rec" ? 4 : 45, kickoffDay: dayOf(week), t6: `${dayOf(week)}T11:00:00.000Z`, crowd: 0.45, wide: false, result: "yes", source: "live", ...extra };
}
const injuries: Record<number, Injuries> = { 12: { "12|KC": [{ name: "KC WR3 Player", status: "Out" }] }, 13: { "13|KC": [{ name: "KC RB1 Player", status: "Out" }] }, 14: {} };
const injuriesOf = (w: number) => injuries[w] ?? null;

function build(rows: ExamRow[], games: MGame[], pos: Record<string, Pos>, gameRows = new Map()) {
  return examUnits({ rows, games, posOf: posOfFrom(pos), gameRows, injuriesOf, params: GATE_PARAMS, b: B });
}

test("the real chance is the freeze's own: identical to models7's priceUnit for the same unit, stacked with the frozen b", () => {
  const { games, pos } = season();
  const rows = [row(13, "KC RB2 Player", "rush"), row(13, "KC WR1 Player", "recyds"), row(14, "DEN TE1 Player", "rec"), row(13, "KC QB Player", "rush")];
  const units = build(rows, games, pos);
  for (const [i, r] of rows.entries()) {
    const p = priceUnit({ unit: r, ix: buildIndex(games, r.week, r.stat), games, posOf: posOfFrom(pos), gameRows: new Map(), injuries: injuries[r.week], params: GATE_PARAMS });
    assert.equal(units[i].model, p.model, r.subject);
    assert.equal(units[i].shareOut, p.shareOut);
    assert.equal(units[i].stackedChance, stacked(r.crowd!, p.model!, B));
  }
  assert.ok(units[0].shareOut, "KC RB1 listed out on a Sunday: the share-out moves RB2");
});

test("no input of the unit's own week or later is read: rewriting week 13 on changes none of the three chances", () => {
  const { games, pos } = season();
  const rows = [row(13, "KC RB2 Player", "rush"), row(13, "KC WR1 Player", "recyds"), row(13, "DEN WR2 Player", "rec")];
  const a = build(rows, games, pos);
  const changed = games.map((g) => (g.week >= 13 ? { ...g, lines: g.lines.map((l) => ({ ...l, ra: 40, ry: 400, tgt: 40, rec: 30, recy: 500 })) } : g));
  assert.deepEqual(build(rows, changed, pos), a);
});

test("placebo (3) reads one week earlier: rewriting week 12 moves the real chance but not the lagged one; its injury list is week 12's", () => {
  const { games, pos } = season();
  const rows = [row(13, "KC WR1 Player", "recyds")];
  const a = build(rows, games, pos)[0];
  const changed = games.map((g) => (g.week === 12 ? { ...g, lines: g.lines.map((l) => ({ ...l, tgt: l.pid === "KC-WR1" ? 25 : l.tgt, recy: l.pid === "KC-WR1" ? 300 : l.recy })) } : g));
  const b = build(rows, changed, pos)[0];
  assert.notEqual(b.model, a.model);
  assert.equal(b.laggedChance, a.laggedChance);
  const ix = buildIndex(games, 12, "recyds");
  const out12 = new Set(["KC-WR3"]);
  const lag = modelChance(ix, GATE_PARAMS, { pid: "KC-WR1", team: "KC", pos: "WR", stat: "recyds", threshold: 45, implied: null, outPids: out12, posOf: posOfFrom(pos) });
  assert.equal(a.laggedModel, lag.chance, "week 12's list (KC WR3 out) feeds the lagged share-out");
  assert.equal(a.laggedChance, stacked(0.45, lag.chance!, B));
  // The lagged game term: the team's previous game's row, only when written before this unit's T-6h.
  const prev = previousGame(games, "KC", 13)!;
  assert.equal(prev.week, 12);
  const gr = new Map([[prev.id, { made_at: `${dayOf(12)}T10:00:00Z`, detail: { homeImplied: 30, awayImplied: 17 } }]]);
  const c = build(rows, games, pos, gr)[0];
  assert.equal(c.laggedGameTerm, true);
  assert.equal(c.gameTerm, false, "no row for the unit's own game");
  const late = new Map([[prev.id, { made_at: `${dayOf(13)}T12:00:00Z`, detail: { homeImplied: 30, awayImplied: 17 } }]]);
  assert.equal(build(rows, games, pos, late)[0].laggedGameTerm, false, "a row written after this unit's T-6h is not used");
});

test("placebo (2): 200 fixed draws from same-position teammates of the latest team with volume lately, at this unit's rung and crowd", () => {
  const { games, pos } = season();
  const ix = buildIndex(games, 13, "recyds");
  const pool = partnerPool(ix, "KC-WR1", "KC", "WR", posOfFrom(pos));
  assert.deepEqual(pool, ["KC-WR2", "KC-WR3"], "not himself, not the other team, not another position");
  assert.deepEqual(partnerPool(buildIndex(games, 13, "rush"), "KC-QB", "KC", "QB", posOfFrom(pos)), [], "a lone quarterback has no partner");
  const d = draws("s", 2);
  assert.equal(d.length, SHUFFLE_RUNS);
  assert.equal(SHUFFLE_RUNS, SHUFFLES, "the entry's 200");
  assert.deepEqual(draws("s", 2), d, "fixed seeds");
  assert.ok(d.includes(0) && d.includes(1));
  assert.notEqual(seedOf("s", 0), seedOf("s", 1));
  const r = row(13, "KC WR1 Player", "recyds", { crowd: 0.6 });
  const [u] = build([r], games, pos);
  assert.equal(u.poolSize, 2);
  const partner = (q: string) => modelChance(ix, GATE_PARAMS, { pid: q, team: "KC", pos: "WR", stat: "recyds", threshold: 45, implied: null, outPids: new Set(), posOf: posOfFrom(pos) }).chance!;
  const want = draws(r.subject, 2).map((i) => stacked(0.6, partner(pool[i]), B));
  assert.deepEqual(u.shuffledChances, want);
  const [qb] = build([row(13, "KC QB Player", "rush")], games, pos);
  assert.equal(qb.shuffledChances, null, "no pool: left out of placebo (2) only");
  assert.ok(qb.stackedChance != null && qb.laggedChance != null);
});

test("states: wide, no quote, part value and unsettled are left out; a week with no injury report waits; an unpriced unit keeps the crowd", () => {
  const { games, pos } = season();
  const rows = [
    row(13, "KC WR1 Player", "recyds", { wide: true, crowd: null }),
    row(13, "KC WR1 Player", "rec", { crowd: null }),
    row(13, "KC WR2 Player", "rec", { result: "scalar" }),
    row(13, "KC WR2 Player", "recyds", { result: null }),
    row(15, "KC WR1 Player", "recyds"),
    row(13, "Nobody Here", "rush", { crowd: 0.52 }),
    row(13, "KC WR1 Player", "rush", { crowd: 0.3 }),
  ];
  const u = build(rows, games, pos);
  assert.deepEqual(u.map((x) => [x.state, x.why]), [["left out", "wide quote"], ["left out", "no quote"], ["left out", "part value"], ["left out", "unsettled"], ["waiting", "injury report not read"], ["built", "name not matched"], ["built", "position WR not priced for rush"]]);
  for (const x of u.slice(0, 5)) assert.equal(x.stackedChance, null);
  assert.equal(u[5].stackedChance, 0.52);
  assert.equal(u[5].laggedChance, 0.52);
  assert.equal(u[6].stackedChance, 0.3);
  const s = examSummary(u);
  assert.equal(s.units, 7);
  assert.equal(s.waiting, 1);
  assert.equal(s.leftOut, 4);
  assert.deepEqual(s.leftOutByReason, { "wide quote": 1, "no quote": 1, "part value": 1, unsettled: 1 });
  assert.deepEqual(s.offByReason, { "name not matched": 1, "position WR not priced for rush": 1 });
  assert.equal(s.byWeek.w15.waiting, 1);
});

test("the hash covers chances only: it repeats, ignores row order and outcomes, and moves with b or a chance", () => {
  const { games, pos } = season();
  const rows = [row(13, "KC WR1 Player", "recyds"), row(14, "DEN RB1 Player", "rush")];
  const u = build(rows, games, pos);
  const h = chancesHash(u, B, GATE_PARAMS_HASH);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(chancesHash([...u].reverse(), B, GATE_PARAMS_HASH), h);
  assert.equal(chancesHash(build(rows.map((r) => ({ ...r, result: "no" })), games, pos), B, GATE_PARAMS_HASH), h, "a yes turned no changes nothing");
  assert.notEqual(chancesHash(u, B + 0.01, GATE_PARAMS_HASH), h);
  assert.notEqual(chancesHash(build([{ ...rows[0], crowd: 0.5 }, rows[1]], games, pos), B, GATE_PARAMS_HASH), h);
  const qb = row(13, "KC QB Player", "rush");
  const hq = chancesHash(build([qb], games, pos), B, GATE_PARAMS_HASH);
  assert.notEqual(chancesHash(build([{ ...qb, crowd: 0.45 + 1e-6 }], games, pos), B, GATE_PARAMS_HASH), hq, "a millionth of the stacked chance moves it");
});

test("the decision's shape: decideGate takes the reader's units and stays running before the Super Bowl", () => {
  const { games, pos } = season();
  const rows = [row(13, "KC WR1 Player", "recyds"), row(13, "KC QB Player", "rush")];
  const d = forDecision(rows, build(rows, games, pos));
  assert.equal(d[0].shuffledChances!.length, SHUFFLES);
  const g = decideGate({ units: d, frozen: true, now: DECIDE_AT_SUPER_BOWL - 1 });
  assert.equal(g.verdict, "running");
  assert.equal(g.rule, null, "nothing scored");
});

test("injury lists: LEARN weeks from models7's lists, exam weeks only once read, a missing week waits; the committed read is after the freeze", () => {
  const f = injuriesFor({ "12|KC": [{ name: "A", status: "Out" }], "11|KC": [{ name: "B", status: "Out" }] }, { weeks: [13], reads: [], lists: { "13|DEN": [{ name: "C", status: "Doubtful" }] } });
  assert.deepEqual(f(12), { "12|KC": [{ name: "A", status: "Out" }] });
  assert.deepEqual(f(13), { "13|DEN": [{ name: "C", status: "Doubtful" }] });
  assert.equal(f(14), null);
  const frozenAt = Date.parse(EXAM_INJURIES_2026.frozenAt);
  assert.equal(EXAM_INJURIES_2026.frozenAt, "2026-12-26T07:31:08.511Z");
  for (const r of EXAM_INJURIES_2026.reads) assert.ok(Date.parse(r.readAt) > frozenAt, "read after the freeze");
  assert.deepEqual([...new Set(EXAM_INJURIES_2026.reads.flatMap((r) => r.weeks))].sort(), [...EXAM_INJURIES_2026.weeks].sort());
  for (const [k, list] of Object.entries(EXAM_INJURIES_2026.lists)) {
    assert.ok(EXAM_INJURIES_2026.weeks.includes(Number(k.split("|")[0])), k);
    assert.ok(!/\|(LA|WAS)$/.test(k), k);
    for (const r of list) assert.match(r.status, /^(Out|Doubtful)$/);
  }
});

test("the injury script keeps weeks append-only and reports a changed copy without writing it", async () => {
  const csv = ["season,game_type,team,week,full_name,report_status", "2026,REG,LA,13,A B,Out", "2026,REG,KC,13,C D,Questionable", "2026,REG,WAS,14,E F,Doubtful", "2026,REG,KC,12,G H,Out", "2026,POST,KC,19,I J,Out"].join("\n");
  const lists = await script.weekLists(csv, [13, 14]);
  assert.deepEqual(lists, { "13|LAR": [{ name: "A B", status: "Out" }], "14|WSH": [{ name: "E F", status: "Doubtful" }] });
  const first = script.mergeWeeks({ weeks: [], lists: {} }, lists, [13]);
  assert.deepEqual(first.added, [13]);
  assert.deepEqual(Object.keys(first.lists), ["13|LAR"]);
  const changed = { ...lists, "13|LAR": [{ name: "Z Z", status: "Out" }] };
  const second = script.mergeWeeks(first, changed, [13, 14]);
  assert.deepEqual(second.differs, [13]);
  assert.deepEqual(second.added, [14]);
  assert.deepEqual(second.lists["13|LAR"], [{ name: "A B", status: "Out" }], "a kept week is never rewritten");
});

test("event tickers map to the freezer's NFL week", () => {
  assert.equal(eventWeek("KXNFLRSHYDS-26DEC07BUFKC"), "2026-w13");
  assert.equal(eventWeek("KXNFLREC-26DEC14DENLV"), "2026-w14");
  assert.equal(eventWeek("nonsense"), null);
});

// ---- The route, on an in-memory Postgres ----

async function seeded(frozen: Record<string, unknown> | null) {
  const db = await migratedDb();
  const queries: string[] = [];
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    queries.push(strings.join("?"));
    return (db as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)(strings, ...values);
  }) as unknown as Sql;
  (sql as unknown as { query: unknown }).query = async (text: string, vals?: unknown[]) => {
    queries.push(text);
    return (db as unknown as { query: (t: string, v?: unknown[]) => Promise<unknown> }).query(text, vals);
  };
  if (frozen) await db.query("insert into kv (key, value, at) values ('props-gate-frozen', $1::jsonb, now())", [JSON.stringify(frozen)]);
  const put = (r: ExamRow, extra: Record<string, unknown> = {}) =>
    db.query("insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('props-gate', $1, 'T-6h', now(), $2, $3::jsonb, now(), $4, $5::jsonb)", [r.subject, r.crowd, JSON.stringify({ game: r.game, stat: r.stat, player: r.player, season: r.season, week: r.week, phase: r.phase, kickoffDay: r.kickoffDay, threshold: r.threshold, crowd: r.crowd, wide: r.wide, t6: r.t6, ladder: [{ quote: { bid: 0.44, ask: 0.46 } }, { quote: "not read" }], ...extra }), r.result === "yes" ? true : r.result === "no" ? false : null, JSON.stringify({ result: r.result })]);
  for (const p of ["KC WR1 Player", "KC WR2 Player", "DEN RB1 Player", "KC QB Player"]) await put(row(13, p, p.includes("WR") ? "recyds" : "rush"));
  await put(row(14, "KC TE1 Player", "rec"), { source: "kalshi archive (/historical)" });
  await put(row(15, "KC WR1 Player", "rec"));
  await put(row(13, "KC WR3 Player", "rec", { wide: true, crowd: null }));
  // A LEARN unit: counted for the freezer's reads per unit, never built.
  await put({ ...row(12, "KC WR1 Player", "rec"), phase: "learn" });
  await db.query("insert into estimates (kind, subject, slot, due_at, detail) values ('props-gate-event', 'KXNFLREC-26DEC07KCDEN', 'done', now(), $1::jsonb), ('props-gate-event', 'KXNFLREC-26DEC14KCLAR', 'empty', now(), $2::jsonb)", [JSON.stringify({ phase: "exam", players: 12 }), JSON.stringify({ phase: "exam", players: 0 })]);
  await db.query("insert into collector_runs (ok, ms, note) values (true, 1000, 'via schedule · props-gate 21 units frozen, 100 candles read · nflverse props ok')");
  return { sql, queries };
}

const FROZEN = { frozenAt: "2026-12-26T07:31:08.511Z", b: B, version: "gate-v1", paramsHash: GATE_PARAMS_HASH, hash: "h", n: 1792, priced: 1663 };

test("the route: refuses without the frozen row or with another model's hash; reads only, prints counts and a hash and never a score", async () => {
  const { games, pos } = season();
  const seasonRec = { year: 2026, pos, games };
  const exam = { weeks: [13, 14], reads: [{ readAt: "2026-12-26T07:37:16Z", weeks: [13, 14] }], lists: { "13|KC": [{ name: "KC RB1 Player", status: "Out" }] } };
  const none = await seeded(null);
  const r0 = await models8ExamCheck(none.sql, { season: seasonRec, examInjuries: exam });
  assert.equal(r0.ok, false);
  assert.match(String(r0.refused), /missing/);
  const other = await seeded({ ...FROZEN, paramsHash: "0".repeat(64) });
  assert.match(String((await models8ExamCheck(other.sql, { season: seasonRec, examInjuries: exam })).refused), /not this build's/);
  const { sql, queries } = await seeded(FROZEN);
  const a = await models8ExamCheck(sql, { season: seasonRec, examInjuries: exam });
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(a.amendment, EXAM_REGISTER_ID);
  assert.equal(a.units, 7);
  assert.equal(a.waiting, 1, "week 15's report is not read");
  assert.equal((a.injuryReport as { everyUnitsWeekRead: boolean }).everyUnitsWeekRead, false, "nothing may be decided while a week waits");
  assert.equal(a.leftOut, 1);
  assert.equal(a.built, 5);
  assert.match(String(a.gate), /^running/);
  assert.deepEqual(a.bySource, { "2026-w13": { live: 5 }, "2026-w14": { "kalshi archive (/historical)": 1 }, "2026-w15": { live: 1 } });
  assert.deepEqual(a.events, { "2026-w13": { done: 1 }, "2026-w14": { empty: 1 } });
  const fr = a.freezer as { notes: Array<{ note: string }>; readsPerUnitByPhase: Array<{ phase: string; perUnit: number }> };
  assert.equal(fr.notes[0].note, "props-gate 21 units frozen, 100 candles read");
  assert.deepEqual(fr.readsPerUnitByPhase.map((r) => [r.phase, r.perUnit]), [["exam", 1], ["learn", 1]]);
  const text = JSON.stringify(a);
  assert.ok(!/brier|logloss|log loss|signtest|"yes"|"no"|passed|did not pass/i.test(text), "nothing joins a chance to an outcome");
  assert.ok(!queries.some((q) => /\b(insert|update|delete|truncate)\b/i.test(q)), "reads only");
  const again = await models8ExamCheck(sql, { season: seasonRec, examInjuries: exam });
  assert.equal(again.hash, a.hash, "the hash repeats with no unit added");
});
