// kpm187 (register 2026-12-31-kpm187-four-hockey-clubs-read, written before this file): Kalshi writes four hockey clubs with two letters
// (LA, NJ, SJ, TB) where the league and our records write three. Here both ways are known, and a bet on a game of these clubs is read
// only when its letters can be split one way and the names in its own text say the same clubs. Every other bet never comes here. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Scheduled } from "../algo29/state.ts";
import { TEAMS } from "../bet-media/teams.ts";
import { teamByName } from "../outside/hockey-model.ts";

export const CLUBS_ID = "2026-12-31-kpm187-four-hockey-clubs-read";
/** The league's letters, and Kalshi's where they differ. */
export const SHORT: Readonly<Record<string, string>> = { LAK: "LA", NJD: "NJ", SJS: "SJ", TBL: "TB" };
/** The 32 clubs as the league writes them. */
export const ALL: readonly string[] = TEAMS.filter((t) => t.league === "NHL").map((t) => t.abbr);
/** Every way a ticker may write a club. */
export const nhlCodes = (club: string): string[] => (Object.hasOwn(SHORT, club) ? [club, SHORT[club]] : [club]);

export type Pair = { away: string; home: string; /** one of the two stands there with two letters */ short: boolean };
/** Every row of letters two clubs can give, the first one first, with all it may stand for. */
export function pairsOf(clubs: readonly string[], codes: (club: string) => string[] = nhlCodes): Map<string, Pair[]> {
  const out = new Map<string, Pair[]>();
  for (const away of clubs) for (const home of clubs) if (away !== home) for (const a of codes(away)) for (const h of codes(home)) out.set(a + h, [...(out.get(a + h) ?? []), { away, home, short: a !== away || h !== home }]);
  return out;
}
let kept: Map<string, Pair[]> | null = null;
/** What the letters of a ticker may stand for: one pair, more than one, or none. */
export const waysOf = (letters: string): readonly Pair[] => (kept ??= pairsOf(ALL)).get(letters) ?? [];

export const WHY = {
  twoWays: "its letters can be split two ways", letters: "its letters are no two clubs we know", names: "its names do not fit its letters",
  game: "no such game to come or under way in the stored week", ask: "its question is not clear",
} as const;
const TICKER = /^KXNHL([A-Z0-9]*)-\d\d[A-Z]{3}\d\d(?:\d{4})?([A-Z]+)(?:-(.+))?$/;
type Said = { id: string; event: string; outcome?: string };

/** The second look at a bet on a game of these clubs: null when letters and names say the same as the scheduled game. A game written with the league's own letters has none. */
export function doubt(b: Said, g: Scheduled): string | null {
  const m = TICKER.exec(b.id), ways = m ? waysOf(m[2]) : [];
  if (m && (m[2] === g.away + g.home || m[2] === g.home + g.away)) return null;
  if (!m || !ways.length) return WHY.letters;
  if (ways.length > 1) return WHY.twoWays;
  const [w] = ways;
  if (!g.homeNames || !g.awayNames || [w.away, w.home].sort().join() !== [g.away, g.home].sort().join()) return WHY.names;
  const both = [g.homeNames, g.awayNames], club = (name: string) => teamByName(name, both)?.abbrev ?? null;
  const sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(b.event.split(/:| \(/)[0].trim());
  if (!sides || club(sides[1]) !== w.away || club(sides[2]) !== w.home) return WHY.names;
  if (b.outcome === undefined || (m[1] !== "GAME" && m[1] !== "SPREAD")) return null;
  const named = club(b.outcome.replace(/\s+wins? by .*$/i, "")), code = (m[3] ?? "").replace(/[\d.]+$/, "");
  return named && nhlCodes(named).includes(code) ? null : WHY.names;
}

export type ClubTally = { /** Kalshi's open hockey winners, spreads and totals */ hockey: number; /** of them on a game of the four clubs */ bets: number; read: number; /** Kalshi names the league's home side first */ otherOrder: number; leftOut: Record<string, number> };
/** What became of Kalshi's hockey bets, for the status route. `read`: the running reader itself. */
export function tallyOf(rows: ReadonlyArray<Said & { venue: string; outcome: string }>, games: readonly Scheduled[], read: (b: Said & { venue: string; outcome: string }) => Scheduled | null): ClubTally {
  const t: ClubTally = { hockey: 0, bets: 0, read: 0, otherOrder: 0, leftOut: {} }, no = (why: string) => { t.leftOut[why] = (t.leftOut[why] ?? 0) + 1; };
  for (const b of rows) {
    const m = b.venue === "kalshi" ? TICKER.exec(b.id) : null;
    if (!m || !/^(GAME|SPREAD|TOTAL)$/.test(m[1])) continue;
    t.hockey++;
    const ways = waysOf(m[2]);
    if (!ways.length) { no(WHY.letters); continue; }
    if (!ways.some((w) => w.short)) continue;
    t.bets++;
    const g = read(b);
    if (g) { t.read++; if (ways[0].home !== g.home) t.otherOrder++; continue; }
    const at = games.find((x) => x.league === "NHL" && b.id.includes(`-${dayIn(x.day)}`) && ways.some((w) => [w.away, w.home].includes(x.home) && [w.away, w.home].includes(x.away)));
    no(ways.length > 1 ? WHY.twoWays : !at ? WHY.game : (doubt(b, at) ?? WHY.ask));
  }
  return t;
}
/** "2027-01-04" as a ticker writes it: "27JAN04". */
const dayIn = (day: string): string => `${day.slice(2, 4)}${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][Number(day.slice(5, 7)) - 1]}${day.slice(8)}`;
