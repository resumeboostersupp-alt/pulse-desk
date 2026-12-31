// card7: which stored Kalshi and Polymarket bets are about which NBA game, and what they ask, in plain words too. The game is found
// with the site's own matchers: gameKeys (game-start.ts) for a Kalshi ticker, teamsFor (bet-media/teams.ts) for names. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { TEAMS, teamsFor, type Team } from "../bet-media/teams.ts";
import { gameKeys, tickerDate } from "../game-start.ts";
import type { Ask } from "./nba.ts";

export type Game = { id: string; day: string; start: number; /** short names as the site writes them */ home: string; away: string };
export const gameName = (g: Pick<Game, "day" | "home" | "away">): string => `NBA|${g.day}|${g.away}|${g.home}`;
const NBA = TEAMS.filter((t) => t.league === "NBA");
const kept = new Map<string, string | null>();
/** The one NBA team a name stands for ("Suns", "Phoenix Suns", "Phoenix"), by its short name; null when none or more than one. */
export function nbaTeam(name: string): string | null {
  const n = name.trim();
  let got = kept.get(n);
  if (got === undefined) {
    let hits: Team[] = teamsFor(n).filter((t) => t.league === "NBA");
    if (hits.length !== 1) hits = NBA.filter((t) => n.toLowerCase().endsWith(` ${t.nick.toLowerCase()}`));
    got = hits.length === 1 ? hits[0].abbr : null;
    if (kept.size > 5000) kept.clear();
    kept.set(n, got);
  }
  return got;
}
export const nickOf = (abbr: string): string => NBA.find((t) => t.abbr === abbr)?.nick ?? abbr;

export type NbaBet = { venue: string; id: string; event: string; outcome: string; other: string | null; url: string };
const half = (x: string | undefined): number | null => (x && /^\d+\.5$/.test(x) ? Number(x) : null);

/** The game and the question of a stored bet on a winner, a spread or a total of the whole game; null for anything else or unclear. */
export function askNba(b: NbaBet, games: readonly Game[]): { g: Game; ask: Ask } | null {
  if (b.venue === "kalshi") {
    const m = /^KXNBA(GAME|SPREAD|TOTAL)-[A-Z0-9]+-([A-Z0-9.]+)$/.exec(b.id), key = m && gameKeys("kalshi", b.id)?.untimed;
    if (!m || !key) return null;
    const hits = games.filter((g) => key === `NBA|${tickerDate(g.day)}${g.away}${g.home}` || key === `NBA|${tickerDate(g.day)}${g.home}${g.away}`);
    if (hits.length !== 1) return null;
    const g = hits[0];
    if (m[1] === "TOTAL") { const line = half(/^over (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1]); return line == null ? null : { g, ask: { kind: "total", side: "over", line } }; }
    const team = m[1] === "GAME" ? m[2] : m[2].replace(/[\d.]+$/, ""), side = team === g.home ? "home" : team === g.away ? "away" : null;
    if (!side) return null;
    if (m[1] === "GAME") return { g, ask: { kind: "winner", side, line: 0 } };
    const line = half(/\bwins? by (?:over|more than) (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1]);
    return line == null ? null : { g, ask: { kind: "spread", side, line } };
  }
  const slug = /\/event\/nba-[a-z0-9]+-[a-z0-9]+-(\d{4}-\d\d-\d\d)$/.exec(b.url);
  if (b.venue !== "polymarket" || !slug || !b.other) return null;
  const title = b.event.split(":")[0].trim(), label = b.event.slice(title.length).replace(/^:\s*/, "").trim(), sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(title);
  const one = sides && nbaTeam(sides[1]), two = sides && nbaTeam(sides[2]);
  const hits = games.filter((g) => g.day === slug[1] && one && two && ((one === g.home && two === g.away) || (one === g.away && two === g.home)));
  if (hits.length !== 1) return null;
  const g = hits[0], of = (name: string) => { const t = nbaTeam(name); return t === g.home ? "home" : t === g.away ? "away" : null; };
  const total = /^O\/U (\d+(?:\.\d+)?)$/.exec(label), spread = /^Spread:? (.+?) \(([+-]\d+(?:\.\d+)?)\)$/.exec(label);
  if (total) { const line = half(total[1]); return line != null && /^over$/i.test(b.outcome) && /^under$/i.test(b.other) ? { g, ask: { kind: "total", side: "over", line } } : null; }
  const side = of(b.outcome), other = of(b.other);
  if (!side || !other || side === other) return null;
  if (!label) return { g, ask: { kind: "winner", side, line: 0 } };
  const named = spread ? of(spread[1]) : null, points = spread ? half(spread[2].slice(1)) : null;
  if (!spread || !named || points == null) return null;
  // "(-3.5)" on a team: it must win by over 3.5. On the other side of the same bet: the other team wins, or loses by less.
  const give = (spread[2][0] === "-" ? points : -points) * (named === side ? 1 : -1);
  return { g, ask: { kind: "spread", side, line: give } };
}

const points = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;
/** The question in plain words, for the side the listing calls Yes. */
export function nbaQuestion(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${points(Math.ceil(q.line))} or more in all?`;
  const [team, other] = q.side === "home" ? [home, away] : [away, home];
  if (q.kind === "winner") return `Will the ${team} beat the ${other}?`;
  if (q.line >= 0) return `Will the ${team} beat the ${other} by ${points(Math.ceil(q.line))} or more?`;
  return `Will the ${team} win, or lose by no more than ${points(Math.floor(-q.line))}?`;
}
/** The same bet asked from the other side, for an exchange that gives each side a name. */
export function nbaOther(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${points(Math.floor(q.line))} or fewer in all?`;
  return nbaQuestion({ kind: q.kind, side: q.side === "home" ? "away" : "home", line: q.line === 0 ? 0 : -q.line }, home, away);
}
