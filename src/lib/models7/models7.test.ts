// models7 (prediction models round 7, 2026-12-25): the props gate's player model (gate-v1), its fit and the one-time
// freeze (register 2026-12-25-models7-props-gate-freeze-trigger). Fixtures only: a made-up season, an in-memory
// Postgres with every migration, no request leaves the machine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { MODEL_VERSION, OWN_OUT_CHANCE, buildIndex, gammaP, gammaTail, impliedFromRow, lgamma, modelChance, nbLogPmf, nbTail, shareOf, teamCode, weekdayOf, type MGame, type Params, type Pos } from "./props-model.ts";
import { AMENDMENT_ID, FROZEN_KEY, freezeHash, gateFreeze, priceUnit } from "./freeze.server.ts";
import { GATE_PARAMS, GATE_PARAMS_HASH } from "./params.ts";
import { LEARN_INJURIES_2026 } from "./injuries-learn-2026.ts";
import { stacked } from "../props-gate.ts";

const fitScript = await import(new URL("../../../scripts/props-gate-fit.mjs", import.meta.url).href);

// ---- A made-up season: four teams, weeks 1 to 12, a fixed pseudo-random draw ----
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
const ROSTER: Array<[string, Pos, number, number]> = [["QB", "QB", 0.12, 0.0], ["RB1", "RB", 0.6, 0.1], ["RB2", "RB", 0.28, 0.05], ["WR1", "WR", 0.0, 0.3], ["WR2", "WR", 0.0, 0.22], ["TE1", "TE", 0.0, 0.18]];
function season(weeks = 12, seed = 7): { games: MGame[]; pos: Record<string, Pos> } {
  const r = rng(seed);
  const pos: Record<string, Pos> = {};
  const games: MGame[] = [];
  const teams = ["KC", "DEN", "LAR", "WSH"];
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
      const day = new Date(Date.UTC(2026, 8, 13 + 7 * (w - 1))).toISOString().slice(0, 10);
      games.push({ id: `g${w}-${home}`, week: w, home, away, date: day, lines });
    }
    void teams;
  }
  return { games, pos };
}

const P: Params = GATE_PARAMS;
const posOfFrom = (pos: Record<string, Pos>) => (pid: string) => pos[pid] ?? null;

test("special functions: log-gamma, the gamma tail and the negative binomial against known values", () => {
  assert.ok(Math.abs(lgamma(5) - Math.log(24)) < 1e-10);
  assert.ok(Math.abs(lgamma(0.5) - Math.log(Math.sqrt(Math.PI))) < 1e-10);
  // Gamma(1, s) is exponential: P(Y >= y) = exp(-y/s).
  assert.ok(Math.abs(gammaTail(1, 20, 30) - Math.exp(-1.5)) < 1e-10);
  // P(a, x) for a = 3, x = 2: 1 - e^-2 (1 + 2 + 2).
  assert.ok(Math.abs(gammaP(3, 2) - (1 - Math.exp(-2) * 5)) < 1e-10);
  assert.ok(Math.abs(gammaP(30, 40) + gammaTail(30, 1, 40) - 1) < 1e-12);
  let total = 0;
  for (let k = 0; k < 400; k++) total += Math.exp(nbLogPmf(k, 4.2, 6));
  assert.ok(Math.abs(total - 1) < 1e-9, "the pmf sums to 1");
  assert.ok(Math.abs(nbTail(4.2, 6, 0) - 1) < 1e-12);
  assert.ok(nbTail(4.2, 6, 5) < nbTail(4.2, 6, 4), "the tail falls along the ladder");
  // A very large size is close to Poisson: P(K >= 1) = 1 - e^-mean.
  assert.ok(Math.abs(nbTail(2, 1e7, 1) - (1 - Math.exp(-2))) < 1e-5);
});

test("the model reads only games before the unit's week: changing that week's and later box scores changes nothing", () => {
  const { games, pos } = season();
  const ask = (gs: MGame[]) => {
    const ix = buildIndex(gs, 9, "recyds");
    return modelChance(ix, P, { pid: "KC-WR1", team: "KC", pos: "WR", stat: "recyds", threshold: 60, implied: 24, outPids: new Set(), posOf: posOfFrom(pos) });
  };
  const before = ask(games);
  assert.equal(before.why, "priced");
  assert.ok(before.chance! > 0.01 && before.chance! < 0.99);
  const changed = games.map((g) => (g.week >= 9 ? { ...g, lines: g.lines.map((l) => ({ ...l, tgt: 99, rec: 99, recy: 999, ra: 99, ry: 999 })) } : g));
  assert.deepEqual(ask(changed), before);
  const ix = buildIndex(games, 9, "rush");
  assert.ok([...ix.team.values()].every((list) => list.every((x) => x.week < 9)));
  assert.equal(ix.beforeWeek, 9);
});

test("volume first: more implied points, more yards; the chance falls along the ladder; QBs priced on rushing only", () => {
  const { games, pos } = season();
  const ix = buildIndex(games, 10, "rush");
  const at = (implied: number | null, threshold: number) => modelChance(ix, P, { pid: "KC-RB1", team: "KC", pos: "RB", stat: "rush", threshold, implied, outPids: new Set(), posOf: posOfFrom(pos) }).chance!;
  assert.ok(at(30, 50) > at(null, 50) && at(null, 50) > at(15, 50), "carries rise with the team's implied points (gamma > 0)");
  assert.ok(at(null, 30) > at(null, 50) && at(null, 50) > at(null, 80));
  assert.equal(modelChance(buildIndex(games, 10, "recyds"), P, { pid: "KC-QB", team: "KC", pos: "QB", stat: "recyds", threshold: 10, implied: null, outPids: new Set(), posOf: posOfFrom(pos) }).chance, null);
  assert.equal(modelChance(ix, P, { pid: "KC-QB", team: "KC", pos: "QB", stat: "rush", threshold: 10, implied: null, outPids: new Set(), posOf: posOfFrom(pos) }).why, "priced");
  const two = buildIndex(games, 3, "rush");
  assert.equal(shareOf(two, "KC-RB1", "KC", P.decay), null, "fewer than three games for the team: off");
  assert.match(modelChance(two, P, { pid: "KC-RB1", team: "KC", pos: "RB", stat: "rush", threshold: 30, implied: null, outPids: new Set(), posOf: posOfFrom(pos) }).why, /fewer than 3/);
});

test("share-out: a listed-out same-position teammate raises the backup's chance on a Sunday, never on a Thursday; a listed-out player gets 0.02", () => {
  const { games, pos } = season();
  const ix = buildIndex(games, 10, "rush");
  const unit = { stat: "rush" as const, week: 10, player: "KC RB2 Player", threshold: 40, t6: null };
  const game10 = games.find((g) => g.week === 10 && (g.home === "KC" || g.away === "KC"))!;
  const sunday = game10.date!;
  assert.equal(weekdayOf(sunday), 0, "the made-up season plays on Sundays");
  const thursday = new Date(Date.parse(`${sunday}T12:00:00Z`) - 3 * 86400000).toISOString().slice(0, 10);
  const injuries = { "10|KC": [{ name: "KC RB1 Player", status: "Out" }] };
  const common = { ix, games, posOf: posOfFrom(pos), gameRows: new Map(), params: P };
  const none = priceUnit({ ...common, unit: { ...unit, kickoffDay: sunday }, injuries: {} });
  const out = priceUnit({ ...common, unit: { ...unit, kickoffDay: sunday }, injuries });
  assert.ok(out.model! > none.model! && out.shareOut && !none.shareOut);
  const thu = priceUnit({ ...common, games: games.map((g) => (g === game10 ? { ...g, date: thursday } : g)), unit: { ...unit, kickoffDay: thursday }, injuries });
  assert.equal(thu.model, none.model, "term off for a Thursday game");
  const self = priceUnit({ ...common, unit: { ...unit, player: "KC RB1 Player", kickoffDay: sunday }, injuries });
  assert.equal(self.model, OWN_OUT_CHANCE);
  assert.equal(priceUnit({ ...common, unit: { ...unit, player: "Nobody Here", kickoffDay: sunday }, injuries }).why, "name not matched");
});

test("game term: implied points only from a game row last written before T-6h", () => {
  const t6 = Date.parse("2026-11-15T12:00:00Z");
  const row = (made: string) => ({ made_at: made, detail: { homeImplied: 27.5, awayImplied: 20.5 } });
  assert.equal(impliedFromRow(row("2026-11-15T11:59:59Z"), true, t6), 27.5);
  assert.equal(impliedFromRow(row("2026-11-15T11:00:00Z"), false, t6), 20.5);
  assert.equal(impliedFromRow(row("2026-11-15T12:00:00Z"), true, t6), null, "written at the price time: off");
  assert.equal(impliedFromRow(row("2026-11-15T17:00:00Z"), true, t6), null, "rewritten after T-6h: off");
  assert.equal(impliedFromRow(null, true, t6), null);
  assert.equal(impliedFromRow({ made_at: "2026-11-15T10:00:00Z", detail: JSON.stringify({ homeImplied: null }) }, true, t6), null);
  assert.equal(teamCode("LA"), "LAR");
  assert.equal(teamCode("WAS"), "WSH");
  assert.equal(teamCode("KC"), "KC");
});

// ---- The freeze routes, on an in-memory Postgres ----

const learnDay = (w: number) => new Date(Date.UTC(2026, 8, 13 + 7 * (w - 1))).toISOString().slice(0, 10);
async function seeded(): Promise<{ sql: Sql; queries: string[] }> {
  const db = await migratedDb();
  const queries: string[] = [];
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    queries.push(strings.join("?"));
    return (db as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)(strings, ...values);
  }) as unknown as Sql;
  (sql as unknown as { query: unknown }).query = (db as unknown as { query: unknown }).query;
  const r = rng(11);
  let i = 0;
  const put = (week: number, phase: string, player: string, stat: string, result: string, extra: Record<string, unknown> = {}) => {
    i += 1;
    const day = learnDay(week);
    const detail = { registerId: "2026-12-02-props-model-gate", game: `G${week}`, stat, player, season: 2026, week, phase, kickoffDay: day, threshold: stat === "rec" ? 4 : 50, crowd: 0.3 + 0.4 * r(), wide: false, t6: `${day}T11:00:00.000Z`, ...extra };
    return db.query("insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('props-gate', $1, 'T-6h', now(), $2, $3::jsonb, now(), $4, $5::jsonb)", [`G${week}|${stat}|${player}|${i}`, detail.crowd, JSON.stringify(detail), result === "yes" ? true : result === "no" ? false : null, JSON.stringify({ result })]);
  };
  for (const w of [9, 10, 11, 12]) for (const t of ["KC", "DEN"]) for (const [slot, , ,] of ROSTER) {
    await put(w, "learn", `${t} ${slot} Player`, slot.startsWith("QB") || slot.startsWith("RB") ? "rush" : "recyds", r() < 0.5 ? "yes" : "no");
    if (!slot.startsWith("QB")) await put(w, "learn", `${t} ${slot} Player`, "rec", r() < 0.5 ? "yes" : "no");
  }
  await put(10, "learn", "KC WR1 Player", "recyds", "scalar");
  await put(11, "learn", "KC WR2 Player", "rec", "yes", { wide: true, crowd: null });
  // Exam rows that must never be read (the gate's freezer writes none before the freeze; planted here to prove it).
  for (const w of [13, 14]) await put(w, "exam", "KC RB1 Player", "rush", "yes", { crowd: 0.01 });
  await db.query("insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('game', 'g9-KC', 'line', now(), 0.6, $1::jsonb)", [JSON.stringify({ homeImplied: 25, awayImplied: 21 })]);
  await db.query("update estimates set made_at = $1 where kind = 'game'", [`${learnDay(9)}T09:00:00Z`]);
  return { sql, queries };
}

test("dry route: fits b on the LEARN units only, prints b, n and the hash, writes nothing; exam, wide and part-value units never enter", async () => {
  const { sql, queries } = await seeded();
  const { games, pos } = season();
  const seasonRec = { year: 2026, pos, games };
  const a = await gateFreeze(sql, { write: false, season: seasonRec });
  assert.equal(a.ok, true);
  assert.equal(a.wrote, false);
  assert.equal(a.amendment, AMENDMENT_ID);
  assert.equal(a.version, MODEL_VERSION);
  assert.equal(a.paramsHash, GATE_PARAMS_HASH);
  const n = a.n as number;
  assert.equal(n, 4 * 2 * (ROSTER.length + ROSTER.length - 1), "every yes/no LEARN unit with a usable quote");
  assert.deepEqual(a.leftOut, { wide: 1, noQuote: 0, partValue: 1, unsettled: 0, notLearn: 0 });
  assert.ok(typeof a.b === "number" && (a.b as number) >= 0 && (a.b as number) <= 0.5);
  assert.match(String(a.hash), /^[0-9a-f]{64}$/);
  assert.ok((a.priced as number) > 0 && (a.priced as number) <= n);
  assert.equal((a.gameTerm as { on: number }).on > 0, true, "the week 9 KC game row was written before T-6h");
  // The only unit query asks for phase learn and weeks 9-12; nothing was written.
  const unitQ = queries.filter((q) => q.includes("kind = 'props-gate'"));
  assert.equal(unitQ.length, 1);
  assert.match(unitQ[0], /detail->>'phase' = 'learn'/);
  assert.match(unitQ[0], /detail->>'week' in \('9', '10', '11', '12'\)/);
  assert.ok(!queries.some((q) => /insert|update|delete/i.test(q)), "the dry route writes nothing");
  const [kv] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${FROZEN_KEY}`;
  assert.equal(kv.n, 0);
  // Deterministic: the same store gives the same b and hash.
  const again = await gateFreeze(sql, { write: false, season: seasonRec });
  assert.equal(again.hash, a.hash);
  assert.equal(again.b, a.b);
});

test("write route: stores kv props-gate-frozen once with the freezer's fields; a second call refuses before reading any unit", async () => {
  const { sql, queries } = await seeded();
  const { games, pos } = season();
  const seasonRec = { year: 2026, pos, games };
  const dry = await gateFreeze(sql, { write: false, season: seasonRec });
  const w = await gateFreeze(sql, { write: true, season: seasonRec, now: Date.parse("2026-12-27T00:05:00Z") });
  assert.equal(w.ok, true);
  assert.equal(w.wrote, true);
  assert.equal(w.hash, dry.hash, "the write freezes what the dry route printed");
  const [row] = await sql<{ value: Record<string, unknown> }>`select value from kv where key = ${FROZEN_KEY}`;
  const v = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  // The gate's freezer opens the exam weeks when frozenAt is a string and b a number (props-gate.server.ts frozenAt).
  assert.equal(typeof v.frozenAt, "string");
  assert.equal(v.frozenAt, "2026-12-27T00:05:00.000Z");
  assert.equal(v.b, w.b);
  assert.equal(v.hash, w.hash);
  assert.equal(v.paramsHash, GATE_PARAMS_HASH);
  const seen = queries.length;
  const second = await gateFreeze(sql, { write: true, season: seasonRec });
  assert.equal(second.ok, false);
  assert.equal(second.wrote, false);
  assert.match(String(second.refused), /already frozen/);
  assert.equal(queries.length - seen, 1, "refused on the kv read alone: no unit is read");
  const [after] = await sql<{ value: Record<string, unknown> }>`select value from kv where key = ${FROZEN_KEY}`;
  assert.deepEqual(after.value, row.value, "never rewritten");
  // A dry call after the freeze still writes nothing and names the stored row.
  const later = await gateFreeze(sql, { write: false, season: seasonRec });
  assert.equal(later.wrote, false);
  assert.ok(later.storedBefore);
});

test("the hash moves with b, a unit's chance or the params, and not with row order", () => {
  const u = (s: string, model: number | null) => ({ subject: s, game: "G", stat: "rush" as const, week: 9, crowd: 0.5, yes: true, model, why: "priced", gameTerm: false, shareOut: false });
  const h = freezeHash("p", 0.1, [u("a", 0.4), u("b", null)]);
  assert.equal(freezeHash("p", 0.1, [u("b", null), u("a", 0.4)]), h);
  assert.notEqual(freezeHash("p", 0.11, [u("a", 0.4), u("b", null)]), h);
  assert.notEqual(freezeHash("p", 0.1, [u("a", 0.41), u("b", null)]), h);
  assert.notEqual(freezeHash("q", 0.1, [u("a", 0.4), u("b", null)]), h);
  assert.ok(Math.abs(stacked(0.4, 0.4, 0.5) - 0.4) < 1e-12, "a unit the model cannot price is the crowd");
});

test("the committed model: params.ts equals data/props-gate-model.json, the hash recomputes, and b is either not yet frozen or the one freeze recorded on 2026-12-26", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../data/props-gate-model.json", import.meta.url), "utf8"));
  assert.deepEqual(doc.params, GATE_PARAMS);
  assert.equal(doc.paramsHash, GATE_PARAMS_HASH);
  assert.equal(fitScript.paramsHash(GATE_PARAMS), GATE_PARAMS_HASH);
  assert.equal(doc.version, MODEL_VERSION);
  // Recorded once by props-gate-fit.mjs --record after the kv write; never changed after.
  if (doc.frozenAt === null) assert.equal(doc.b, null);
  else {
    assert.equal(doc.frozenAt, "2026-12-26T07:31:08.511Z");
    assert.equal(doc.b, 0.06767989503959435);
    assert.equal(doc.frozenN, 1792);
    assert.equal(doc.frozenHash, "b7a466ed14430478901ce6433cd40a1878c3f5b7006c4cf380af78ea4314eb91");
  }
  for (const v of [P.decay, P.rho, P.gamma.carries, P.gamma.targets, P.leagueImplied]) assert.ok(Number.isFinite(v));
  for (const s of ["rush", "recyds", "rec"] as const) for (const x of Object.values(P.dispersion[s])) assert.ok(Number.isFinite(x) && x! > 0 && x! < 500, "no dispersion on the search's edge");
  for (const s of ["rush", "recyds", "rec"] as const) for (const x of Object.values(P.eff[s])) assert.ok(Number.isFinite(x!.k) && x!.mean > 0);
  // The 2025 check is a report: each stat's model Brier is a number.
  for (const s of ["rush", "recyds", "rec"]) assert.ok(Number.isFinite(doc.check2025[s].modelBrier));
});

test("the LEARN injury lists hold weeks 9 to 12 only, in the season file's team codes", () => {
  const keys = Object.keys(LEARN_INJURIES_2026);
  assert.ok(keys.length > 50);
  for (const k of keys) {
    const [w, team] = k.split("|");
    assert.ok(["9", "10", "11", "12"].includes(w), k);
    assert.ok(team !== "LA" && team !== "WAS", k);
    for (const r of LEARN_INJURIES_2026[k]) assert.match(r.status, /^(Out|Doubtful)$/);
  }
  const csv = ["season,game_type,team,week,full_name,report_status", "2026,REG,LA,9,A B,Out", "2026,REG,KC,13,C D,Out", "2026,REG,KC,12,E F,Questionable", "2025,REG,KC,10,G H,Out", "2026,REG,WAS,12,I J,Doubtful"].join("\n");
  assert.deepEqual(fitScript.learnInjuries(csv), { "12|WSH": [{ name: "I J", status: "Doubtful" }], "9|LAR": [{ name: "A B", status: "Out" }] });
});

test("the fit on a made-up season gives finite parameters and the 2025-style check scores every stat", () => {
  const { games, pos } = season(14, 3);
  const S = { season: 2024, games, pos, implied: new Map(games.flatMap((g) => [[`${g.id}|${g.home}`, 24], [`${g.id}|${g.away}`, 20]] as Array<[string, number]>)), sunday: new Map(games.map((g) => [g.id, true])), out: new Map() };
  const f = fitScript.fit(S);
  assert.equal(f.params.version, MODEL_VERSION);
  assert.ok(f.params.decay >= 0.5 && f.params.decay <= 1);
  for (const s of ["rush", "recyds", "rec"]) for (const x of Object.values(f.params.dispersion[s])) assert.ok(Number.isFinite(x as number) && (x as number) > 0);
  const c = fitScript.check(S, f.params);
  for (const s of ["rush", "recyds", "rec"]) assert.ok(c[s].n > 0 && Number.isFinite(c[s].modelBrier));
});
