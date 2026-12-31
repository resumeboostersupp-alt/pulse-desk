// card8: the judge of our own NFL chance (register 2026-12-31-card8-nfl-before-start-forward), read by /api/jobs?mode=looks. Each kind
// on its own, once, on its own day, on the fixed questions only, against the plain share of recent games. The outcome is the game's
// final score; no contract's price or settlement decides anything. Counts only until the day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { onceCell, type DayValue, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { logLoss } from "../card7/nba.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { JUDGE_BAR, RECORD_ID, RECORD_JUDGE } from "./ids.ts";
import { KEPT_KEY, QUESTION, type Kept } from "./live.server.ts";
import { cameTrue, VERSION, type Ask, type Kind } from "./nfl.ts";

export type ChanceRow = { game: string; day: string; kind: Kind; side: Ask["side"]; line: number; p: number; p_plain: number; bid: number | null; ask: number | null; home: number; away: number };
export type Views = Kept["views"];
type Case = ChanceRow & { came: boolean };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length, r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** The rows that have an answer: the winner of a level game is no case. */
export const cases = (rows: readonly ChanceRow[]): Case[] => rows.flatMap((r) => { const came = cameTrue(r, { home: r.home, away: r.away }); return came == null ? [] : [{ ...r, came }]; });
/** One game is one case: the mean over its rows, in date order. */
export function gains(rows: readonly Case[], against: (r: Case) => number = (r) => r.p_plain): Array<DayValue & { game: string }> {
  const by = new Map<string, { day: string; d: number[] }>();
  for (const r of rows) { const g = by.get(r.game) ?? { day: r.day, d: [] }; g.d.push(logLoss(against(r), r.came) - logLoss(r.p, r.came)); by.set(r.game, g); }
  return [...by].map(([game, g]) => ({ game, day: g.day, d: mean(g.d) })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}
export function tenths(rows: readonly Case[]) {
  const t = Array.from({ length: 10 }, () => ({ rows: 0, said: 0, came: 0 }));
  for (const r of rows) { const c = t[Math.min(9, Math.floor(r.p * 10))]; c.rows++; c.said += r.p; c.came += r.came ? 1 : 0; }
  return { meanGap: rows.length ? t.reduce((a, c) => a + Math.abs(c.said - c.came), 0) / rows.length : null, tenths: t.map((c, i) => ({ from: i / 10, rows: c.rows, said: c.rows ? r4(c.said / c.rows) : null, came: c.rows ? r4(c.came / c.rows) : null })) };
}
/** How far what came moved with what was expected: the slope of (margin less H, or total less L) on our view less the same, over games. */
export function slopeOf(kind: Kind, rows: readonly Case[], views: Views): { games: number; without: number; slope: number | null } {
  const games = [...new Map(rows.map((r) => [r.game, r])).values()], xy = games.flatMap((g) => {
    const v = views[g.game];
    return !v ? [] : kind === "total" ? [[v[3] - v[2], g.home + g.away - v[2]]] : [[v[1] - v[0], g.home - g.away - v[0]]];
  });
  const mx = xy.length ? mean(xy.map((p) => p[0])) : 0, my = xy.length ? mean(xy.map((p) => p[1])) : 0, sxx = xy.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return { games: xy.length, without: games.length - xy.length, slope: sxx > 0 ? xy.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / sxx : null };
}
/** The registered pass rule: better, honest, and as sure as it should be; all three. A game whose expected view is lost stops a pass. */
export function kindCell(kind: Kind, all: readonly ChanceRow[], views: Views): OnceCell {
  const rows = cases(all), j = RECORD_JUDGE[kind], c = onceCell(gains(rows), { rows: j.games, days: JUDGE_BAR.days, t: JUDGE_BAR.t }), gap = tenths(rows).meanGap, s = slopeOf(kind, rows, views);
  const ok = c.barsOk && gap != null && gap <= j.gap && s.without === 0 && s.slope != null && s.slope >= JUDGE_BAR.slope[0] && s.slope <= JUDGE_BAR.slope[1];
  return { ...c, barsOk: ok, own: { verdict: !c.enough ? "TOO FEW TO TELL" : ok ? "PASSES" : "DID NOT PASS" } };
}
/** Beside the verdict, no bar: the middle of the stored price against ours on the bets that have one. */
export function besidePrice(all: readonly ChanceRow[]) {
  const rows = cases(all), priced = rows.filter((r) => r.bid != null && r.ask != null), mid = (r: Case) => (r.bid! + r.ask!) / 2, loss = (p: (r: Case) => number) => (priced.length ? r4(mean(priced.map((r) => logLoss(p(r), r.came)))) : null);
  return { betsWithAPrice: priced.length, betsWithout: rows.length - priced.length, ourLoss: loss((r) => r.p), priceLoss: loss(mid), ourGainAGame: priced.length ? r4(mean(gains(priced, mid).map((x) => x.d))) : null };
}
export function bySeason(rows: readonly Case[]) {
  const by = new Map<string, number[]>();
  for (const g of gains(rows)) by.set(g.game.slice(0, 4), [...(by.get(g.game.slice(0, 4)) ?? []), g.d]);
  return Object.fromEntries([...by].sort().map(([s, d]) => [s, { games: d.length, gain: r4(mean(d)) }]));
}

export function nflJudge(sql: Sql, _now: number): OnceEntry[] {
  return (Object.keys(RECORD_JUDGE) as Kind[]).map((kind): OnceEntry => {
    const j = RECORD_JUDGE[kind], scope = "version = $1 and kind = $2 and game_day <= $3::date", args = [VERSION, kind, j.through];
    const read = (venue: string) => sql.query(`select game, game_day::text as day, kind, side, line::float8 as line, p::float8 as p, p_plain::float8 as p_plain, bid::float8 as bid, ask::float8 as ask, final_home as home, final_away as away from own_game_chances where ${scope} and ${venue} and final_home is not null order by game_day, game, venue, id`, args) as Promise<unknown> as Promise<ChanceRow[]>;
    let asked: Promise<ChanceRow[]> | null = null, kept: Promise<Kept | null> | null = null;
    const rows = () => (asked ??= read(`venue = '${QUESTION}'`)), store = () => (kept ??= import("../card7/live.server.ts").then((m) => m.kv<Kept>(sql, KEPT_KEY)));
    const counts = async (): Promise<Counts> => {
      if (!(await hasColumn(sql, "own_game_chances", "p_plain"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
      const [c] = (await sql.query(`select count(distinct game)::int as units, count(distinct game) filter (where final_home is not null)::int as graded, count(distinct game_day) filter (where final_home is not null)::int as days from own_game_chances where ${scope} and venue = '${QUESTION}'`, args)) as Array<{ units: number; graded: number; days: number }>;
      return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: "units are games" };
    };
    return {
      id: RECORD_ID, part: kind, date: j.on, bar: "own", counts, cell: async () => kindCell(kind, await rows(), (await store())?.views ?? {}),
      also: async () => {
        const k = await store(), c = cases(await rows()), left: Record<string, number> = {};
        for (const why of Object.values(k?.missed ?? {})) left[why] = (left[why] ?? 0) + 1;
        return { ...tenths(c), howSure: slopeOf(kind, c, k?.views ?? {}), bySeason: bySeason(c), price: besidePrice(await read(`venue <> '${QUESTION}'`)), gamesWithoutRows: left };
      },
    };
  });
}
