// card10: which stored Kalshi and Polymarket bets are about which baseball game, and what they ask, in plain words too. On a day with
// two games of the same teams a bet is matched only when the ticker's own start time tells which game it is. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { TEAMS, teamsFor } from "../bet-media/teams.ts";
import type { Game } from "../card7/bets.ts";
import type { Ask } from "../card7/nba.ts";
import { gameStartOf } from "../game-day.ts";
import { gameKeys, tickerDate } from "../game-start.ts";

/** The source's own id is in the name, since two teams may play twice on a day. */
export const gameName = (g: Pick<Game, "day" | "home" | "away" | "id">): string => `MLB|${g.day}|${g.away}|${g.home}|${g.id}`;
const MLB = TEAMS.filter((t) => t.league === "MLB"), FULL = new Map(MLB.map((t) => [`${t.city.replace(/ (?:[A-Z]|WS)$/, "")} ${t.nick}`.toLowerCase(), t.abbr]));
FULL.set("oakland athletics", "ATH").set("las vegas athletics", "ATH").set("sacramento athletics", "ATH");
/** The one baseball team a name stands for ("Yankees", "New York Yankees", "New York Y"), by the site's short name; null when none or more than one. */
export function mlbTeam(name: string): string | null {
  const n = name.trim(), full = FULL.get(n.toLowerCase());
  if (full) return full;
  if (/^a['’]s$/i.test(n)) return "ATH";
  const hits = teamsFor(n).filter((t) => t.league === "MLB");
  return hits.length === 1 ? hits[0].abbr : null;
}
export const nickOf = (abbr: string): string | null => MLB.find((t) => t.abbr === abbr)?.nick ?? null;
/** Kalshi has written Arizona both ways. */
const codes = (abbr: string) => (abbr === "ARI" ? ["ARI", "AZ"] : [abbr]);

export type MlbBet = { venue: string; id: string; event: string; outcome: string; other: string | null; url: string };
const half = (x: string | undefined): number | null => (x && /^\d+\.5$/.test(x) ? Number(x) : null);
const NEAR = 90 * 60_000;

/** The game and the question of a stored bet on a winner, a margin or the runs in all of a whole game; null for anything else or unclear. */
export function askMlb(b: MlbBet, games: readonly Game[]): { g: Game; ask: Ask } | null {
  if (b.venue === "kalshi") {
    const m = /^KXMLB(GAME|SPREAD|TOTAL)-[A-Z0-9]+-([A-Z0-9.]+)$/.exec(b.id), key = m && gameKeys("kalshi", b.id)?.untimed;
    if (!m || !key) return null;
    const said = Date.parse(gameStartOf(b.id) ?? "");
    const hits = games.filter((g) => codes(g.home).some((h) => codes(g.away).some((a) => key === `MLB|${tickerDate(g.day)}${a}${h}` || key === `MLB|${tickerDate(g.day)}${h}${a}`)) && (!Number.isFinite(said) || Math.abs(said - g.start) <= NEAR));
    if (hits.length !== 1) return null;
    const g = hits[0];
    if (m[1] === "TOTAL") { const line = half(/^over (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1]); return line == null ? null : { g, ask: { kind: "total", side: "over", line } }; }
    const team = m[1] === "GAME" ? m[2] : m[2].replace(/[\d.]+$/, ""), side = codes(g.home).includes(team) ? "home" : codes(g.away).includes(team) ? "away" : null;
    if (!side) return null;
    if (m[1] === "GAME") return { g, ask: { kind: "winner", side, line: 0 } };
    const line = half(/\bwins? by (?:over|more than) (\d+(?:\.\d+)?)\b/i.exec(b.outcome)?.[1]);
    return line == null ? null : { g, ask: { kind: "spread", side, line } };
  }
  const slug = /\/event\/mlb-[a-z0-9]+-[a-z0-9]+-(\d{4}-\d\d-\d\d)$/.exec(b.url);
  if (b.venue !== "polymarket" || !slug || !b.other) return null;
  const title = b.event.split(":")[0].trim(), label = b.event.slice(title.length).replace(/^:\s*/, "").trim(), sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(title);
  const one = sides && mlbTeam(sides[1]), two = sides && mlbTeam(sides[2]);
  const hits = games.filter((g) => g.day === slug[1] && one && two && ((one === g.home && two === g.away) || (one === g.away && two === g.home)));
  if (hits.length !== 1) return null;
  const g = hits[0], of = (name: string) => { const t = mlbTeam(name); return t === g.home ? "home" : t === g.away ? "away" : null; };
  const total = /^O\/U (\d+(?:\.\d+)?)$/.exec(label), spread = /^Spread:? (.+?) \(([+-]\d+(?:\.\d+)?)\)$/.exec(label);
  if (total) { const line = half(total[1]); return line != null && /^over$/i.test(b.outcome) && /^under$/i.test(b.other) ? { g, ask: { kind: "total", side: "over", line } } : null; }
  const side = of(b.outcome), other = of(b.other);
  if (!side || !other || side === other) return null;
  if (!label) return { g, ask: { kind: "winner", side, line: 0 } };
  const named = spread ? of(spread[1]) : null, runs = spread ? half(spread[2].slice(1)) : null;
  if (!spread || !named || runs == null) return null;
  // "(-1.5)" on a team: it must win by over 1.5. On the other side of the same bet: the other team wins, or loses by less.
  return { g, ask: { kind: "spread", side, line: (spread[2][0] === "-" ? runs : -runs) * (named === side ? 1 : -1) } };
}

const runs = (n: number) => `${n} ${n === 1 ? "run" : "runs"}`;
/** The question in plain words, for the side the listing calls Yes. */
export function mlbQuestion(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${runs(Math.ceil(q.line))} or more in all?`;
  const [team, other] = q.side === "home" ? [home, away] : [away, home];
  if (q.kind === "winner") return `Will the ${team} beat the ${other}?`;
  if (q.line >= 0) return `Will the ${team} beat the ${other} by ${runs(Math.ceil(q.line))} or more?`;
  return `Will the ${team} win, or lose by no more than ${runs(Math.floor(-q.line))}?`;
}
/** The same bet asked from the other side, for an exchange that gives each side a name. */
export function mlbOther(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${runs(Math.floor(q.line))} or fewer in all?`;
  return mlbQuestion({ kind: q.kind, side: q.side === "home" ? "away" : "home", line: q.line === 0 ? 0 : -q.line }, home, away);
}
