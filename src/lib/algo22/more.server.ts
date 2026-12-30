// algo22: the judges of three more tests on the one looks route (algo11/looks.server.ts), off until switched on: the
// "explode next" list, player props where usage and matchup agree, and NFL role news. Until a look is open only counts are
// read: whether a row has its answer, never what it was. The answers are selected in the functions named `settled…`,
// called only by an open look. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { createHash } from "node:crypto";
import type { Sql } from "../db.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import { rd } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { judgesOn } from "../algo21/switch.server.ts";
import { baselineOf, clusteredT, type RoleItem } from "../nfl-role-news.ts";
import type { ForwardRow, Store } from "../nfl-role-news.server.ts";
import type { PlayerUse, PropsUsage } from "../outside/nflverse-props.ts";
import { inOrder, type Written } from "./calendar.ts";
import { enoughAt, explodeAlso, explodeCell, explodeRule as X, ownTopFifth, type Report } from "./explode.ts";
import { ids } from "./ids.ts";
import { propsAlso, propsCell, propsRead, propsRule as P, roleCell, roleRead, roleRule as R, type Move, type PropContext, type RoleEvent, type Side } from "./nfl.ts";

const on = (sql: Sql, id: string) => async () => (await judgesOn(sql)).has(id);
const ms = (v: unknown) => new Date(v as string).getTime();
const today = (now: number) => new Date(now).toISOString().slice(0, 10);

// ---------------------------------------------------------------- explode next
const EXPLODE = "c4-explode";
const listDays = async (sql: Sql) => (await sql<{ d: string }>`select distinct split_part(slot, ':', 1) as d from estimates where kind = ${EXPLODE} order by 1`).map((r) => r.d);
type GradedReport = Written & { top: boolean };
const gradedReports = async (sql: Sql): Promise<GradedReport[]> => (await sql<{ subject: string; slot: string; at: unknown; top: boolean }>`select subject, slot, graded_at as at, coalesce((detail->>'topFifth')::boolean, false) as top from estimates where kind = ${EXPLODE} and hit is not null`).map((r) => ({ subject: r.subject, slot: r.slot, gradedAt: ms(r.at), top: r.top === true }));
async function settledReports(sql: Sql, last: boolean): Promise<Report[]> {
  const rows = await sql<{ subject: string; slot: string; at: unknown; detail: unknown; move: string | null }>`select subject, slot, graded_at as at, detail, outcome->>'move' as move from estimates where kind = ${EXPLODE} and hit is not null`;
  const { events } = inOrder(rows.map((r) => ({ ...r, gradedAt: ms(r.at) })), await listDays(sql));
  const n = enoughAt(events.map((r) => obj(r.detail).topFifth === true));
  if (n == null && !last) return [];
  const read = events.slice(0, n ?? events.length), days = [...new Set(read.map((r) => r.slot.split(":")[0]))], own = new Map<string, Set<string>>();
  const lists = await sql<{ day: string; subject: string; slot: string; own: number | null }>`select split_part(slot, ':', 1) as day, subject, slot, (detail->>'own')::float8 as own from estimates where kind = ${EXPLODE} and split_part(slot, ':', 1) = any(${days}::text[])`;
  for (const d of days) own.set(d, ownTopFifth(lists.filter((l) => l.day === d).map((l) => ({ subject: l.subject, own: Number(l.own ?? 1) }))));
  return read.map((r) => {
    const d = obj(r.detail), [day, reportDate] = r.slot.split(":"), move = r.move == null ? NaN : Number(r.move), rank = num(d.rank), listSize = num(d.listSize);
    if (!Number.isFinite(move) || rank == null || listSize == null) throw new Error(`${r.subject} ${r.slot}: graded without a move or a rank`);
    const factors = Array.isArray(d.factors) ? (d.factors as Array<{ key?: string; lit?: boolean }>) : [];
    return { subject: r.subject, slot: r.slot, gradedAt: r.gradedAt, day, reportDate, move, rank, listSize, topFifth: d.topFifth === true, ownTop: own.get(day)!.has(r.subject), bucket: String(d.bucket ?? "not known"), lit: factors.filter((f) => f.lit && f.key && f.key !== "base").map((f) => f.key!) };
  });
}
function explode(sql: Sql, now: number): OnceEntry {
  const last = today(now) >= X.endsOn, reports = once(() => settledReports(sql, last));
  const counted = once(async () => inOrder(await gradedReports(sql), await listDays(sql)));
  return {
    id: ids.explode, date: X.endsOn, bar: "own", count: { needs: X.needs, unit: `graded reports, ${X.top} of them in the top fifth,` },
    counts: async () => { const c = await counted(); return { units: c.events.length + c.left.length, graded: c.events.length, dueDays: new Set(c.events.map((e) => e.slot.split(":")[1])).size, note: `${c.events.filter((e) => e.top).length} of the ${X.top} top-fifth ones it also needs; ${c.left.length} more had changed their date` }; },
    early: async () => enoughAt((await counted()).events.map((e) => e.top)) != null, on: on(sql, ids.explode),
    cell: async () => {
      const r = await reports();
      if (!last && r.length < X.needs) throw new Error(`${r.length} reports where ${X.needs} were counted: not read`);
      return explodeCell(r);
    },
    also: async () => {
      const [w] = await sql<{ rows: number; reports: number; moved: number }>`select count(*)::int as rows, count(distinct subject || '|' || split_part(slot, ':', 2))::int as reports, (count(*) filter (where outcome->>'ungraded' like 'date moved%'))::int as moved from estimates where kind = ${EXPLODE}`;
      return { written: { rows: Number(w.rows), reports: Number(w.reports), dateMoved: Number(w.moved) + (await counted()).left.length }, ...explodeAlso(await reports()) };
    },
  };
}

// ---------------------------------------------------------------- props: usage and matchup agree
const PROPS = "props-agree";
async function settledProps(sql: Sql): Promise<{ units: PropContext[]; pool: PropContext[] }> {
  const rows = await sql<{ subject: string; mid: number; hit: boolean; detail: unknown; read: boolean }>`
    with u as (select subject from estimates where kind = ${PROPS} and slot = 'unit' and hit is not null and detail->>'side' is not null order by graded_at, md5(subject) limit ${P.needs})
    select e.subject, e.quoted as mid, e.hit, e.detail, e.subject in (select subject from u) as read from estimates e
    where e.kind = ${PROPS} and e.slot = 'unit' and e.hit is not null and split_part(e.subject, '|', 1) in (select split_part(subject, '|', 1) from u)`;
  const all = rows.map((r) => {
    const d = obj(r.detail), side: Side | null = d.side === "up" || d.side === "down" ? d.side : null, kickoff = Date.parse(String(d.kickoff));
    if (!Number.isFinite(kickoff)) throw new Error(`${r.subject}: no kickoff stored`);
    return { subject: r.subject, game: r.subject.split("|")[0], kickoff, mid: Number(r.mid), side, yes: r.hit === true, stat: String(d.stat ?? ""), last3: num(d.last3), season: num(d.season), rank: num(d.rank), teams: num(d.teams) ?? 0, read: r.read === true };
  });
  return { units: all.filter((r) => r.read), pool: all };
}
function props(sql: Sql, now: number): OnceEntry {
  const rows = once(() => settledProps(sql)), read = once(async () => { const r = await rows(); return propsRead(r.units, r.pool); });
  return {
    id: ids.props, date: P.endsOn, bar: "own", count: { needs: P.needs, unit: "graded agreeing props" },
    counts: async () => {
      const [r] = await sql<{ units: number; graded: number; days: number; unsettled: number }>`select count(*)::int as units, (count(*) filter (where hit is not null))::int as graded, (count(distinct left(detail->>'kickoff', 10)) filter (where hit is not null))::int as days, (count(*) filter (where graded_at is not null and not (hit is not null)))::int as unsettled from estimates where kind = ${PROPS} and slot = 'unit' and detail->>'side' is not null`;
      return { units: Number(r.units), graded: Number(r.graded), dueDays: Number(r.days), note: `${Number(r.unsettled)} never settled` };
    },
    early: (c) => c.graded >= P.needs, on: on(sql, ids.props),
    cell: async () => {
      const { units } = await rows();
      if (today(now) < P.endsOn && units.length < P.needs) throw new Error(`${units.length} props where ${P.needs} were counted: not read`);
      return propsCell(units, await read());
    },
    also: async () => {
      const { units, pool } = await rows();
      const [w] = await sql<Record<"rows" | "up" | "down" | "graded" | "unsettled" | "noplayer" | "norank", number>>`select count(*)::int as rows, (count(*) filter (where detail->>'side' = 'up'))::int as up, (count(*) filter (where detail->>'side' = 'down'))::int as down, (count(*) filter (where hit is not null))::int as graded, (count(*) filter (where graded_at is not null and hit is null))::int as unsettled, (count(*) filter (where detail->>'pos' is null))::int as noplayer, (count(*) filter (where detail->>'rank' is null))::int as norank from estimates where kind = ${PROPS} and slot = 'unit'`;
      const weeks = await sql<{ week: string; n: number }>`select coalesce(detail->>'usageWeek', 'not known') as week, count(*)::int as n from estimates where kind = ${PROPS} and slot = 'unit' and detail->>'side' is not null group by 1 order by 1`;
      return { written: { rows: Number(w.rows), up: Number(w.up), down: Number(w.down), graded: Number(w.graded), unsettled: Number(w.unsettled), noPlayerMatched: Number(w.noplayer), noDefenseRank: Number(w.norank), agreeingByUsageWeek: Object.fromEntries(weeks.map((x) => [x.week, Number(x.n)])) }, ...propsAlso(units, pool, await read()) };
    },
  };
}

// ---------------------------------------------------------------- NFL role news
const kv = async <T>(sql: Sql, key: string): Promise<T | null> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`; return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null; };
const hashOf = (url: string) => createHash("md5").update(url).digest("hex");
type Graded = Exclude<NonNullable<ForwardRow["graded"]>, { ungraded: string }>;
const gradeOf = (r: ForwardRow): Graded | null => (r.graded && !("ungraded" in r.graded) ? r.graded : null);
/** The rows a look reads, in grade order: a coach's words, stored before kickoff, graded. Which rows, not how they ended. */
const coachRows = (rows: readonly ForwardRow[], coach = true) => rows.filter((r) => r.coach === coach && Date.parse(r.storedAt) < Date.parse(r.kickoff) && gradeOf(r) != null)
  .sort((a, b) => Date.parse(gradeOf(a)!.at) - Date.parse(gradeOf(b)!.at) || (hashOf(a.url) < hashOf(b.url) ? -1 : 1));
/** The counts come from the database, so no answer leaves it before the look is open. */
async function roleCounts(sql: Sql) {
  const [r] = await sql<{ units: number; graded: number; days: number; up: number }>`
    with x as (select e from kv, jsonb_array_elements(value->'rows') e where key = 'nfl-role-news-forward' and (e->>'coach')::boolean and (e->>'storedAt')::timestamptz < (e->>'kickoff')::timestamptz)
    select count(*)::int as units, (count(*) filter (where jsonb_exists(e, 'graded') and not jsonb_exists(e->'graded', 'ungraded')))::int as graded,
      (count(distinct (e->>'season') || '|' || (e->>'week')) filter (where jsonb_exists(e, 'graded') and not jsonb_exists(e->'graded', 'ungraded')))::int as days, (count(*) filter (where jsonb_exists(e->'graded', 'ungraded')))::int as up from x`;
  return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.days ?? 0), note: `${Number(r?.up ?? 0)} could not be graded` };
}
const eventOf = (r: ForwardRow): RoleEvent => { const g = gradeOf(r)!; return { url: r.url, hash: hashOf(r.url), key: r.key, team: r.team, game: r.gameId, week: `${r.season}|${r.week}`, kickoff: Date.parse(r.kickoff), claim: r.claim, storedAt: Date.parse(r.storedAt), excess: g.controls >= R.controls ? g.excessSnap : null, raw: g.signedSnap, props: g.props }; };
async function settledRole(sql: Sql) {
  const all = (await kv<{ rows: ForwardRow[] }>(sql, "nfl-role-news-forward"))?.rows ?? [], rows = coachRows(all).slice(0, R.needs), events = rows.map(eventOf);
  const { gradeRow, gamesOf } = await import("../nfl-role-news.server.ts"), { nameKey } = await import("../nfl-role-news.ts");
  const share = await kv<{ season?: number; props?: PropsUsage }>(sql, "nflverse-props"), usage = share?.props ?? null, season = share?.season ?? null;
  const claimed = new Set(all.map((r) => `${r.key}|${r.team}|${r.season}|${r.week}`)), of = new Map<string, PlayerUse>((usage?.players ?? []).map((p) => [`${nameKey(p.name)}|${p.team}`, p]));
  // Every other stored game of each event's player that the entry's placebo may use, with the excess there worked out once.
  const options = new Map<string, Array<{ excess: number; week: string }>>();
  for (const r of rows) {
    const p = of.get(`${r.key}|${r.team}`), out: Array<{ excess: number; week: string }> = [];
    if (p && usage && season != null && eventOf(r).excess != null) for (const g of gamesOf(p)) {
      if ((season === r.season && g.w === r.week) || claimed.has(`${r.key}|${r.team}|${season}|${g.w}`)) continue;
      const base = baselineOf(gamesOf(p), g.w);
      if (!base) continue;
      const others = { ...usage, players: usage.players.filter((q) => q === p || !claimed.has(`${nameKey(q.name)}|${q.team}|${season}|${g.w}`)) };
      const got = gradeRow({ ...r, season, week: g.w, baseline: { ...base, throughWeek: null }, graded: undefined }, others, [] as RoleItem[]);
      if (got && "excessSnap" in got && got.excessSnap != null) out.push({ excess: got.excessSnap, week: `${season}|${g.w}` });
    }
    options.set(r.url, out);
  }
  const move: Move = (e, rnd) => { const o = options.get(e.url) ?? []; return o.length ? o[Math.floor(rnd() * o.length)] : null; };
  return { all, events, move, movable: [...options.values()].filter((o) => o.length).length };
}
function role(sql: Sql, now: number): OnceEntry {
  const rows = once(() => settledRole(sql)), read = once(async () => { const r = await rows(); return roleRead(r.events, r.move, r.movable); });
  return {
    id: ids.role, date: R.endsOn, bar: "own", count: { needs: R.needs, unit: "graded coach statements" }, counts: () => roleCounts(sql), early: (c) => c.graded >= R.needs, on: on(sql, ids.role),
    cell: async () => {
      const { events } = await rows();
      if (today(now) < R.endsOn && events.length < R.needs) throw new Error(`${events.length} statements where ${R.needs} were counted: not read`);
      return roleCell(await read());
    },
    also: async () => {
      const { all, events } = await rows(), r = await read(), items = (await kv<Store>(sql, "nfl-role-news"))?.items ?? [];
      const line = (xs: readonly RoleEvent[]) => { const u = xs.filter((e) => e.excess != null), c = clusteredT(u.map((e) => e.excess!), u.map((e) => e.week)), raw = xs.filter((e) => e.raw != null); return { graded: xs.length, compared: u.length, more: rd(c.mean, 4), t: rd(c.t, 3), before: rd(raw.length ? raw.reduce((a, e) => a + e.raw!, 0) / raw.length : null, 4) }; };
      const cut = sourceStop(all), tally = (f: (i: RoleItem) => string) => items.reduce<Record<string, number>>((o, i) => ({ ...o, [f(i)]: (o[f(i)] ?? 0) + 1 }), {});
      return {
        a: { ...r.a, mean: rd(r.a.mean), t: rd(r.a.t, 3), binomialP: rd(r.a.binomialP, 4), halves: r.a.halves.map((h) => rd(h)), dropped: r.events - r.used }, b: { ...r.b, mean: rd(r.b.mean), t: rd(r.b.t, 3) },
        coach: line(events), reporters: line(coachRows(all, false).map(eventOf)), written: { coach: all.filter((x) => x.coach).length, reporters: all.filter((x) => !x.coach).length, ungraded: all.filter((x) => x.graded && "ungraded" in x.graded).length },
        playerGames: new Set(events.map((e) => `${e.key}|${e.game}`)).size, withAProp: events.filter((e) => e.props.length).length, storedItems: { bySource: tally((i) => i.source), byClaim: tally((i) => i.claim) },
        aroundTheSourceStop: { lastRowFromIt: cut == null ? null : new Date(cut).toISOString(), upToIt: line(events.filter((e) => cut != null && e.storedAt <= cut)), after: line(events.filter((e) => cut == null || e.storedAt > cut)) },
      };
    },
  };
}
/** The stopped source's last stored row marks the stop: no row of it can be later. */
function sourceStop(all: readonly ForwardRow[]): number | null {
  const t = all.filter((r) => r.source === "cbs").map((r) => Date.parse(r.storedAt));
  return t.length ? Math.max(...t) : null;
}

export const algo22More = (sql: Sql, now: number): OnceEntry[] => [explode(sql, now), props(sql, now), role(sql, now)];
