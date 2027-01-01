// algo29: what the site is told of a running NFL or NHL game, and which stored bets are about it. Pure. Two sources:
//   nhl   the NHL's own score answer (api-web.nhle.com/v1/score/<day>): period, clock left, both scores, goals with scorers;
//   poly  the score a Polymarket event answer may carry, from answers the site already reads. It names no home side and its
//         clock is not explained, so both are PROVED from stored rows (conventions) before a chance is made from it.
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { TICKER_MONTHS } from "../game-day.ts";
import { doubt, nhlCodes } from "../kpm187/clubs.ts";
import { kalshiCodes, TEAMS } from "../nfl-data.ts";
import { teamByName, type NhlTeam } from "../outside/hockey-model.ts";
import type { Ask, League } from "./score-chance.ts";

export type Phase = "live" | "break" | "extra" | "final";
export type GameState = {
  /** 'NHL|2027-01-08|BOS|FLA': league, New York day of the start, away, home. */
  game: string;
  league: League;
  source: "nhl" | "poly";
  readAt: string;
  phase: Phase;
  period: number | null;
  /** Seconds left in the period, when the source says so. */
  left: number | null;
  home: number;
  away: number;
  startsAt: string | null;
  /** NHL: goals and assists by player so far, for the round after this one. */
  players?: Record<string, { name: string; team: string; g: number; a: number }>;
};
export const gameKey = (league: League, day: string, away: string, home: string): string => `${league}|${day}|${away}|${home}`;
const PERIOD_MIN: Record<League, number> = { NFL: 15, NHL: 20 };
const PERIODS: Record<League, number> = { NFL: 4, NHL: 3 };

/** Minutes of regulation played; null when not known or not in regulation. */
export function playedOf(s: Pick<GameState, "league" | "phase" | "period" | "left">): number | null {
  if (s.phase === "extra" || s.phase === "final" || s.period == null || s.left == null) return null;
  const len = PERIOD_MIN[s.league];
  if (s.period < 1 || s.period > PERIODS[s.league] || s.left < 0 || s.left > len * 60) return null;
  return (s.period - 1) * len + (len - s.left / 60);
}

type Any = Record<string, any>;
const int = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
const word = (x: unknown): string => (typeof x === "string" ? x : typeof x?.["default" as never] === "string" ? (x as { default: string }).default : "");

/** The games under way or over in the NHL's score answer. A game not begun gives nothing. */
export function nhlStates(body: unknown, readAt: string): GameState[] {
  const games = (body as Any | null)?.games;
  const out: GameState[] = [];
  for (const g of Array.isArray(games) ? (games as Any[]) : []) {
    if (g?.gameType !== 2 && g?.gameType !== 3) continue;
    const state = String(g?.gameState ?? ""), final = state === "OFF" || state === "FINAL", live = state === "LIVE" || state === "CRIT";
    const home = int(g?.homeTeam?.score), away = int(g?.awayTeam?.score), H = g?.homeTeam?.abbrev, A = g?.awayTeam?.abbrev, day = g?.gameDate;
    if ((!final && !live) || home == null || away == null || typeof H !== "string" || typeof A !== "string" || !/^\d{4}-\d\d-\d\d$/.test(String(day))) continue;
    const period = int(g?.periodDescriptor?.number) ?? int(g?.period), type = String(g?.periodDescriptor?.periodType ?? "REG"), left = int(g?.clock?.secondsRemaining), rest = g?.clock?.inIntermission === true;
    const players: NonNullable<GameState["players"]> = {};
    for (const x of Array.isArray(g?.goals) ? (g.goals as Any[]) : []) {
      if (x?.periodDescriptor?.periodType === "SO") continue;
      const add = (id: unknown, name: string, k: "g" | "a") => { if (typeof id === "number") { const p = (players[id] ??= { name, team: String(x?.teamAbbrev?.default ?? x?.teamAbbrev ?? ""), g: 0, a: 0 }); p[k]++; } };
      add(x?.playerId, word(x?.name), "g");
      for (const y of Array.isArray(x?.assists) ? (x.assists as Any[]) : []) add(y?.playerId, word(y?.name), "a");
    }
    out.push({
      game: gameKey("NHL", String(day), A, H), league: "NHL", source: "nhl", readAt, home, away, period,
      // In a break the clock counts the break down: the period named is over.
      phase: final ? "final" : type !== "REG" || (period ?? 0) > 3 ? "extra" : rest ? "break" : "live",
      left: final ? null : rest ? 0 : left, startsAt: typeof g?.startTimeUTC === "string" ? g.startTimeUTC : null, players,
    });
  }
  return out;
}

// ------------------------------------------------------------------ Polymarket's event answer

/** A game event as Polymarket's answer gives it, nothing worked out. */
export type PolyRaw = { eventId: string; league: League; day: string; first: string; second: string; score: string; period: string; clock: string; live: boolean | null; ended: boolean | null; readAt: string };
const text = (x: unknown): string => (typeof x === "string" || typeof x === "number" ? String(x).trim().slice(0, 40) : "");

/** What a game event says of its score, or null when it is no NFL or NHL game or holds no score. */
export function polyRaw(event: unknown, readAt: string): PolyRaw | null {
  const e = event as Any | null;
  const m = /^(nfl|nhl)-[a-z0-9]+-[a-z0-9]+-(\d{4}-\d\d-\d\d)$/.exec(String(e?.slug ?? "")), sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(String(e?.title ?? "").trim());
  const score = text(e?.score);
  if (!m || !sides || e?.id == null || !/^\d{1,3}\s*-\s*\d{1,3}$/.test(score)) return null;
  const flag = (x: unknown) => (typeof x === "boolean" ? x : null);
  return { eventId: String(e.id), league: m[1] === "nfl" ? "NFL" : "NHL", day: m[2], first: sides[1], second: sides[2], score, period: text(e.period), clock: text(e.elapsed), live: flag(e.live), ended: flag(e.ended), readAt };
}

export type Scheduled = { league: League; day: string; home: string; away: string; startsAt: string | null; homeNames?: NhlTeam; awayNames?: NhlTeam };
/** Which side of a scheduled game a name stands for. */
export function sideOf(name: string, g: Scheduled): "home" | "away" | null {
  if (g.league === "NHL") {
    if (!g.homeNames || !g.awayNames) return null;
    const t = teamByName(name, [g.homeNames, g.awayNames]);
    return t ? (t.abbrev === g.home ? "home" : "away") : null;
  }
  const n = name.trim().toLowerCase(), is = (abbr: string) => { const t = TEAMS.find((x) => x.abbr === abbr); return !!t && [t.nick, `${t.place} ${t.nick}`, t.abbr].some((x) => x.toLowerCase() === n); };
  const h = is(g.home), a = is(g.away);
  return h === a ? null : h ? "home" : "away";
}
/** The one scheduled game a Polymarket event is about, and whether its first name is the home side. */
export function polyGame(p: Pick<PolyRaw, "league" | "day" | "first" | "second">, games: readonly Scheduled[]): { g: Scheduled; firstIsHome: boolean } | null {
  const hits = games.filter((g) => g.league === p.league && g.day === p.day).flatMap((g) => { const a = sideOf(p.first, g), b = sideOf(p.second, g); return a && b && a !== b ? [{ g, firstIsHome: a === "home" }] : []; });
  return hits.length === 1 ? hits[0] : null;
}

/** What stored rows show of Polymarket's way of writing: which name the score's first number belongs to, and which way its clock runs. */
export type Conventions = { order: "first" | "second" | null; clock: "down" | "up" | null; orderCases: number; clockCases: number };
export const PROOF = { cases: 5 } as const;
const clockOf = (x: string): number | null => { const m = /^(\d{1,2}):(\d\d)$/.exec(x); return m && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };
const numbers = (s: string): [number, number] => s.split("-").map((x) => Number(x.trim())) as [number, number];

/** Proved only with five cases or more, all alike. `finals`: final score by event, first-named side first. */
export function conventions(rows: readonly PolyRaw[], finals: ReadonlyMap<string, readonly [number, number]>): Conventions {
  const order = new Set<string>(), clock = new Set<string>(), by = new Map<string, PolyRaw[]>();
  let orderCases = 0, clockCases = 0;
  for (const r of rows) by.set(r.eventId, [...(by.get(r.eventId) ?? []), r]);
  for (const [id, all] of by) {
    const list = [...all].sort((a, b) => Date.parse(a.readAt) - Date.parse(b.readAt)), end = list.filter((r) => r.ended === true).at(-1), fin = finals.get(id);
    if (end && fin && fin[0] !== fin[1]) {
      const [a, b] = numbers(end.score);
      orderCases++;
      order.add(a === fin[0] && b === fin[1] ? "first" : a === fin[1] && b === fin[0] ? "second" : "neither");
    }
    for (let i = 1; i < list.length; i++) {
      const [p, q] = [list[i - 1], list[i]], x = clockOf(p.clock), y = clockOf(q.clock);
      if (p.live !== true || q.live !== true || !p.period || p.period !== q.period || x == null || y == null || x === y) continue;
      clockCases++;
      clock.add(y < x ? "down" : "up");
    }
  }
  const one = <T extends string>(s: Set<string>, n: number, ok: readonly T[]): T | null => (n >= PROOF.cases && s.size === 1 && ok.includes([...s][0] as T) ? ([...s][0] as T) : null);
  return { order: one(order, orderCases, ["first", "second"] as const), clock: one(clock, clockCases, ["down", "up"] as const), orderCases, clockCases };
}

/** A Polymarket row as a state, once its way of writing is proved; null before. */
export function polyState(p: PolyRaw, at: { g: Scheduled; firstIsHome: boolean }, c: Conventions): GameState | null {
  if (!c.order || (p.live !== true && p.ended !== true)) return null;
  const [a, b] = numbers(p.score), first = c.order === "first" ? a : b, second = c.order === "first" ? b : a;
  const base = { game: gameKey(p.league, at.g.day, at.g.away, at.g.home), league: p.league, source: "poly" as const, readAt: p.readAt, home: at.firstIsHome ? first : second, away: at.firstIsHome ? second : first, startsAt: at.g.startsAt };
  if (p.ended === true) return { ...base, phase: "final", period: null, left: null };
  if (/^(HT|half)/i.test(p.period)) return p.league === "NFL" ? { ...base, phase: "break", period: 2, left: 0 } : null;
  const end = /^end (?:of )?q?([1-4])/i.exec(p.period), m = end ?? /^(?:[QP]([1-4])|([1-4])(?:st|nd|rd|th)?)$/i.exec(p.period);
  if (!m) return { ...base, phase: /OT/i.test(p.period) ? "extra" : "live", period: null, left: null };
  const period = Number(m[1] ?? m[2]), len = PERIOD_MIN[p.league] * 60, t = clockOf(p.clock);
  if (period > PERIODS[p.league]) return { ...base, phase: "extra", period, left: null };
  if (end) return { ...base, phase: "break", period, left: 0 };
  return { ...base, phase: "live", period, left: t == null || !c.clock || t > len ? null : c.clock === "down" ? t : len - t };
}

// ------------------------------------------------------------------ which bets are about the game

export type BetRow = { venue: string; id: string; eventId: string; event: string; outcome: string; other?: string | null; url: string };
const dayOf = (yy: string, mon: string, dd: string): string => `20${yy}-${String(TICKER_MONTHS.indexOf(mon as (typeof TICKER_MONTHS)[number]) + 1).padStart(2, "0")}-${dd}`;
/** `clubs` (kpm187): Kalshi's two letters for four hockey clubs count too, and a bet on their games is looked at twice. */
const codes = (g: Scheduled, side: "home" | "away", clubs: boolean) => (g.league === "NFL" ? kalshiCodes(g[side]) : clubs ? nhlCodes(g[side]) : [g[side]]);
const half = (x: string): number | null => (/^\d+\.5$/.test(x) ? Number(x) : null);

/** The running game any stored bet is about, whatever it asks (a player's goals, a half, a quarter); null when none or unclear. */
export function gameOf(b: Pick<BetRow, "venue" | "id" | "event" | "url">, games: readonly Scheduled[], clubs = false): Scheduled | null {
  if (b.venue === "kalshi") {
    const m = /^KX(NFL|NHL)[A-Z0-9]*-(\d\d)([A-Z]{3})(\d\d)(?:\d{4})?([A-Z]+)(?:-|$)/.exec(b.id);
    if (!m) return null;
    const day = dayOf(m[2], m[3], m[4]), hits = games.filter((g) => g.league === m[1] && g.day === day && codes(g, "home", clubs).some((h) => codes(g, "away", clubs).some((a) => m[5] === `${a}${h}` || m[5] === `${h}${a}`)));
    return hits.length !== 1 || (clubs && hits[0].league === "NHL" && doubt({ id: b.id, event: b.event }, hits[0])) ? null : hits[0];
  }
  const slug = /\/event\/(nfl|nhl)-[a-z0-9]+-[a-z0-9]+-(\d{4}-\d\d-\d\d)(?:-|$)/.exec(b.url), sides = /^(.+?) (?:vs\.?|@|at) (.+?)(?: - .*)?$/i.exec(b.event.split(":")[0].trim());
  return slug && sides ? (polyGame({ league: slug[1] === "nfl" ? "NFL" : "NHL", day: slug[2], first: sides[1], second: sides[2] }, games)?.g ?? null) : null;
}

/** The game and the ask of a stored bet on a winner, a spread or a total; null for anything else or anything unclear. */
export function askOf(b: BetRow, games: readonly Scheduled[], clubs = false): { g: Scheduled; ask: Ask } | null {
  if (b.venue === "kalshi") {
    const m = /^KX(NFL|NHL)(GAME|SPREAD|TOTAL)-(\d\d)([A-Z]{3})(\d\d)(?:\d{4})?([A-Z]+)-([A-Z0-9.]+)$/.exec(b.id);
    if (!m) return null;
    const day = dayOf(m[3], m[4], m[5]);
    const hits = games.filter((g) => g.league === m[1] && g.day === day && codes(g, "home", clubs).some((h) => codes(g, "away", clubs).some((a) => m[6] === `${a}${h}` || m[6] === `${h}${a}`)));
    if (hits.length !== 1) return null;
    const g = hits[0];
    if (clubs && g.league === "NHL" && doubt(b, g)) return null;
    if (m[2] === "TOTAL") { const line = half(/^over (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1] ?? ""); return line == null ? null : { g, ask: { kind: "total", side: "over", line } }; }
    const team = m[7].replace(/[\d.]+$/, ""), h = codes(g, "home", clubs).includes(team), a = codes(g, "away", clubs).includes(team);
    if (h === a) return null;
    const side = h ? "home" : "away";
    if (m[2] === "GAME") return m[7] === team ? { g, ask: { kind: "winner", side, line: 0 } } : null;
    const line = half(/\bwins? by (?:over|more than) (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1] ?? "");
    return line == null ? null : { g, ask: { kind: "spread", side, line } };
  }
  const slug = /\/event\/((?:nfl|nhl)-[a-z0-9]+-[a-z0-9]+-(\d{4}-\d\d-\d\d))$/.exec(b.url);
  if (b.venue !== "polymarket" || !slug || !b.other) return null;
  const title = b.event.split(":")[0].trim(), label = b.event.slice(title.length).replace(/^:\s*/, "").trim(), sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(title);
  const at = sides && polyGame({ league: slug[1].startsWith("nfl") ? "NFL" : "NHL", day: slug[2], first: sides[1], second: sides[2] }, games);
  if (!at) return null;
  const total = /^O\/U (\d+(?:\.\d+)?)$/.exec(label), spread = /^Spread:? (.+?) \(([+-]\d+(?:\.\d+)?)\)$/.exec(label);
  if (total) { const line = half(total[1]); return line != null && /^over$/i.test(b.outcome) && /^under$/i.test(b.other) ? { g: at.g, ask: { kind: "total", side: "over", line } } : null; }
  const side = sideOf(b.outcome, at.g), other = sideOf(b.other, at.g);
  if (!side || !other || side === other) return null;
  if (!label) return { g: at.g, ask: { kind: "winner", side, line: 0 } };
  const named = spread ? sideOf(spread[1], at.g) : null, points = spread ? half(spread[2].replace(/^[+-]/, "")) : null;
  if (!spread || !named || points == null) return null;
  const plus = (spread[2][0] === "-" ? -points : points) * (named === side ? 1 : -1);
  return { g: at.g, ask: { kind: "spread", side, line: plus === 0 ? 0 : -plus } };
}
