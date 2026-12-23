// NFL player props: the chance a player reaches a yardage or catch total,
// worked out from his own earlier games. Pure arithmetic, shared by the
// scoring script and the live page.
import { phi } from "./events.ts";
import type { GameRec, Line } from "./nfl-model.ts";
import { nameKey, withCursor } from "./odds.ts";

export type PropStat = "rush" | "recyds" | "rec";
export const PROP_STATS: PropStat[] = ["rush", "recyds", "rec"];

/**
 * audit14: contracts a page when the props board walks a series' open markets. Kalshi's markets list takes up to 1,000
 * a page (the 91-99c maker test walks series the same way: bets13/maker.server.ts). At 200 a page a full slate of a few
 * thousand contracts a stat took 10 to 20 requests a stat, three stats a read, on every ten-minute refresh, and a
 * slate past 4,000 contracts was cut at the 20-page stop and kept for one minute only (a partial read), so it was asked
 * again a minute later. Same contracts, same order, same pause between pages: about a fifth of the requests.
 */
export const PROPS_PAGE = 1000;
/** The page cap: 20 pages of PROPS_PAGE contracts. */
export const PROPS_PAGES = 20;
export const propsMarketsPath = (series: string, cursor: string | null | undefined) => withCursor(`/markets?series_ticker=${series}&status=open&limit=${PROPS_PAGE}`, cursor);

export const PROP_INFO: Record<PropStat, { series: string; label: string; unit: string; cv: number }> = {
  // cv is how far a typical player's games stray from his own average, as a
  // share of that average. Written down before scoring.
  rush: { series: "KXNFLRSHYDS", label: "Rushing yards", unit: "yds", cv: 0.6 },
  recyds: { series: "KXNFLRECYDS", label: "Receiving yards", unit: "yds", cv: 0.75 },
  rec: { series: "KXNFLREC", label: "Receptions", unit: "catches", cv: 0.6 },
};

export const statOf = (line: Line, stat: PropStat) => (stat === "rush" ? line.ry : stat === "recyds" ? line.recy : line.rec);

/** Reads "Jonathan Taylor: 155+" into a name and the total he must reach. */
export function parseProp(text: string | null | undefined): { name: string; threshold: number } | null {
  const match = String(text ?? "").match(/^(.+?):\s*(\d+(?:\.\d+)?)\+/);
  if (!match) return null;
  const threshold = Number(match[2]);
  return Number.isFinite(threshold) && threshold > 0 ? { name: match[1].trim(), threshold } : null;
}

/** The date in an event ticker such as KXNFLRSHYDS-26NOV29NYGIND, and the two teams run together. */
export function parsePropEvent(ticker: string | null | undefined): { day: string; teams: string } | null {
  const match = String(ticker ?? "").match(/-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})([A-Z]+)$/);
  if (!match) return null;
  const month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].indexOf(match[2]) + 1;
  return { day: `20${match[1]}-${String(month).padStart(2, "0")}-${match[3]}`, teams: match[4] };
}

/**
 * Chance of reaching at least `threshold`, from a player's earlier games.
 * Two readings are mixed. One is simply how often he has done it, which is
 * honest but jumpy with few games. The other fits a bell curve to his average
 * and spread, which is smooth but assumes a shape. The more games he has, the
 * more the plain count is trusted. Needs three games.
 */
export function propChance(history: number[], threshold: number, cv: number): number | null {
  const n = history.length;
  if (n < 3) return null;
  const mean = history.reduce((a, b) => a + b, 0) / n;
  const variance = history.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  const counted = (history.filter((x) => x >= threshold).length + 1) / (n + 2);
  // His own spread is believed in proportion to his games; the rest is the typical spread for his average.
  const sigma = Math.sqrt((n * variance + 4 * (cv * mean) ** 2) / (n + 4));
  const curve = sigma > 0 ? 1 - phi((threshold - 0.5 - mean) / sigma) : mean >= threshold ? 1 : 0;
  const p = (n * counted + 8 * curve) / (n + 8);
  return Math.min(0.99, Math.max(0.01, p));
}

/** A straight-line correction on the log-odds scale, learned from settled contracts. */
export type Calibration = { a: number; b: number };

const logit = (p: number) => Math.log(p / (1 - p));

/** Applies a correction to a raw chance. With a = 0 and b = 1 it changes nothing. */
export function recalibrate(p: number, cal: Calibration): number {
  const x = cal.a + cal.b * logit(Math.min(0.999, Math.max(0.001, p)));
  return Math.min(0.99, Math.max(0.01, 1 / (1 + Math.exp(-x))));
}

/**
 * Finds the correction that would have made raw chances match what happened:
 * the usual logistic fit, by Newton's method. Needs both outcomes present.
 */
export function fitCalibration(cases: Array<{ p: number; yes: boolean }>): Calibration {
  let a = 0;
  let b = 1;
  if (cases.length < 50) return { a, b };
  const xs = cases.map((c) => logit(Math.min(0.999, Math.max(0.001, c.p))));
  for (let step = 0; step < 25; step++) {
    let ga = 0;
    let gb = 0;
    let haa = 0;
    let hab = 0;
    let hbb = 0;
    for (let i = 0; i < cases.length; i++) {
      const q = 1 / (1 + Math.exp(-(a + b * xs[i])));
      const err = q - (cases[i].yes ? 1 : 0);
      const w = q * (1 - q);
      ga += err;
      gb += err * xs[i];
      haa += w;
      hab += w * xs[i];
      hbb += w * xs[i] * xs[i];
    }
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return Number.isFinite(a) && Number.isFinite(b) ? { a, b } : { a: 0, b: 1 };
}

/** Ways of turning a player's earlier games into a chance. Compared by scripts/backtest-props.mjs. */
export const PROP_VARIANTS = ["season", "last6", "season+defense", "last6+defense"] as const;
export type PropVariant = (typeof PROP_VARIANTS)[number];

/**
 * How much of a stat a defense has given up per game, against the league
 * average, from games before `beforeWeek`. 1 is average; above 1 is generous.
 * Believed in proportion to the games behind it and never allowed to move a
 * chance far.
 */
export function defenseFactor(games: GameRec[], stat: PropStat, defense: string, beforeWeek: number): number {
  let own = 0;
  let ownGames = 0;
  let league = 0;
  let leagueGames = 0;
  for (const game of games) {
    if (game.week >= beforeWeek) continue;
    for (const [offense, facing] of [[game.home, game.away], [game.away, game.home]]) {
      const total = game.lines.filter((line) => line.team === offense).reduce((sum, line) => sum + statOf(line, stat), 0);
      league += total;
      leagueGames += 1;
      if (facing === defense) {
        own += total;
        ownGames += 1;
      }
    }
  }
  if (!ownGames || !leagueGames || league <= 0) return 1;
  const ratio = own / ownGames / (league / leagueGames);
  const trust = ownGames / (ownGames + 6);
  return Math.min(1.25, Math.max(0.8, 1 + trust * (ratio - 1)));
}

/** The chance under one variant. `history` is oldest first; `defense` is the factor for the opponent. */
export function variantChance(variant: PropVariant, history: number[], threshold: number, cv: number, defense: number): number | null {
  const games = variant.startsWith("last6") && history.length >= 4 ? history.slice(-6) : history;
  // A generous defense makes a total easier to reach, which is the same as lowering the bar.
  const bar = variant.endsWith("+defense") ? threshold / defense : threshold;
  return propChance(games, bar, cv);
}

/**
 * Only games that have not kicked off, judged when the board is handed out, not when it was read (audit M11): the
 * board is kept for minutes and the schedule under it for minutes more, so a game could be listed as upcoming for
 * up to a quarter of an hour after kickoff, at pre-game prices.
 */
export function notStarted<B extends { games: Array<{ when: string | null }> }>(board: B, now = Date.now()): B {
  const games = board.games.filter((game) => game.when == null || !(Date.parse(game.when) <= now));
  return games.length === board.games.length ? board : { ...board, games };
}

/** One player's earlier games, oldest first. */
export type PlayerLog = Array<{ team: string; rush: number; recyds: number; rec: number }>;

/**
 * A player's earlier games, found by his name and the two teams of the game (audit L8). Logs are kept per player id:
 * two players with one name used to be merged into one history. Where a name belongs to more than one player, the
 * one whose latest team plays in this game is used; if that still does not single one out, no history is given.
 */
export function logFor(byPid: Map<string, PlayerLog>, pidsByName: Map<string, string[]>, name: string, teams: string, spellingsOf: (abbr: string) => string[]): PlayerLog {
  const pids = pidsByName.get(nameKey(name)) ?? [];
  if (pids.length === 1) return byPid.get(pids[0]) ?? [];
  const playing = pids.filter((pid) => {
    const team = byPid.get(pid)?.at(-1)?.team;
    return !!team && spellingsOf(team).some((t) => teams.startsWith(t) || teams.endsWith(t));
  });
  return playing.length === 1 ? (byPid.get(playing[0]) ?? []) : [];
}

