// models7 (prediction models round 7, 2026-12-25): the one-time freeze of the props gate's model and b, register entry
// 2026-12-25-models7-props-gate-freeze-trigger (amending 2026-12-02-props-model-gate).
//
//   /api/jobs?mode=models7-gate-freeze&dry=1     fits b on the LEARN units and prints b, n and the hash; writes nothing
//   /api/jobs?mode=models7-gate-freeze&write=1   the same fit, then writes kv "props-gate-frozen" once; refuses if the
//                                                row already exists (before fitting) or appears meanwhile (insert, on
//                                                conflict do nothing)
//
// WHAT IS READ: this site's own store only, no outside host. (1) The gate's frozen units, ONLY rows whose phase is
// "learn" and whose season and week are 2026 weeks 9 to 12 (the SQL filter; every row is checked again with phaseOf).
// No EXAM unit is selected: the gate's freezer reads no exam week until kv "props-gate-frozen" exists, and this route
// is what writes that row. (2) The season's box scores (loadNflSeason: the newer of the site's file and the database
// copy); the model reads only games of weeks strictly before each unit's week. (3) The site's own "game" ledger rows of
// the LEARN weeks' games, used only when last written before the unit's T-6h. (4) nflverse's injury lists of weeks 9 to
// 12, committed in injuries-learn-2026.ts.
// Part-value ("scalar") units, wide quotes and unpriced units are counted and left out of the fit.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test runs this file; the season loader is lazy.
import { createHash } from "node:crypto";
import type { Sql } from "../db.ts";
import { B_CAP, LEARN_WEEKS, REGISTER_ID, fitB, phaseOf, stacked } from "../props-gate.ts";
import { nameKey } from "../props-book-line.ts";
import type { Stat } from "../props-score.ts";
import { MODEL_VERSION, buildIndex, impliedFromRow, modelChance, teamCode, weekdayOf, type Index, type MGame, type Params, type Pos } from "./props-model.ts";
import { GATE_PARAMS, GATE_PARAMS_HASH } from "./params.ts";
import { LEARN_INJURIES_2026 } from "./injuries-learn-2026.ts";

export const AMENDMENT_ID = "2026-12-25-models7-props-gate-freeze-trigger";
export const FROZEN_KEY = "props-gate-frozen";
const STATS: Stat[] = ["rush", "recyds", "rec"];

type SeasonLike = { year: number; pos: Record<string, string>; games: Array<MGame & { qb?: { home?: { pid: string }; away?: { pid: string } } }> };
type Injuries = Record<string, Array<{ name: string; status: string }>>;

export type FreezeOpts = { write: boolean; now?: number; season?: SeasonLike; params?: Params; paramsHash?: string; injuries?: Injuries };

export type FreezeUnit = { subject: string; game: string; stat: Stat; week: number; crowd: number; yes: boolean; model: number | null; why: string; gameTerm: boolean; shareOut: boolean };

const asObj = (v: unknown): Record<string, unknown> => {
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const bump = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);

async function storedFreeze(sql: Sql): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${FROZEN_KEY}`;
  return row ? asObj(row.value) : null;
}

/** The hash a freeze is known by: version, params hash, b and every fitted unit's crowd, outcome and model chance. */
export function freezeHash(paramsHash: string, b: number, units: FreezeUnit[]): string {
  const rows = [...units].sort((a, c) => a.subject.localeCompare(c.subject)).map((u) => [u.subject, u.crowd.toFixed(6), u.yes ? 1 : 0, u.model == null ? null : u.model.toFixed(9)]);
  return createHash("sha256").update(JSON.stringify({ registerId: REGISTER_ID, amendment: AMENDMENT_ID, version: MODEL_VERSION, paramsHash, b: b.toFixed(9), rows })).digest("hex");
}

/** Everything the model needs for one LEARN unit, from the season record and the stored game rows. Pure. */
export function priceUnit(args: {
  unit: { stat: Stat; week: number; player: string; threshold: number; kickoffDay: string; t6: string | null };
  ix: Index;
  games: SeasonLike["games"];
  posOf: (pid: string) => Pos | null;
  gameRows: Map<string, { made_at: string | Date; detail: unknown }>;
  injuries: Injuries;
  params: Params;
}): { model: number | null; why: string; gameTerm: boolean; shareOut: boolean } {
  const { unit, ix } = args;
  const key = nameKey(unit.player);
  // Who the player is comes from games before the week only: never from the week's own box score.
  const pids = [...ix.names].filter(([, n]) => nameKey(n.name) === key).map(([pid]) => pid);
  const day = Date.parse(`${unit.kickoffDay}T12:00:00Z`);
  const gameOf = (team: string) => args.games.find((g) => g.week === unit.week && (g.home === team || g.away === team) && (!g.date || Math.abs(Date.parse(`${g.date}T12:00:00Z`) - day) <= 1.5 * 86400000));
  const matched = pids.filter((pid) => gameOf(ix.names.get(pid)!.team));
  if (matched.length !== 1) return { model: null, why: matched.length ? "name matches more than one player" : pids.length ? "no game for the player's team that day" : "name not matched", gameTerm: false, shareOut: false };
  const pid = matched[0];
  const team = ix.names.get(pid)!.team;
  const pos = args.posOf(pid);
  if (!pos) return { model: null, why: "no position", gameTerm: false, shareOut: false };
  const g = gameOf(team)!;
  const priceTime = unit.t6 ? Date.parse(unit.t6) : NaN;
  const implied = Number.isFinite(priceTime) ? impliedFromRow(args.gameRows.get(g.id), g.home === team, priceTime) : null;
  const outPids = new Set<string>();
  if (weekdayOf(unit.kickoffDay) === 0) {
    const listed = new Set((args.injuries[`${unit.week}|${team}`] ?? []).map((r) => nameKey(r.name)));
    for (const [p, n] of ix.names) if (n.team === team && listed.has(nameKey(n.name))) outPids.add(p);
  }
  const r = modelChance(ix, args.params, { pid, team, pos, stat: unit.stat, threshold: unit.threshold, implied, outPids, posOf: args.posOf });
  return { model: r.chance, why: r.why, gameTerm: implied != null, shareOut: (r.shareOut ?? 0) > 0 };
}

/** The dry and write routes. Never throws on a refusal; a database error propagates to the route. */
export async function gateFreeze(sql: Sql, opts: FreezeOpts): Promise<Record<string, unknown>> {
  const params = opts.params ?? GATE_PARAMS;
  const paramsHash = opts.paramsHash ?? GATE_PARAMS_HASH;
  const injuries = opts.injuries ?? LEARN_INJURIES_2026;
  const base = { registerId: REGISTER_ID, amendment: AMENDMENT_ID, version: MODEL_VERSION, mode: opts.write ? "write" : "dry", paramsHash };
  const before = await storedFreeze(sql);
  if (opts.write && before) return { ok: false, ...base, wrote: false, refused: "already frozen: kv props-gate-frozen exists and is never rewritten", stored: before };
  const rows = await sql<{ subject: string; quoted: number | null; detail: unknown; outcome: unknown }>`
    select subject, quoted, detail, outcome from estimates
    where kind = 'props-gate' and detail->>'phase' = 'learn' and detail->>'season' = '2026' and detail->>'week' in ('9', '10', '11', '12')
    order by subject`;
  const leftOut = { wide: 0, noQuote: 0, partValue: 0, unsettled: 0, notLearn: 0 };
  const candidates: Array<{ subject: string; game: string; stat: Stat; week: number; player: string; threshold: number; kickoffDay: string; t6: string | null; crowd: number; yes: boolean }> = [];
  for (const r of rows) {
    const d = asObj(r.detail);
    const o = asObj(r.outcome);
    const season = Number(d.season);
    const week = Number(d.week);
    // Checked again here: nothing but a LEARN unit is ever read into the fit.
    if (phaseOf(season, week) !== "learn" || !LEARN_WEEKS.includes(week)) {
      leftOut.notLearn += 1;
      continue;
    }
    const result = typeof o.result === "string" ? o.result : null;
    if (d.wide === true) leftOut.wide += 1;
    else if (d.crowd == null || !Number.isFinite(Number(d.crowd))) leftOut.noQuote += 1;
    else if (result !== "yes" && result !== "no") {
      if (result && result !== "unsettled") leftOut.partValue += 1;
      else leftOut.unsettled += 1;
    } else candidates.push({ subject: r.subject, game: String(d.game ?? ""), stat: d.stat as Stat, week, player: String(d.player ?? ""), threshold: Number(d.threshold), kickoffDay: String(d.kickoffDay ?? ""), t6: typeof d.t6 === "string" ? d.t6 : null, crowd: Number(d.crowd), yes: result === "yes" });
  }
  const season = opts.season ?? ((await (await import("../nfl-season.server.ts")).loadNflSeason({ sql })) as unknown as SeasonLike);
  if (season.year !== 2026) return { ok: false, ...base, wrote: false, refused: `the season record is ${season.year}, not 2026` };
  const qbs = new Set(season.games.flatMap((g) => [g.qb?.home?.pid, g.qb?.away?.pid]).filter((p): p is string => !!p));
  const posOf = (pid: string): Pos | null => (season.pos[pid] === "RB" || season.pos[pid] === "WR" || season.pos[pid] === "TE" ? (season.pos[pid] as Pos) : qbs.has(pid) ? "QB" : null);
  const games = season.games.map((g) => ({ ...g, home: teamCode(g.home), away: teamCode(g.away), lines: g.lines.map((l) => ({ ...l, team: teamCode(l.team) })) }));
  const ids = games.filter((g) => LEARN_WEEKS.includes(g.week)).map((g) => g.id);
  const gameRows = new Map<string, { made_at: string | Date; detail: unknown }>();
  if (ids.length) for (const r of await sql<{ subject: string; made_at: string | Date; detail: unknown }>`select subject, made_at, detail from estimates where kind = 'game' and slot = 'line' and subject = any(${ids})`) gameRows.set(r.subject, r);
  const indexes = new Map<string, Index>();
  const ixOf = (stat: Stat, week: number) => {
    const k = `${stat}|${week}`;
    if (!indexes.has(k)) indexes.set(k, buildIndex(games, week, stat));
    return indexes.get(k)!;
  };
  const units: FreezeUnit[] = [];
  const off: Record<string, number> = {};
  const byWeek: Record<string, number> = {};
  const byStat: Record<string, number> = {};
  for (const c of candidates) {
    if (!STATS.includes(c.stat)) continue;
    const p = priceUnit({ unit: c, ix: ixOf(c.stat, c.week), games, posOf, gameRows, injuries, params });
    if (p.model == null) bump(off, p.why);
    bump(byWeek, `w${c.week}`);
    bump(byStat, c.stat);
    units.push({ subject: c.subject, game: c.game, stat: c.stat, week: c.week, crowd: c.crowd, yes: c.yes, model: p.model, why: p.why, gameTerm: p.gameTerm, shareOut: p.shareOut });
  }
  // A unit the model cannot price keeps stacked = crowd (what b = 0 gives); it adds nothing to the fit's choice of b.
  const b = fitB(units.map((u) => ({ crowd: u.crowd, model: u.model ?? u.crowd, yes: u.yes })));
  const hash = freezeHash(paramsHash, b, units);
  const priced = units.filter((u) => u.model != null);
  const brier = (f: (u: FreezeUnit) => number) => (units.length ? units.reduce((s, u) => s + (f(u) - (u.yes ? 1 : 0)) ** 2, 0) / units.length : null);
  const report = {
    ...base,
    b,
    bCap: B_CAP,
    n: units.length,
    priced: priced.length,
    offByReason: off,
    gameTerm: { on: units.filter((u) => u.gameTerm).length, off: units.filter((u) => !u.gameTerm).length },
    shareOutUnits: units.filter((u) => u.shareOut).length,
    ownOut: units.filter((u) => u.why === "listed out").length,
    leftOut,
    byWeek,
    byStat,
    // In-sample on the units b was fitted on: a description of the fit, never a result of the gate.
    learnInSample: { crowdBrier: brier((u) => u.crowd), stackedBrier: brier((u) => stacked(u.crowd, u.model ?? u.crowd, b)), note: "in-sample on the LEARN units b was fitted on; not the gate's test" },
    hash,
    storedBefore: before,
  };
  if (!opts.write) return { ok: true, ...report, wrote: false };
  const frozenAt = new Date(opts.now ?? Date.now()).toISOString();
  const value = { frozenAt, b, version: MODEL_VERSION, registerId: REGISTER_ID, amendment: AMENDMENT_ID, paramsHash, hash, n: units.length, priced: priced.length };
  const wrote = await sql<{ key: string }>`insert into kv (key, value, at) values (${FROZEN_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do nothing returning key`;
  if (!wrote.length) return { ok: false, ...report, wrote: false, refused: "already frozen: another call wrote kv props-gate-frozen first", stored: await storedFreeze(sql) };
  return { ok: true, ...report, wrote: true, frozenAt };
}
