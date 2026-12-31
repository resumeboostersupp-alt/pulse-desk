// card2 (register 2026-12-31-card2-names-matched): an open question about who wins a game, set beside the lines read on time. kpm166's
// two programs decide, unchanged (match-a.ts from the title, match-b.ts from the ticker or the rule); this file only hands them
// college names in one spelling and says first which league the game is in. "Not sure" gives no line. Pure.
import { codesOf } from "../algo28/lists.ts";
import { teamsFor, type Team } from "../bet-media/teams.ts";
import { gameKeys, tickerDate } from "../game-start.ts";
import type { GameLine } from "../kpm166/lines.ts";
import { matchBoth, type Found } from "../kpm166/match.ts";
import type { GameQ } from "../kpm166/question.ts";
import { easternDay } from "../sports-slate.ts";
import { isLeague, type League } from "./ids.ts";
import { comparable, oneWord, schoolIn } from "./schools.ts";

const HOUR = 3600_000;
export const COLLEGE: ReadonlySet<string> = new Set(["NCAAMB", "NCAAF"]);
const WOMEN = /\(\s*W\s*\)|\bwom[ae]n/i;
/** The two names of a title, as the exchange writes them; null for anything but one whole game. */
export function namesOf(q: Pick<GameQ, "venue" | "event">): [string, string] | null {
  if (q.venue === "kalshi") { const m = /^(.+?) vs (.+?) \([^()]+ vs [^()]+ \([A-Z][a-z]{2} \d{1,2}\)\)$/.exec(q.event.trim()); return m && !/:/.test(m[1] + m[2]) ? [m[1], m[2]] : null; }
  const m = /^(.+?) vs\.? (.+)$/.exec(q.event.trim());
  return m && !/:|\s-\s/.test(q.event) ? [m[1], m[2]] : null;
}
/** The start as the listing tells it: Polymarket's own, Kalshi's closing time less 48 hours, and only where that is the ticker's day. */
export function listedStart(q: GameQ): number | null {
  const t = Date.parse((q.venue === "kalshi" ? q.closes : (q.game ?? q.closes)) ?? "");
  if (!Number.isFinite(t)) return null;
  if (q.venue !== "kalshi") return t;
  const k = gameKeys("kalshi", q.id)?.untimed, start = t - 48 * HOUR;
  return k && k.slice(k.indexOf("|") + 1).startsWith(tickerDate(easternDay(start))) ? start : null;
}
const kalshiLeague = (id: string): string | null => { const k = /GAME$/.test(id.split("-")[0]) ? gameKeys("kalshi", id)?.untimed : null; return k ? k.slice(0, k.indexOf("|")) : null; };

/** "Memphis Tigers" ends like a baseball team and is none. */
const ownName = (t: Team, x: string) => [t.nick, t.city, `${t.city} ${t.nick}`].some((w) => comparable(w) === comparable(x));

export type Asked = { q: GameQ; key: string; league: League; start: number | null; /** the two sides in one spelling, for one game over both exchanges */ game: string };
export type NotAsked = { key: string; why: string };
/** Which questions are about a game of the five leagues, and the league of each. Kalshi names it; for Polymarket it is told from the two teams. */
export function askedOf(list: readonly GameQ[]): { asked: Asked[]; left: NotAsked[] } {
  const asked: Asked[] = [], left: NotAsked[] = [], pairs = new Map<string, Set<string>>();
  const two = (a: string, b: string) => [a, b].sort().join("~");
  for (const q of list) {
    const lg = q.venue === "kalshi" ? kalshiLeague(q.id) : null, n = lg && COLLEGE.has(lg) ? namesOf(q) : null, [a, b] = n?.map(schoolIn) ?? [];
    if (lg && a && b) { const k = `${two(a, b)}~${gameKeys("kalshi", q.id)!.untimed.slice(lg.length + 1, lg.length + 8)}`; (pairs.get(k) ?? pairs.set(k, new Set()).get(k)!).add(lg); }
  }
  for (const q of list) {
    const key = `${q.venue}|${q.id}`, n = namesOf(q), no = (why: string) => void left.push({ key, why });
    if (!n) { no("not the winner of one whole game"); continue; }
    const said = comparable(q.outcome);
    if (!n.some((x) => comparable(x) === said)) { no("the outcome is neither team"); continue; }
    if (WOMEN.test(`${q.event} ${q.rule ?? ""}`)) { no("a women's game"); continue; }
    const start = listedStart(q), day = start == null ? null : easternDay(start), [sa, sb] = n.map(schoolIn);
    const pro = [...new Set(teamsFor(n[0]).map((t) => t.league))].filter((l) => n.every((x) => teamsFor(x).filter((t) => t.league === l && (!schoolIn(x) || ownName(t, x))).length === 1));
    let league: string | null;
    if (q.venue === "kalshi") league = kalshiLeague(q.id);
    else {
      const college = sa && sb && day ? [...(pairs.get(`${two(sa, sb)}~${tickerDate(day)}`) ?? [])] : [], all = [...pro, ...college];
      if (!all.length) { no(sa && sb ? "two schools, and the league is not known" : "teams of none of the leagues"); continue; }
      if (all.length > 1) { no("the teams fit two leagues"); continue; }
      league = all[0];
    }
    if (!league || !isLeague(league)) { no("another league"); continue; }
    let sides: [string, string];
    if (COLLEGE.has(league)) { if (!sa || !sb || sa === sb) { no("a school the table does not know"); continue; } sides = [sa, sb]; }
    else { const one = (x: string) => teamsFor(x).filter((t) => t.league === league), a = one(n[0]), b = one(n[1]); if (a.length !== 1 || b.length !== 1) { no("a team the table does not know"); continue; } sides = [a[0].abbr, b[0].abbr]; }
    asked.push({ q, key, league, start, game: gameName(league, day ?? "", sides[0], sides[1]) });
  }
  return { asked, left };
}
/** One name for a game, whichever exchange or list speaks of it. */
export const gameName = (league: string, day: string, a: string, b: string): string => `GAME|${league}|${day}|${[a, b].sort().join("|")}`;
export function lineGame(l: Pick<GameLine, "league" | "home" | "away" | "start">): string | null {
  const day = easternDay(Date.parse(l.start)), one = (n: string) => { if (COLLEGE.has(l.league ?? "")) return schoolIn(n); const t = teamsFor(n).filter((x) => x.league === l.league); return t.length === 1 ? t[0].abbr : null; };
  const h = one(l.home), a = one(l.away);
  return h && a && h !== a ? gameName(l.league!, day, h, a) : null;
}

/** College names in one spelling, everywhere the two programs look for them. */
function respelled(q: GameQ): GameQ {
  const n = namesOf(q)!, to = n.map((x) => [x, oneWord(schoolIn(x)!)] as const).sort((a, b) => b[0].length - a[0].length);
  const all = (s: string) => to.reduce((x, [from, word]) => x.split(from).join(word), s), cut = q.venue === "kalshi" ? q.event.lastIndexOf(" (", q.event.lastIndexOf(" (") - 1) : q.event.length;
  const out = to.find(([from]) => from === q.outcome.trim());
  return { ...q, event: all(q.event.slice(0, cut)) + q.event.slice(cut), outcome: out ? out[1] : schoolIn(q.outcome) ? oneWord(schoolIn(q.outcome)!) : q.outcome, rule: q.venue === "kalshi" ? q.rule : q.rule && all(q.rule) };
}
/** Every question of the five leagues beside the lines. `unknown`: names on the lists that the table does not have. */
export function besideLines(asked: readonly Asked[], lines: readonly GameLine[]): { found: Map<string, Found>; unsure: Record<string, number>; unknown: string[] } {
  const found = new Map<string, Found>(), unsure: Record<string, number> = {}, unknown = new Set<string>(), of = new Map<GameLine, GameLine>(), by = new Map<string, GameLine[]>();
  for (const l of lines) {
    if (!l.league || !isLeague(l.league)) continue;
    let as = l;
    if (COLLEGE.has(l.league)) {
      const [h, a] = [l.home, l.away].map(schoolIn);
      if (!h) unknown.add(l.home);
      if (!a) unknown.add(l.away);
      if (!h || !a) continue;
      as = { ...l, home: oneWord(h), away: oneWord(a), names: "school" };
    }
    of.set(as, l);
    by.set(l.league, [...(by.get(l.league) ?? []), as]);
  }
  const qs = asked.map((x) => ({ x, q: COLLEGE.has(x.league) ? respelled(x.q) : x.q })), codes = codesOf(qs.filter(({ q }) => q.venue === "kalshi").map(({ q }) => ({ id: q.id, outcome: q.outcome })));
  for (const { x, q } of qs) {
    const v = matchBoth(q, [by.get(x.league) ?? []], codes);
    if ("found" in v) found.set(x.key, { line: of.get(v.found.line)!, side: v.found.side });
    else { const why = "no" in v ? v.no : v.unsure; unsure[why] = (unsure[why] ?? 0) + 1; }
  }
  return { found, unsure, unknown: [...unknown].sort() };
}
