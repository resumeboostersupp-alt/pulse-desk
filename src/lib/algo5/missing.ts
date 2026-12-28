// algo5 (the learning engine, round 5 of 175): which stored input that our chance does not use separates our misses,
// pure. Register 2026-12-28-algo5-missing-input-nightly-read (miss-v1), whose rule this file carries:
//   unit: a Props team-game and stat, or a Weather station-day and kind; its miss is the mean of (happened - ours) over
//     its rows, signed so that plus means more yards, catches or degrees than we said;
//   input: its value as known at the unit's first write (games 18 hours after kickoff, readings two days old);
//   statistic: |rank correlation| of input and miss; 1,999 seeded shuffles move the input between whole blocks (a
//     team-game; a due day); Holm over every cell and input of the night, a thin pair counting as p = 1.
// What it returns for the store is names and counts: never a size or a direction, so no chance can be tuned on it.
//
// IMPORTS: relative ".ts" paths and types, so the node test runs this file.
import type { Row } from "../algo1/scan.ts";
import { inCell } from "../algo1/scan.ts";
import { statOfTicker } from "../bp2/scoreboard.ts";
import { gameOf, tickerDate } from "../algo3/clv.ts";
import { spellingsBoth } from "../team-spellings.ts";
import { nameKey } from "../nfl-role-news.ts";
import type { GameRec, Line } from "../nfl-model.ts";
import { heldInputs, missRule as M, SERIES_READING } from "./params.ts";

/** A scored first row with its write time and the contract's label ("AJ Barner 3+ rec", "41° to 42°"). */
export type MissRow = Row & { made: string; label: string };
export type Unit = { block: string; unit: string; day: string; miss: number; x: Record<string, number | null> };
export type Reading = { high: number | null; low: number | null; precip: number | null };
export type Season = { pos: Record<string, string>; games: GameRec[] };

const H = 3600_000;
const DAY = 86_400_000;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const PROPS_INPUTS = ["opponent allowed by position", "opponent's plays", "own rest days", "opponent's rest days", "home", "roofed stadium"] as const;
export const WEATHER_INPUTS = ["rain over 14 days", "the newest reading against the week's", "the week's day-to-day swing", "the day's place in the year"] as const;

const STAT_COL: Record<string, (l: Line) => number> = { "rushing yards": (l) => l.ry, "receiving yards": (l) => l.recy, receptions: (l) => l.rec };
const kick = (g: GameRec) => Date.parse(g.kickoff ?? `${g.date}T18:00:00Z`);

/** What the rows of one read ask of the season file again and again, kept while that season is held (algo10). */
type Kept = { game: Map<string, GameRec | null>; known: Map<string, GameRec[]>; pid: Map<GameRec[], Map<string, string>>; x: Map<GameRec[], Map<string, number>> };
const keptOf = new WeakMap<Season, Kept>();
function keptFor(season: Season): Kept {
  const k = keptOf.get(season) ?? { game: new Map(), known: new Map(), pid: new Map(), x: new Map() };
  keptOf.set(season, k);
  return k;
}
function getOr<K, V>(m: Map<K, V>, k: K, make: () => V): V {
  if (!m.has(k)) m.set(k, make());
  return m.get(k) as V;
}
/** The games known at a write, before the game's own week: one list for every write that knew the same games. */
function knownAt(season: Season, k: Kept, made: string, week: number): GameRec[] {
  const at = Date.parse(made);
  const games = season.games.filter((q) => kick(q) + M.gameKnownHours * H <= at && q.week < week);
  return getOr(k.known, games.map((q) => q.id).join(), () => games);
}

/** The two teams of a game segment ("26DEC25LARSEA") in the season file's spelling, or null. */
function gameFor(season: Season, seg: string): GameRec | null {
  const at = tickerDate(seg);
  const teams = seg.slice(7);
  if (at == null) return null;
  return season.games.find((g) => Math.abs(kick(g) - (at + 20 * H)) <= 36 * H && spellingsBoth(g.away).some((a) => spellingsBoth(g.home).some((h) => teams === a + h))) ?? null;
}

/** Every input of one Props row at its write, or null when the game or the player's side is not in the season file. */
export function propsInputs(season: Season, row: Pick<MissRow, "t" | "made" | "label">): { team: string; stat: string; x: Record<string, number | null> } | null {
  const stat = statOfTicker(row.t);
  const col = STAT_COL[stat];
  const k = keptFor(season);
  const seg = gameOf(row.t);
  const g = getOr(k.game, seg, () => gameFor(season, seg));
  const who = row.t.split("-")[2] ?? "";
  if (!col || !g) return null;
  const team = [g.home, g.away].filter((t) => spellingsBoth(t).some((s) => who.startsWith(s)));
  // Two team codes can both start the segment (LA and LAC): the longer spelling wins.
  const longest = (t: string) => Math.max(...spellingsBoth(t).filter((s) => who.startsWith(s)).map((s) => s.length));
  const own = team.sort((a, b) => longest(b) - longest(a))[0];
  if (!own) return null;
  const opp = own === g.home ? g.away : g.home;
  const known = knownAt(season, k, row.made, g.week);
  const of = (t: string) => known.filter((q) => q.home === t || q.away === t);
  const his = of(opp);
  const rest = (t: string) => (of(t).length ? Math.round((kick(g) - Math.max(...of(t).map(kick))) / DAY) : null);
  const key = nameKey(row.label.replace(/\s+\d+\+.*$/, ""));
  // The newest line of a name in a team wins, as the search from the end did.
  const pid = getOr(k.pid, known, () => new Map(known.flatMap((q) => q.lines).map((l) => [`${l.team}|${nameKey(l.name)}`, l.pid] as const))).get(`${own}|${key}`);
  const pos = pid ? season.pos[pid] : undefined;
  const against = (pick: (l: Line) => number, t: string, among: GameRec[]) => mean(among.map((q) => q.lines.filter((l) => l.team !== t).reduce((s, l) => s + pick(l), 0)));
  const enough = his.length >= 3;
  const ofPos = (l: Line) => (season.pos[l.pid] === pos ? col(l) : 0);
  // These depend only on which games are known: read once per set of known games, position (or side) and stat.
  const memo = getOr(k.x, known, () => new Map<string, number>());
  const league = enough && pos ? getOr(memo, `league|${pos}|${stat}`, () => mean(known.flatMap((q) => [q.home, q.away].map((t) => against(ofPos, t, [q]))))) : 0;
  return {
    team: own, stat,
    x: {
      "opponent allowed by position": enough && pos ? getOr(memo, `pos|${opp}|${pos}|${stat}`, () => against(ofPos, opp, his)) / Math.max(1e-9, league) : null,
      "opponent's plays": enough ? getOr(memo, `plays|${opp}`, () => against((l) => l.ra + l.tgt, opp, his)) : null,
      "own rest days": rest(own),
      "opponent's rest days": rest(opp),
      home: own === g.home ? 1 : 0,
      "roofed stadium": g.indoor ? 1 : 0,
    },
  };
}

/** Every input of one station-day at its write. `days`: the station's finished days by ISO day. */
export function weatherInputs(days: ReadonlyMap<string, Reading>, kind: "high" | "low", made: string, target: number): Record<string, number | null> {
  const last = Date.parse(`${made.slice(0, 10)}T00:00:00Z`) - M.readingAgeDays * DAY;
  const back = (n: number) => days.get(isoDay(last - n * DAY));
  const rain = Array.from({ length: 14 }, (_, i) => back(i)?.precip).filter((v): v is number => v != null);
  const week = Array.from({ length: 7 }, (_, i) => back(i)?.[kind] ?? null);
  const have = week.filter((v): v is number => v != null);
  const steps = week.slice(1).flatMap((v, i) => (v != null && week[i] != null ? [Math.abs(v - (week[i] as number))] : []));
  return {
    "rain over 14 days": rain.length >= 12 ? rain.reduce((a, b) => a + b, 0) / rain.length : null,
    "the newest reading against the week's": week[0] != null && have.length >= 5 ? week[0] - mean(have) : null,
    "the week's day-to-day swing": steps.length >= 5 ? mean(steps) : null,
    // Sixty days never hold the same date twice, so the day count orders them as their place in the year does.
    "the day's place in the year": Math.round(target / DAY),
  };
}

/** A Weather contract's middle degree from its label, and whether it is an end range. */
export function degreesOf(label: string): { mid: number; end: -1 | 0 | 1 } | null {
  const ns = [...label.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (!ns.length) return null;
  if (/below|under|less/i.test(label)) return { mid: ns[0], end: -1 };
  if (/above|over|more|greater/i.test(label)) return { mid: ns[0], end: 1 };
  return ns.length >= 2 ? { mid: (ns[0] + ns[1]) / 2, end: 0 } : null;
}

/** Units of one group from its scored rows. */
export function propsUnits(rows: MissRow[], season: Season, inputs: (r: MissRow) => ReturnType<typeof propsInputs> = (r) => propsInputs(season, r)): Unit[] {
  const by = new Map<string, { block: string; day: string; miss: number[]; xs: Array<Record<string, number | null>> }>();
  for (const r of rows) {
    const p = inputs(r);
    if (!p) continue;
    const block = `${gameOf(r.t)}|${p.team}`;
    const u = by.get(`${block}|${p.stat}`) ?? { block, day: r.day, miss: [], xs: [] };
    u.miss.push(r.y - r.o);
    u.xs.push(p.x);
    by.set(`${block}|${p.stat}`, u);
  }
  return [...by].map(([unit, u]) => ({ block: u.block, unit, day: u.day, miss: mean(u.miss), x: Object.fromEntries(PROPS_INPUTS.map((k) => {
    const v = u.xs.map((x) => x[k]).filter((n): n is number => n != null);
    return [k, v.length ? mean(v) : null];
  })) }));
}

export function weatherUnits(rows: MissRow[], store: ReadonlyMap<string, ReadonlyMap<string, Reading>>): Unit[] {
  const by = new Map<string, MissRow[]>();
  for (const r of rows) if (SERIES_READING[r.t.split("-")[0]]) by.set(r.t.split("-").slice(0, 2).join("-"), [...(by.get(r.t.split("-").slice(0, 2).join("-")) ?? []), r]);
  const out: Unit[] = [];
  for (const [unit, rs] of by) {
    const { station, kind } = SERIES_READING[unit.split("-")[0]];
    const target = tickerDate(unit.split("-")[1]);
    const cs = rs.flatMap((r) => {
      const d = degreesOf(r.label);
      return d ? [{ r, d }] : [];
    });
    const weight = cs.reduce((s, c) => s + c.r.o, 0);
    if (target == null || !(weight > 0)) continue;
    // The degree our own chances centre on: a range above it that happened means warmer than we said, below it colder.
    const centre = cs.reduce((s, c) => s + c.r.o * c.d.mid, 0) / weight;
    const signed = cs.flatMap(({ r, d }) => {
      const s = d.end || Math.sign(d.mid - centre);
      return s ? [s * (r.y - r.o)] : [];
    });
    if (!signed.length) continue;
    const made = rs.reduce((m, r) => (r.made < m ? r.made : m), rs[0].made);
    out.push({ block: rs[0].day, unit, day: rs[0].day, miss: mean(signed), x: weatherInputs(store.get(station) ?? new Map(), kind, made, target) });
  }
  return out;
}

const ranks = (xs: number[]) => {
  const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j++;
    for (let k = i; k < j; k++) out[order[k][1]] = (i + j - 1) / 2;
    i = j;
  }
  return out;
};
/** Rank correlation's sum over the first n of a and b. */
function corr(a: ArrayLike<number>, b: ArrayLike<number>, n: number = a.length): number {
  if (n < 3) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    ab += x * y; aa += x * x; bb += y * y;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A seed from words (FNV-1a), so a night's read gives the same answer whenever it is asked. */
const seedOf = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** How many of the shuffles tie the input to the misses at least as strongly as the real order does. */
export function shuffleTest(us: Array<{ block: string; slot: string; miss: number; v: number }>, seed: string, shuffles: number = M.shuffles): { asStrong: number; p: number } {
  const [rm, rv] = [ranks(us.map((u) => u.miss)), ranks(us.map((u) => u.v))];
  const real = Math.abs(corr(rv, rm));
  // Blocks and slots by number: the shuffles run a thousand times a pair, inside a collector step.
  const blocks = [...new Set(us.map((u) => u.block))].sort();
  const slots = [...new Set(us.map((u) => u.slot))].sort();
  const [nb, ns] = [new Map(blocks.map((x, i) => [x, i])), new Map(slots.map((x, i) => [x, i]))];
  const where = us.map((u) => [nb.get(u.block) as number, ns.get(u.slot) as number] as const);
  const at = new Float64Array(blocks.length * slots.length).fill(NaN);
  where.forEach(([b, k], i) => (at[b * slots.length + k] = rv[i]));
  const rnd = mulberry32(seedOf(seed));
  // algo10: the same sums in the same order over two kept arrays, so every count is the one the grown arrays gave.
  const [block, slot] = [Int32Array.from(where, (w) => w[0]), Int32Array.from(where, (w) => w[1])];
  const [a, b] = [new Float64Array(us.length), new Float64Array(us.length)];
  let asStrong = 0;
  for (let s = 0; s < shuffles; s++) {
    const to = blocks.map((_, i) => i);
    for (let i = to.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [to[i], to[j]] = [to[j], to[i]];
    }
    let n = 0;
    for (let i = 0; i < block.length; i++) {
      const v = at[to[block[i]] * slots.length + slot[i]];
      if (!Number.isNaN(v)) { a[n] = v; b[n++] = rm[i]; }
    }
    if (Math.abs(corr(a, b, n)) >= real - 1e-12) asStrong++;
  }
  return { asStrong, p: (1 + asStrong) / (1 + shuffles) };
}

/** What the store keeps: names and counts. */
export type Asked = { cell: string; input: string; units: number; days: number; asStrong: number | null; asked: boolean };

/** The night's cells: the weakness list's price-free gap cells of Props and Weather in its order, then the whole groups. */
export function nightCells(weaknesses: Array<{ kind: string; key: string }>): Array<{ group: string; dim: string; cell: string }> {
  const listed = weaknesses.filter((w) => w.kind === "gap").map((w) => w.key.split("|")).filter(([g, d]) => M.groups.includes(g) && M.dims.includes(d)).map(([group, dim, ...c]) => ({ group, dim, cell: c.join("|") }));
  return [...listed.slice(0, M.maxCells - M.groups.length), ...M.groups.map((group) => ({ group, dim: "all", cell: "all" }))];
}

export function missingInputs(input: { night: string; rows: MissRow[]; weaknesses: Array<{ kind: string; key: string }>; season: Season; store: ReadonlyMap<string, ReadonlyMap<string, Reading>> }): { registerId: string; version: string; pairs: Asked[]; shuffles: number; unread: Record<string, number> } {
  const recent = (g: string) => {
    const rs = input.rows.filter((r) => r.g === g && r.day <= input.night);
    const days = new Set([...new Set(rs.map((r) => r.day))].sort().slice(-M.dueDays));
    return rs.filter((r) => days.has(r.day));
  };
  const byGroup: Record<string, MissRow[]> = Object.fromEntries(M.groups.map((g) => [g, recent(g)]));
  // A row's inputs are read once and shared by every cell it sits in.
  const kept = new Map<string, ReturnType<typeof propsInputs>>();
  const inputs = (r: MissRow) => {
    if (!kept.has(r.t)) kept.set(r.t, propsInputs(input.season, r));
    return kept.get(r.t) ?? null;
  };
  const found: Array<Asked & { p: number }> = [];
  const unread: Record<string, number> = {};
  for (const c of nightCells(input.weaknesses)) {
    const rs = c.dim === "all" ? byGroup[c.group] : byGroup[c.group].filter((r) => inCell(r, c.group, c.dim, c.cell));
    const us = c.group === "Props" ? propsUnits(rs, input.season, inputs) : weatherUnits(rs, input.store);
    if (c.dim === "all") unread[c.group] = rs.length - rs.filter((r) => (c.group === "Props" ? inputs(r) != null : SERIES_READING[r.t.split("-")[0]] != null)).length;
    for (const k of c.group === "Props" ? PROPS_INPUTS : WEATHER_INPUTS) {
      const held = heldInputs.filter((h) => h.group === c.group && h.input === k && input.night < h.until);
      const mine = us.flatMap((u) => (u.x[k] == null || held.some((h) => u.day >= h.from) ? [] : [{ block: u.block, slot: u.unit.split(c.group === "Props" ? "|" : "-")[c.group === "Props" ? 2 : 0], miss: u.miss, v: u.x[k] as number, day: u.day }]));
      const days = new Set(mine.map((u) => u.day)).size;
      const t = mine.length >= M.minUnits && days >= M.minDays ? shuffleTest(mine, `${input.night}|${c.group}|${c.dim}|${c.cell}|${k}`) : null;
      found.push({ cell: c.dim === "all" ? c.group : `${c.group} ${c.cell}${c.dim === "lead" ? " hours left" : c.dim === "hour" ? " UTC write hour" : ""}`, input: k, units: mine.length, days, asStrong: t?.asStrong ?? null, asked: false, p: t?.p ?? 1 });
    }
  }
  let ok = true;
  [...found].sort((a, b) => a.p - b.p).forEach((f, i) => {
    ok = ok && f.p * (found.length - i) <= M.bar;
    f.asked = ok;
  });
  return { registerId: M.registerId, version: M.version, shuffles: M.shuffles, unread, pairs: found.map(({ p: _p, ...f }) => f) };
}
