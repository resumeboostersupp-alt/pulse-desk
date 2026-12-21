// Closing-line value of the NFL desk's two forward figures (register entry 2026-12-21-accuracy2-nfl-closing-line-value,
// written before this file and before any row was joined). Pure: the desk's record and the tests call the same code.
//
// A forward row (nfl-game-forward: the frozen game model; nfl-anchored-forward: the market-anchored chance) holds the
// market's home chance as the desk read it when the row was last written (at least an hour before kickoff) and the
// figure's own home chance. The figure LEANS home when it is at least CLV_RULE.lean above that market chance, away when
// at least that far below. The closing line is the same games file's two moneylines as read after the game (nflverse,
// margin removed proportionally, the desk's marketChance), carried on NflCore.results[].close. A row's closing-line
// value is the move of the market's home chance from the written one to the close, signed toward the figure's lean,
// in points of chance: positive when the market moved the figure's way before kickoff.
//
// Described only on the page until the registered verdict is reached and says passed. Nothing here re-grades a row,
// changes a figure or a pass bar of either forward record.
import { clustered, seeded } from "./nfl-game-model.ts";

export const CLV_ID = "2026-12-21-accuracy2-nfl-closing-line-value";

/** Registered constants (fixed in the register entry before any row was joined). */
export const CLV_RULE = {
  /** A figure leans when it is at least this far (chance) from the market chance written in its row. */
  lean: 0.01,
  /** A closing move smaller than this (chance) counts as unmoved in the description; it still counts in the mean. */
  unmoved: 0.0005,
  /** The bar, for each figure on its own: mean > 0 with t (clustered by season-week) at least this. */
  t: 2.24,
  /** At least this many leaned games with a closing line, over at least this many season-weeks, by the judging date. */
  minGames: 150,
  minWeeks: 12,
  /** Placebo: each figure's leans shuffled among the leaned games of the same season-week; a pass is void when more than this share of shuffles pass. */
  shuffles: 200,
  placeboMax: 0.05,
  judgeDate: "2028-01-10",
} as const;

export type ClvInput = { id: string; season: number; week: number; market: number | null; figure: number | null };
export type ClvResult = { id: string; close?: number | null };

export type ClvSummary = {
  figure: "model" | "anchored";
  /** Rows with a written market chance and a closing line. */
  joined: number;
  /** Of those, rows where the figure leaned (at least CLV_RULE.lean from the written market). */
  leaned: number;
  toward: number;
  against: number;
  unmoved: number;
  /** Mean closing-line value of the leaned rows, chance (0.01 = one point), and its t clustered by season-week. */
  mean: number | null;
  t: number | null;
  weeks: number;
  /** Mean size of the market's move from the written chance to the close over every joined row, chance. */
  meanMove: number | null;
  /** Rows written but with no closing line yet (game not played, or no moneylines read after it). */
  waiting: number;
};

type Leaned = { v: number; key: string; side: 1 | -1; move: number };

function join(rows: readonly ClvInput[], results: readonly ClvResult[]): { joined: Array<{ row: ClvInput; move: number }>; waiting: number } {
  const close = new Map(results.map((r) => [r.id, r.close]));
  const joined: Array<{ row: ClvInput; move: number }> = [];
  let waiting = 0;
  for (const row of rows) {
    const c = close.get(row.id);
    if (row.market == null || !Number.isFinite(row.market) || row.figure == null || !Number.isFinite(row.figure)) continue;
    if (c == null || !Number.isFinite(c)) {
      waiting++;
      continue;
    }
    joined.push({ row, move: c - row.market });
  }
  return { joined, waiting };
}

function leanedOf(joined: ReadonlyArray<{ row: ClvInput; move: number }>): Leaned[] {
  const out: Leaned[] = [];
  for (const { row, move } of joined) {
    const d = row.figure! - row.market!;
    if (Math.abs(d) < CLV_RULE.lean - 1e-12) continue;
    const side = d > 0 ? 1 : -1;
    out.push({ v: side * move, key: `${row.season}-${row.week}`, side, move });
  }
  return out;
}

/** The description of one figure's closing-line value. Decides nothing. */
export function clvSummary(figure: ClvSummary["figure"], rows: readonly ClvInput[], results: readonly ClvResult[]): ClvSummary {
  const { joined, waiting } = join(rows, results);
  const leaned = leanedOf(joined);
  const c = leaned.length ? clustered(leaned.map(({ v, key }) => ({ v, key }))) : null;
  return {
    figure,
    joined: joined.length,
    leaned: leaned.length,
    toward: leaned.filter((x) => x.v >= CLV_RULE.unmoved).length,
    against: leaned.filter((x) => x.v <= -CLV_RULE.unmoved).length,
    unmoved: leaned.filter((x) => Math.abs(x.v) < CLV_RULE.unmoved).length,
    mean: c ? c.mean : null,
    t: c && c.se > 0 ? c.t : null,
    weeks: new Set(leaned.map((x) => x.key)).size,
    meanMove: joined.length ? joined.reduce((s, x) => s + Math.abs(x.move), 0) / joined.length : null,
    waiting,
  };
}

/** The registered placebo: leans shuffled within each season-week; the share of shuffles that would pass the bar. */
export function clvPlacebo(rows: readonly ClvInput[], results: readonly ClvResult[], shuffles: number = CLV_RULE.shuffles): number {
  const leaned = leanedOf(join(rows, results).joined);
  if (!leaned.length) return 0;
  const byWeek = new Map<string, number[]>();
  leaned.forEach((x, i) => byWeek.set(x.key, [...(byWeek.get(x.key) ?? []), i]));
  let passes = 0;
  for (let s = 1; s <= shuffles; s++) {
    const rand = seeded(s);
    const sides = leaned.map((x) => x.side);
    for (const idx of byWeek.values()) {
      const perm = [...idx];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      const orig = idx.map((k) => leaned[k].side);
      perm.forEach((to, k) => (sides[to] = orig[k]));
    }
    const c = clustered(leaned.map((x, i) => ({ v: sides[i] * x.move, key: x.key })));
    if (c.mean > 0 && c.se > 0 && c.t >= CLV_RULE.t) passes++;
  }
  return passes / shuffles;
}

/** The record's line, plain and short: what the closing line did after each lean, described only. */
export function clvLine(s: ClvSummary | null | undefined): string {
  const head = "Against the closing line (described, not tested yet; judged " + CLV_RULE.judgeDate + "): ";
  if (!s) return `${head}not read.`;
  if (!s.joined) return `${head}no game with a closing line yet.`;
  if (!s.leaned) return `${head}it leaned at least ${Math.round(CLV_RULE.lean * 100)} point off the market in none of ${s.joined} games.`;
  const pts = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}`;
  // bets10: when most leaned games read unmoved, the closing line in the games file is the line the row was written with
  // (nflverse updates its moneylines seldom), so the figure says little either way; the line says so.
  const still = s.unmoved * 2 > s.leaned ? ` Most read unmoved: nflverse's moneylines seldom change between the row's write and kickoff, so this says little yet.` : "";
  return `${head}it leaned at least ${Math.round(CLV_RULE.lean * 100)} point off the market in ${s.leaned} of ${s.joined} games; the line then moved its way in ${s.toward}, against it in ${s.against}, not at all in ${s.unmoved}, mean ${pts(s.mean ?? 0)} points${s.t != null ? ` (t ${s.t.toFixed(2)}, ${s.weeks} ${s.weeks === 1 ? "week" : "weeks"})` : ""}.${still}`;
}
