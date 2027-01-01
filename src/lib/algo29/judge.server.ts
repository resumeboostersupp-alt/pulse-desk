// algo29: the judge of the forward records (register 2026-12-30-algo29-score-buys-nhl-forward, -nfl-forward, and the same two
// of 2026-12-30-algo29-before-start for the rows written before the start, set against the plain share of past games), read by
// /api/jobs?mode=looks. Two parts each: is the chance that knows the score better than the one from before the game and than
// the pace carried on, and do its BUYs come out above zero after the fee. Counts only until the day; read once and kept.
// The outcome is the game's final score. No contract's price or settlement is read.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { onceCell, type DayValue, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { hasColumn } from "../game-start.server.ts";
import { questionOf } from "../kpm185/spreads.ts";
import { BEFORE_FORWARD, FORWARD } from "./ids.ts";
import { cameTrue, clip, logLoss, type Kind, type League } from "./score-chance.ts";

export type ChanceRow = { venue: string; id: string; at: string; game: string; kind: Kind; side: "home" | "away" | "over"; line: number; p: number; p_before: number; p_pace: number; p_plain?: number | null; buy_side: "yes" | "no" | null; cost: number | null; fee: number | null; final_home: number; final_away: number };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** The New York day of a game key 'NHL|2027-01-08|BOS|FLA'. */
const dayOf = (game: string) => game.split("|")[1];

/** One game is one case: the mean gain in log loss over its rows, against each opponent. In date order. */
export function gains(rows: readonly ChanceRow[]): { before: DayValue[]; pace: DayValue[] } {
  const by = new Map<string, Array<[number, number]>>();
  for (const r of rows) {
    const y = cameTrue({ kind: r.kind, side: r.side, line: r.line }, { home: r.final_home, away: r.final_away });
    if (y == null) continue;
    const ours = logLoss(r.p, y), v: [number, number] = [logLoss(r.p_before, y) - ours, logLoss(r.p_pace, y) - ours], key = `${dayOf(r.game)}|${r.game}`;
    by.set(key, [...(by.get(key) ?? []), v]);
  }
  const of = (i: 0 | 1) => [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, v]) => ({ day, d: mean(v.map((x) => x[i])) }));
  return { before: of(0), pace: of(1) };
}
/** The first BUY of each bet and side: what it paid less its cost with the fee. A tied winner bet has no answer and is left out. */
export function buyResults(rows: readonly ChanceRow[]): DayValue[] {
  const seen = new Set<string>(), out: DayValue[] = [];
  for (const r of [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const key = `${r.venue}|${r.id}|${r.buy_side}`;
    if (!r.buy_side || r.cost == null || seen.has(key)) continue;
    seen.add(key);
    const y = cameTrue({ kind: r.kind, side: r.side, line: r.line }, { home: r.final_home, away: r.final_away });
    if (y != null) out.push({ day: dayOf(r.game), d: ((r.buy_side === "yes") === y ? 1 : 0) - r.cost - (r.fee ?? 0) });
  }
  return out;
}

/** Before the start: the last row of each bet, one game one case, our gain in log loss over the plain share of past games. */
export function lastRows(rows: readonly ChanceRow[]): ChanceRow[] {
  const last = new Map<string, ChanceRow>();
  for (const r of [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) last.set(`${r.venue}|${r.id}`, r);
  return [...last.values()];
}
export const plainGains = (rows: readonly ChanceRow[]): DayValue[] => gains(lastRows(rows).map((r) => ({ ...r, p_before: r.p_plain!, p_pace: r.p_plain! }))).before;

const said = (c: OnceCell): OnceCell => ({ ...c, own: { verdict: !c.enough ? "TOO FEW TO TELL" : c.barsOk ? "PASSES" : "DID NOT PASS" } });
/** Both opponents must be beaten; the weaker of the two answers is the one shown. */
export function accuracyCell(rows: readonly ChanceRow[], games: number): OnceCell {
  const g = gains(rows), bar = { rows: games, days: games, t: 2 }, a = onceCell(g.before, bar), b = onceCell(g.pace, bar), weak = (a.t ?? -Infinity) <= (b.t ?? -Infinity) ? a : b;
  return said({ ...weak, barsOk: a.barsOk && b.barsOk });
}
export const beforeCell = (rows: readonly ChanceRow[], games: number): OnceCell => said(onceCell(plainGains(rows), { rows: games, days: games, t: 2 }));
export const buyCell = (rows: readonly ChanceRow[]): OnceCell => said(onceCell(buyResults(rows), { rows: 100, days: 20, t: 2.5 }));

// kpm185 (register 2026-12-31-kpm185-polymarket-spreads-counted): figures printed beside the verdict, with none of their own.
export const withoutPolySpreads = <R extends Pick<ChanceRow, "venue" | "kind">>(rows: readonly R[]): R[] => rows.filter((r) => !(r.venue === "polymarket" && r.kind === "spread"));
/** Of BUYs on the same question, whatever exchange or side it is asked from, only the first one written. */
export function eachQuestionOnce(rows: readonly ChanceRow[]): ChanceRow[] {
  const seen = new Set<string>();
  return [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).filter((r) => {
    if (!r.buy_side) return false;
    const q = questionOf(r), key = `${r.game}|${q.key}|${(r.buy_side === "yes") === q.same}`;
    return !seen.has(key) && !!seen.add(key);
  });
}
/** A reading's figures alone. */
export const figures = ({ rows, dueDays, meanD, t, halves }: OnceCell) => ({ rows, days: dueDays, mean: meanD, t, halves });

/** Calibration in tenths, printed beside the accuracy part; no bar. */
export function tenths(rows: readonly ChanceRow[]) {
  const t = Array.from({ length: 10 }, () => [0, 0, 0]);
  for (const r of rows) {
    const y = cameTrue({ kind: r.kind, side: r.side, line: r.line }, { home: r.final_home, away: r.final_away });
    if (y == null) continue;
    const c = t[Math.min(9, Math.floor(r.p * 10))];
    c[0]++; c[1] += clip(r.p); c[2] += y ? 1 : 0;
  }
  return t.map(([n, said, came], i) => ({ from: i / 10, rows: n, said: n ? Math.round((said / n) * 1000) / 1000 : null, came: n ? Math.round((came / n) * 1000) / 1000 : null }));
}

export function scoreJudges(sql: Sql, _now: number): OnceEntry[] {
  return (Object.entries(FORWARD) as Array<[League, (typeof FORWARD)[League]]>).flatMap(([league, f]) => (["during", "before"] as const).flatMap((phase) => {
    const id = phase === "during" ? f.id : BEFORE_FORWARD[league];
    // A game counts by the instant it started: from the first day (early = false) through the entry's last day in New York.
    const scope = `league = $1 and phase = '${phase}' and not early and split_part(game, '|', 2) <= $2`;
    let kept: Promise<ChanceRow[]> | null = null;
    const rows = () => (kept ??= sql.query(`select venue, id, at, game, kind, side, line::float8 as line, p::float8 as p, p_before::float8 as p_before, p_pace::float8 as p_pace, p_plain::float8 as p_plain, buy_side, cost::float8 as cost, fee::float8 as fee, final_home, final_away from score_chances where ${scope} and final_home is not null`, [league, f.through]).then((r) => (r as Array<ChanceRow & { at: unknown }>).map((x) => ({ ...x, at: new Date(x.at as string).toISOString() }))));
    const counts = (buys: boolean) => async (): Promise<Counts> => {
      if (!(await hasColumn(sql, "score_chances", "p_pace"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
      const unit = buys ? "(venue, id, buy_side)" : "game";
      const [c] = (await sql.query(`select count(distinct ${unit})::int as units, count(distinct ${unit}) filter (where final_home is not null)::int as graded, count(distinct split_part(game, '|', 2)) filter (where final_home is not null)::int as days from score_chances where ${scope}${buys ? " and buy_side is not null" : ""}`, [league, f.through])) as Array<{ units: number; graded: number; days: number }>;
      return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: buys ? "units are BUYs" : "units are games" };
    };
    return [
      { id, part: "accuracy", date: f.judgeOn, bar: "own", counts: counts(false), cell: async () => (phase === "during" ? accuracyCell : beforeCell)(await rows(), f.games), also: async () => ({ tenths: tenths(phase === "during" ? await rows() : lastRows(await rows())), withoutPolymarketSpreads: figures((phase === "during" ? accuracyCell : beforeCell)(withoutPolySpreads(await rows()), f.games)) }) },
      { id, part: "buys", date: f.judgeOn, bar: "own", counts: counts(true), cell: async () => buyCell(await rows()), also: async () => ({ withoutPolymarketSpreads: figures(buyCell(withoutPolySpreads(await rows()))), eachQuestionOnce: figures(buyCell(eachQuestionOnce(await rows()))) }) },
    ];
  }));
}
