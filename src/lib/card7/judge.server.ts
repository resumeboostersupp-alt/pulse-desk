// card7: the judge of our own NBA chance (register 2026-12-31-card7-nba-before-start-forward), read by /api/jobs?mode=looks. Each kind
// on its own, once, against the plain share of recent games. The outcome is the game's final score; no contract's price or
// settlement decides anything. Counts only until the day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { onceCell, type DayValue, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { RECORD_ID, RECORD_JUDGE } from "./ids.ts";
import { cameTrue, KINDS, logLoss, VERSION, type Kind } from "./nba.ts";

export type ChanceRow = { venue?: string; game: string; day: string; kind: Kind; side: "home" | "away" | "over"; line: number; p: number; p_plain: number; bid: number | null; ask: number | null; home: number; away: number };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length, r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const came = (r: ChanceRow) => cameTrue(r, { home: r.home, away: r.away });
/** One game is one case: the mean over its rows, in date order. */
export function gains(rows: readonly ChanceRow[], against: (r: ChanceRow) => number = (r) => r.p_plain): DayValue[] {
  const by = new Map<string, { day: string; d: number[] }>();
  for (const r of rows) { const g = by.get(r.game) ?? { day: r.day, d: [] }; g.d.push(logLoss(against(r), came(r)) - logLoss(r.p, came(r))); by.set(r.game, g); }
  return [...by.values()].map((g) => ({ day: g.day, d: mean(g.d) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
export function tenths(rows: readonly ChanceRow[]) {
  const t = Array.from({ length: 10 }, () => ({ rows: 0, said: 0, came: 0 }));
  for (const r of rows) { const c = t[Math.min(9, Math.floor(r.p * 10))]; c.rows++; c.said += r.p; c.came += came(r) ? 1 : 0; }
  return { meanGap: rows.length ? t.reduce((a, c) => a + Math.abs(c.said - c.came), 0) / rows.length : null, tenths: t.map((c, i) => ({ from: i / 10, rows: c.rows, said: c.rows ? r4(c.said / c.rows) : null, came: c.rows ? r4(c.came / c.rows) : null })) };
}
export function kindCell(rows: readonly ChanceRow[]): OnceCell {
  const c = onceCell(gains(rows), { rows: RECORD_JUDGE.games, days: RECORD_JUDGE.days, t: RECORD_JUDGE.t }), gap = tenths(rows).meanGap, ok = c.barsOk && gap != null && gap <= RECORD_JUDGE.gap;
  return { ...c, barsOk: ok, own: { verdict: !c.enough ? "TOO FEW TO TELL" : ok ? "PASSES" : "DID NOT PASS" } };
}
/** kpm185: the same figures without Polymarket's point spreads, beside the verdict and with none of their own. */
export function besideWithout(rows: readonly ChanceRow[]) {
  const some = rows.filter((r) => r.venue !== "polymarket"), c = kindCell(some);
  return { rows: c.rows, days: c.dueDays, mean: c.meanD, t: c.t, halves: c.halves, meanGap: tenths(some).meanGap };
}
/** Beside the verdict, no bar: the middle of the stored price against ours on the rows that have one. */
export function besidePrice(rows: readonly ChanceRow[]) {
  const priced = rows.filter((r) => r.bid != null && r.ask != null), mid = (r: ChanceRow) => (r.bid! + r.ask!) / 2, loss = (p: (r: ChanceRow) => number) => (priced.length ? r4(mean(priced.map((r) => logLoss(p(r), came(r))))) : null);
  return { rowsWithAPrice: priced.length, rowsWithout: rows.length - priced.length, ourLoss: loss((r) => r.p), priceLoss: loss(mid), ourGainAGame: priced.length ? r4(mean(gains(priced, mid).map((x) => x.d))) : null };
}

export function nbaJudge(sql: Sql, _now: number): OnceEntry[] {
  const scope = "version = $1 and kind = $2 and game_day <= $3::date", args = (kind: Kind) => [VERSION, kind, RECORD_JUDGE.through];
  return KINDS.map((kind): OnceEntry => {
    let kept: Promise<ChanceRow[]> | null = null;
    const rows = () => (kept ??= sql.query(`select venue, game, game_day::text as day, kind, side, line::float8 as line, p::float8 as p, p_plain::float8 as p_plain, bid::float8 as bid, ask::float8 as ask, final_home as home, final_away as away from own_game_chances where ${scope} and final_home is not null order by game_day, game, venue, id`, args(kind)) as Promise<unknown> as Promise<ChanceRow[]>);
    const counts = async (): Promise<Counts> => {
      if (!(await hasColumn(sql, "own_game_chances", "p_plain"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
      const [c] = (await sql.query(`select count(distinct game)::int as units, count(distinct game) filter (where final_home is not null)::int as graded, count(distinct game_day) filter (where final_home is not null)::int as days from own_game_chances where ${scope}`, args(kind))) as Array<{ units: number; graded: number; days: number }>;
      return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: "units are games" };
    };
    return { id: RECORD_ID, part: kind, date: RECORD_JUDGE.on, bar: "own", counts, cell: async () => kindCell(await rows()), also: async () => ({ ...tenths(await rows()), price: besidePrice(await rows()), ...(kind === "spread" ? { withoutPolymarketSpreads: besideWithout(await rows()) } : {}) }) };
  });
}
