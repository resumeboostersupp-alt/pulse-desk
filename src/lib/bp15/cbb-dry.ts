// algo13 (2026-12-28): what the owner's dry read of CollegeBasketballData says about its games. Pure. The first read found
// no game ahead and could not say why, and it kept no game to compare with. This one counts every row it was handed by
// what became of it, keeps a private copy, and tells three cases apart for the Elo before a game:
//   fixed     filled in before tip-off and the same afterwards
//   moves     filled in before tip-off, and changed by the time the game was over
//   late      empty before tip-off, filled in only after the game (then it can never be an input)
// Answers hold counts, dates, status words and school names; never a rating.
import { parseElo, parseGames } from "./cbb.ts";
import { normSchool } from "../outside/college-hoops.ts";
import { schoolNamed } from "./names.ts";

type Row = Record<string, unknown>;
const rowsOf = (json: unknown): Row[] => (Array.isArray(json) ? json.filter((r): r is Row => r != null && typeof r === "object" && !Array.isArray(r)) : []);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const idOf = (v: unknown): string | null => (typeof v === "number" || (typeof v === "string" && v.trim()) ? String(v) : null);

export type KeptSide = { id: string | null; team: string; before: number | null; after: number | null };
export type KeptGame = { id: string; start: number; tbd: boolean; neutral: boolean; status: string; stage: "ahead" | "finished" | "other"; home: KeptSide; away: KeptSide };
/** One dry read's private copy (kv). The first read's copy has only `at` and `elo` (its `games` map was empty). */
export type DryCopy = { at: string; elo: Record<string, number>; list?: KeptGame[]; teams?: Array<{ id: string | null; school: string }> };

export const statusWord = (r: Row): string => (text(r.status) ?? "none").toLowerCase().replace(/[^a-z_ -]/g, "").slice(0, 24) || "other";

/** Every usable game of the answer, with both sides' ids and Elo before and after. */
export function keptGames(json: unknown, now: number): KeptGame[] {
  return rowsOf(json).flatMap((r): KeptGame[] => {
    const [g] = parseGames([r]);
    if (!g) return [];
    const side = (s: "home" | "away"): KeptSide => ({ id: idOf(r[`${s}TeamId`]), team: g[s], before: num(r[`${s}TeamEloStart`]), after: num(r[`${s}TeamEloEnd`]) });
    const stage = /final/.test(statusWord(r)) ? "finished" : !g.played && g.start > now ? "ahead" : "other";
    return [{ id: g.id, start: g.start, tbd: r.startTimeTbd === true, neutral: g.neutral, status: statusWord(r), stage, home: side("home"), away: side("away") }];
  });
}

/** Both final scores by game id, for the one-time fit (cbb-fit.ts). */
export const scoresOf = (json: unknown): Array<[string, [number | null, number | null]]> => rowsOf(json).flatMap((r) => { const id = idOf(r.id); return id ? [[id, [num(r.homePoints), num(r.awayPoints)]] as [string, [number | null, number | null]]] : []; });

export const keptTeams = (json: unknown): Array<{ id: string | null; school: string }> => rowsOf(json).flatMap((r) => { const school = text(r.school) ?? text(r.team); return school ? [{ id: idOf(r.id), school }] : []; });

const tally = (words: readonly string[]): Record<string, number> => words.reduce<Record<string, number>>((o, w) => ({ ...o, [w]: (o[w] ?? 0) + 1 }), {});
const iso = (t: number | undefined): string | null => (t == null ? null : new Date(t).toISOString());

/** What became of every row handed over: an empty holiday window and a filter's fault look different here. */
export function gamesSeen(json: unknown, now: number) {
  const rows = rowsOf(json);
  const starts = rows.map((r) => Date.parse(text(r.startDate) ?? "")).filter(Number.isFinite).sort((a, b) => a - b);
  const left = rows.filter((r) => parseGames([r]).length === 0);
  const list = keptGames(json, now);
  const ahead = list.filter((g) => g.stage === "ahead");
  const finished = list.filter((g) => g.stage === "finished");
  const filled = (gs: readonly KeptGame[], k: "before" | "after") => ({ both: gs.filter((g) => g.home[k] != null && g.away[k] != null).length, one: gs.filter((g) => (g.home[k] == null) !== (g.away[k] == null)).length, none: gs.filter((g) => g.home[k] == null && g.away[k] == null).length });
  return {
    handed: rows.length, firstStart: iso(starts[0]), lastStart: iso(starts.at(-1)), startAhead: starts.filter((t) => t > now).length,
    statusWords: tally(rows.map(statusWord)), statusWordsAhead: tally(rows.filter((r) => Date.parse(text(r.startDate) ?? "") > now).map(statusWord)),
    leftOut: { all: left.length, floorNotStated: left.filter((r) => typeof r.neutralSite !== "boolean").length },
    aheadWithAScore: rows.filter((r) => Date.parse(text(r.startDate) ?? "") > now && (num(r.homePoints) != null || num(r.awayPoints) != null)).length,
    ahead: ahead.length, startTimeNotSet: ahead.filter((g) => g.tbd).length, finished: finished.length,
    eloBefore: { ahead: filled(ahead, "before"), finished: filled(finished, "before") }, eloAfter: { ahead: filled(ahead, "after"), finished: filled(finished, "after") },
  };
}

export type Agree = { compared: number; same: number; withinOne: number; further: number };
export function agree(pairs: ReadonlyArray<readonly [number, number]>): Agree {
  const gap = pairs.map(([a, b]) => Math.abs(a - b));
  const same = gap.filter((g) => g < 1e-9).length;
  const near = gap.filter((g) => g <= 1).length;
  return { compared: pairs.length, same, withinOne: near - same, further: pairs.length - near };
}

const sidesOf = (g: KeptGame) => [g.home, g.away];

/** The Elo before a game, between two reads: fixed, moving or filled in late. Counts team-sides, two to a game. */
export function betweenReads(was: DryCopy, list: readonly KeptGame[]) {
  const old = new Map((was.list ?? []).filter((g) => g.stage === "ahead").map((g) => [g.id, g]));
  const part = (stage: KeptGame["stage"]) => {
    const both = list.filter((g) => g.stage === stage).flatMap((g) => { const o = old.get(g.id); return o ? [[o.home.before, g.home.before], [o.away.before, g.away.before]] as const : []; });
    return { games: both.length / 2, ...agree(both.flatMap(([a, b]) => (a != null && b != null ? [[a, b] as const] : []))), emptyThenFilled: both.filter(([a, b]) => a == null && b != null).length, stillEmpty: both.filter(([a, b]) => a == null && b == null).length, filledThenEmpty: both.filter(([a, b]) => a != null && b == null).length };
  };
  return { since: was.at, stillAhead: part("ahead"), nowFinished: part("finished") };
}

/**
 * The fallback, a team's current rating (the ratings list). `lastGame`: is it the Elo after its last finished game?
 * `nextGame`: is it the Elo the source puts before its next game? `sinceRead`: was the rating an earlier read held the Elo
 * the source later put before that team's first game after it? That last one is what a copy stored before tip-off is worth.
 */
export function ratingChecks(elo: Readonly<Record<string, number>>, list: readonly KeptGame[], was: DryCopy | null) {
  const games = [...list].sort((a, b) => a.start - b.start);
  const by = (stage: KeptGame["stage"]) => { const m = new Map<string, Array<{ start: number; side: KeptSide }>>(); for (const g of games) if (g.stage === stage) for (const side of sidesOf(g)) m.set(side.team, [...(m.get(side.team) ?? []), { start: g.start, side }]); return m; };
  const [finished, ahead] = [by("finished"), by("ahead")];
  const pairs = (m: ReturnType<typeof by>, pick: (xs: Array<{ start: number; side: KeptSide }>) => number | null | undefined, from: Readonly<Record<string, number>>) => [...m].flatMap(([team, xs]) => { const x = pick(xs); return x != null && from[team] != null ? [[from[team], x] as const] : []; });
  // A game under way when the earlier read was made may already have moved the rating: the first game starting after it counts.
  const then = was ? Date.parse(was.at) : NaN;
  const quiet = (xs: Array<{ start: number }>) => !xs.some((x) => x.start <= then && x.start > then - 6 * 3600_000);
  return {
    lastGame: agree(pairs(finished, (xs) => xs.at(-1)!.side.after, elo)),
    nextGame: agree(pairs(ahead, (xs) => xs[0].side.before, elo)),
    sinceRead: was ? { since: was.at, ...agree(pairs(finished, (xs) => (quiet(xs) ? xs.find((x) => x.start > then)?.side.before : null), was.elo)) } : null,
  };
}

/** Names, by the whole-name rule a stored chance would use (algo25: the page's looser one gave USC Upstate to USC): what no school answers to, the schools no name reached, and every match made by another form (to be read by eye). */
export function namesSeen(names: readonly string[], teams: readonly string[], list: readonly KeptGame[]) {
  const all = [...teams];
  const hit = [...new Set(names)].sort().map((n) => [n, schoolNamed(n, all)] as const);
  const reached = new Set(hit.map(([, t]) => t));
  const inGames = [...new Set(list.flatMap((g) => sidesOf(g).map((s) => s.team)))];
  return {
    exchange: hit.length, matched: hit.filter(([, t]) => t != null).length, unmatched: hit.filter(([, t]) => t == null).map(([n]) => n),
    schoolsNotReached: all.filter((t) => !reached.has(t)).sort(),
    byAnotherForm: Object.fromEntries(hit.flatMap(([n, t]) => (t != null && normSchool(n) !== normSchool(t) ? [[n, t]] : []))),
    gameTeamsNotOnTheList: inGames.filter((t) => !all.includes(t)).length,
  };
}

export const eloRecord = (json: unknown): Record<string, number> => Object.fromEntries(parseElo(json));
