// bp3 (beat the price, round 3 of 30, 2026-12-26): the Props challenger props-book-v1 (register
// 2026-12-26-bp3-props-book-forward). Owner decision 12-26: sportsbook lines may feed our own Props chance, and the game
// line's implied team points are allowed. Both are already stored by the site:
//   BOOK SOURCE  the props-book collector's pairs (estimates kind "props-book"): the sportsbook's margin-removed over
//                chance pb for a player's Kalshi rung Tn (the line is exactly Tn - 0.5). Only the book's own fields
//                are passed in here; the pair's Kalshi bid, ask and mid are never read.
//   GAME SOURCE  the ledger's game rows (kind "game", slot "line"): homeImplied / awayImplied.
// The player's own past values h are scaled by s and the stored chance is moved on the log-odds scale by what that
// scaling does to propChance with the stored calibration (weak4's and props-role-v1's mechanism), so s = 1 gives exactly
// ours. Book source: s solves recal(propChance(h x s, Tn)) = pb by bisection, so on the pair's own rung oursBook = pb.
// Game source: s = (implied / league implied) ^ gamma, gate-v1's frozen elasticity. The exchange price is never read.
// props-book-v2 (register 2026-12-26-bp3-props-book-v2-forward) adds, for the book source only, delta = logit(pb) -
// logit(f(s, Tn)) to every rung's move, because propChance's counted term jumps and the bisection can land on a jump.
// Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { nameKey } from "../odds.ts";
import { PROP_INFO, propChance, recalibrate, statOf, type Calibration, type PropStat } from "../props.ts";
import type { Line } from "../nfl-model.ts";
import { spellingsBoth, spellingsOneWay } from "../team-spellings.ts";
import { bp3Params } from "./params.ts";

type P = (typeof bp3Params)["book"];
const P0: P = bp3Params.book;

export type BookSeason = { games: Array<{ week: number; lines: Line[] }> };
export type BookRow = { player: string; team: string; stat: PropStat; threshold: number; ours: number | null; ticker: string };
export type BookGame = { key: string; label: string; rows: BookRow[] };
/** One stored sportsbook pair, book fields only: the ticker's first three parts name the event, player and stat. */
export type StoredBook = { ticker: string; threshold: number; book: number; bookAt: string };
/** One stored game line row: its label ("AWAY at HOME"), when it was written, and each side's implied points. */
export type StoredGameLine = { game: string; madeAt: string; homeImplied: number | null; awayImplied: number | null };
export type BookSpoke = { oursBook: number; oursBook2: number; bookSrc: "book" | "game"; bookWhy: string; bookRatio: number; bookChance: number | null; bookRung: number | null; bookAt: string | null; bookImplied: number | null };
export type BookSilent = { oursBook: null; oursBook2: null; bookSrc: null; bookWhy: string };
export type BookOut = BookSpoke | BookSilent;

const logit = (p: number) => Math.log(p / (1 - p));
const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const silent = (why: string): BookSilent => ({ oursBook: null, oursBook2: null, bookSrc: null, bookWhy: why });

/** The event, player and stat a Kalshi props ticker names: its first three dash-separated parts. */
export const playerPrefix = (ticker: string) => ticker.split("-").slice(0, 3).join("-");

type PidIndex = { byName: Map<string, Map<string, { week: number; team: string }>>; history: Map<string, Array<{ week: number; line: Line }>> };
const indexes = new WeakMap<object, PidIndex>();

/** One pass over the season record (kept per season object): each name's ids with their latest team, each id's games. */
function indexOf(season: BookSeason): PidIndex {
  const kept = indexes.get(season);
  if (kept) return kept;
  const byName = new Map<string, Map<string, { week: number; team: string }>>();
  const history = new Map<string, Array<{ week: number; line: Line }>>();
  for (const g of season.games) for (const l of g.lines) {
    const key = nameKey(l.name);
    const id = l.pid || `name:${key}`;
    const ids = byName.get(key) ?? new Map<string, { week: number; team: string }>();
    const was = ids.get(id);
    if (!was || g.week >= was.week) ids.set(id, { week: g.week, team: l.team });
    byName.set(key, ids);
    history.set(id, [...(history.get(id) ?? []), { week: g.week, line: l }]);
  }
  for (const games of history.values()) games.sort((a, b) => a.week - b.week);
  const out = { byName, history };
  indexes.set(season, out);
  return out;
}

/** The one season-record player id a board name stands for (props.ts logFor's rule), or null. */
export function matchPid(season: BookSeason, name: string, teams: string): string | null {
  const latest = indexOf(season).byName.get(nameKey(name)) ?? new Map<string, { week: number; team: string }>();
  const ids = [...latest.keys()];
  if (ids.length === 1) return ids[0];
  const playing = ids.filter((id) => spellingsOneWay(latest.get(id)!.team).some((t) => teams.startsWith(t) || teams.endsWith(t)));
  return playing.length === 1 ? playing[0] : null;
}

/** The player's own past values for the stat, in week order (the history ours reads). */
export function historyOf(season: BookSeason, pid: string, stat: PropStat): number[] {
  return (indexOf(season).history.get(pid) ?? []).map((g) => statOf(g.line, stat));
}

/** f(s, t) = the stored calibration over propChance of the history scaled by s. */
export function scaled(history: number[], s: number, threshold: number, stat: PropStat, cal: Calibration): number | null {
  const raw = propChance(history.map((x) => x * s), threshold, PROP_INFO[stat].cv);
  return raw == null ? null : recalibrate(raw, cal);
}

/** The scale s in [lo, hi] with f(s, rung) = target (f is non-decreasing in s); the nearer bound when out of reach. */
export function solveRatio(history: number[], rung: number, target: number, stat: PropStat, cal: Calibration, params: P = P0): { s: number; held: boolean } | null {
  let lo: number = params.minRatio;
  let hi: number = params.maxRatio;
  const fLo = scaled(history, lo, rung, stat, cal);
  const fHi = scaled(history, hi, rung, stat, cal);
  if (fLo == null || fHi == null) return null;
  if (target <= fLo) return { s: lo, held: target < fLo };
  if (target >= fHi) return { s: hi, held: target > fHi };
  for (let i = 0; i < params.bisectSteps; i++) {
    const mid = (lo + hi) / 2;
    if ((scaled(history, mid, rung, stat, cal) ?? 0) < target) lo = mid;
    else hi = mid;
  }
  return { s: (lo + hi) / 2, held: false };
}

/** The row team's implied points from the newest game line row for the board's game written at or before the write. */
export function impliedFor(lines: StoredGameLine[], label: string, team: string, writeAt: number): number | null {
  const row = lines
    .filter((l) => l.game === label && Date.parse(l.madeAt) <= writeAt)
    .sort((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt))[0];
  if (!row) return null;
  const [away, home] = label.split(" at ");
  const is = (side: string | undefined) => !!side && spellingsBoth(side).includes(team);
  const v = is(home) ? row.homeImplied : is(away) ? row.awayImplied : null;
  return v != null && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * props-book-v1's chance per ticker (every board row gets an entry: a chance or the reason it is silent). `books` are
 * the stored pairs' book fields; `gameLines` the stored game line rows; `writeAt` the write's time (nothing later used).
 */
export function bookChallenger(games: BookGame[], season: BookSeason, cal: Calibration, books: StoredBook[], gameLines: StoredGameLine[], writeAt: number, params: P = P0): Map<string, BookOut> {
  const out = new Map<string, BookOut>();
  const newest = new Map<string, StoredBook>();
  for (const b of books) {
    const at = Date.parse(b.bookAt);
    if (!Number.isFinite(at) || at > writeAt || writeAt - at > params.maxBookAgeHours * 3600_000) continue;
    if (!(b.book > 0 && b.book < 1) || !Number.isFinite(b.threshold)) continue;
    const key = playerPrefix(b.ticker);
    const was = newest.get(key);
    if (!was || at > Date.parse(was.bookAt)) newest.set(key, b);
  }
  for (const game of games) {
    const teams = game.key.split("|")[1] ?? "";
    for (const row of game.rows) {
      if (row.ours == null) { out.set(row.ticker, silent("no own chance")); continue; }
      const pid = matchPid(season, row.player, teams);
      if (!pid) { out.set(row.ticker, silent("player not matched in the season record")); continue; }
      const history = historyOf(season, pid, row.stat);
      if (history.length < params.minGames) { out.set(row.ticker, silent(`fewer than ${params.minGames} past games`)); continue; }
      const base = scaled(history, 1, row.threshold, row.stat, cal);
      if (base == null) { out.set(row.ticker, silent(`fewer than ${params.minGames} past games`)); continue; }
      const pair = newest.get(playerPrefix(row.ticker));
      let spoke: Omit<BookSpoke, "oursBook" | "oursBook2"> | null = null;
      let s = 1;
      // props-book-v2: the anchor's residual on the log-odds scale (0 for the game source), so the pair's own rung is exact.
      let delta = 0;
      if (pair) {
        const solved = solveRatio(history, pair.threshold, pair.book, row.stat, cal, params);
        if (solved) s = solved.s;
        const fAt = solved ? scaled(history, solved.s, pair.threshold, row.stat, cal) : null;
        if (fAt != null) delta = logit(clampP(pair.book)) - logit(clampP(fAt));
        if (solved) spoke = { bookSrc: "book", bookWhy: `sportsbook line ${pair.threshold - 0.5}${solved.held ? "; ratio held" : ""}`, bookRatio: r6(solved.s), bookChance: r6(pair.book), bookRung: pair.threshold, bookAt: pair.bookAt, bookImplied: null };
      }
      if (!spoke) {
        const implied = impliedFor(gameLines, game.label, row.team, writeAt);
        if (implied == null) { out.set(row.ticker, silent(pair ? "sportsbook line unusable; no game line stored" : "no sportsbook line or game line stored")); continue; }
        const gamma = row.stat === "rush" ? params.gamma.carries : params.gamma.targets;
        s = Math.pow(implied / params.leagueImplied, gamma);
        spoke = { bookSrc: "game", bookWhy: `game line only: ${implied} implied points`, bookRatio: r6(s), bookChance: null, bookRung: null, bookAt: null, bookImplied: implied };
      }
      const moved = scaled(history, s, row.threshold, row.stat, cal);
      if (moved == null) { out.set(row.ticker, silent(`fewer than ${params.minGames} past games`)); continue; }
      const shift = logit(moved) - logit(base);
      const at = (extra: number) => r6(clampP(1 / (1 + Math.exp(-(logit(clampP(row.ours!)) + shift + extra)))));
      out.set(row.ticker, { oursBook: at(0), oursBook2: at(spoke.bookSrc === "book" ? delta : 0), ...spoke });
    }
  }
  return out;
}

/** The daily crowd row's props-book-v1 and -v2 fields: the chances (or null) and why; always both versions. */
export function bookFields(m: ReadonlyMap<string, BookOut>, ticker: string): (BookOut | BookSilent) & { bookV: string; book2V: string } {
  return { ...(m.get(ticker) ?? silent("not on the book read")), bookV: P0.version, book2V: P0.version2 };
}
