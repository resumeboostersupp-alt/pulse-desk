// card10 (register 2026-12-31-card10-mlb-before-start-forward): the live record of our own baseball chance, behind
// /api/jobs?mode=mlb-chance-make, called twice an hour by bets5-verdicts.yml. OFF until switched on (mlb-chance-on). It reads the coming
// games (free, at most four times a day) and every second day the finished scores (two credits) from The Odds API with card7's reader,
// moves the ratings on, and in the last three hours before a game writes our answers to six fixed questions down (the test) and, beside
// them, our chance for the stored bets with their price (no test). It changes no call on the boards, makes no card and never reads how
// a bet ended.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Game } from "../card7/bets.ts";
import { LIVE } from "../card7/ids.ts";
import { freshAt, insertRows, kv, OLD_LIST, put, readSource, scoresLate, STALE, storedBets, TOO_FEW, type ChanceRowIn, type Feed, type Final, type Get, type KeptGames, type KeptResults, type Quoted } from "../card7/live.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { politeFetch } from "../polite-fetch.ts";
import { easternDay } from "../sports-slate.ts";
import { askMlb, gameName, mlbTeam } from "./bets.ts";
import { COUNTS, FITTED, PARK_OF, START } from "./fit.ts";
import { RECORD_ID, RECORD_JUDGE, ROWS } from "./ids.ts";
import { chance, copyWalk, look, plainShare, QUESTIONS, RULE, takeDay, VERSION, type Ask, type Played, type Seen, type Walk } from "./mlb.ts";

export const RECORD_SWITCH = "card10-mlb-record-switch", GAMES_KEY = "card10-mlb-games", RESULTS_KEY = "card10-mlb-results", QUESTION = "question", UNSEEN = "on no list in time";
export const FEED: Feed = { sport: "baseball_mlb", games: GAMES_KEY, results: RESULTS_KEY, team: mlbTeam, least: 0 };
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, KEEP = 12 * DAY;
const iso = (t: number) => new Date(t).toISOString();

/** The finished games of the last days, and what the ratings hold of all older ones. */
export type Kept = KeptResults & { /** the first run */ since?: string; base?: Walk; /** games in `base` */ folded?: number };

export const recordSwitch = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, RECORD_SWITCH);
export async function setRecord(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "own_game_chances", "p_plain"))) return { ok: false, note: "migration 0402 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, RECORD_SWITCH, on)) };
}

/** Takes finished games into a copy of the ratings, day by day. */
export function walkOn(from: Walk, finals: readonly Final[]): Walk {
  const w = copyWalk(from), days = new Map<string, Played[]>();
  for (const [, day, , home, away, homeRuns, awayRuns] of finals) if (day > from.day) days.set(day, [...(days.get(day) ?? []), { day, season: Number(day.slice(0, 4)), home, away, park: PARK_OF[home], homeRuns, awayRuns }]);
  for (const day of [...days.keys()].sort()) takeDay(w, days.get(day)!, FITTED);
  return w;
}
/** Games older than twelve days go into the ratings for good, so that what is kept stays small; a read reaches three days back. */
export function fold(k: Kept, now: number): Kept {
  const cut = easternDay(now - KEEP), old = k.games.filter((g) => g[1] < cut);
  if (!old.length) return k;
  return { ...k, games: k.games.filter((g) => g[1] >= cut), base: walkOn(k.base ?? START, old), folded: (k.folded ?? 0) + old.length };
}
/** Our view of a game to come; who played the day before is read off the list of games, since that result may not be in yet. */
export function viewOf(w: Walk, g: Game, games: readonly Game[]): Seen {
  const before = easternDay(Date.parse(`${g.day}T17:00:00Z`) - DAY), on = (t: string) => games.some((x) => x.day === before && (x.home === t || x.away === t));
  return look(w, { day: g.day, season: Number(g.day.slice(0, 4)), home: g.home, away: g.away, park: PARK_OF[g.home] }, FITTED, COUNTS, { home: on(g.home), away: on(g.away) });
}

export type Line = { bet: Quoted; g: Game; ask: Ask; seen: Seen };
export type Now = { at: number; games: KeptGames; results: Kept; /** games of the next 48 hours */ ahead: Array<{ g: Game; seen: Seen; /** why it has no chance */ why: string | null }>; walk: Walk; requests: number; note: string };
/** Everything one run works from. Without `get` only what is kept is used. */
export async function readNow(sql: Sql, now: number, get: Get | null): Promise<Now> {
  const src = get ? await readSource(sql, now, get, FEED) : { games: (await kv<KeptGames>(sql, GAMES_KEY)) ?? { at: null, games: [] }, results: (await kv<Kept>(sql, RESULTS_KEY)) ?? { at: null, games: [], credits: { month: "", n: 0 }, holes: 0, missed: {} }, requests: 0, note: "" };
  const { games } = src, results = src.results as Kept, walk = walkOn(results.base ?? START, results.games), oldList = now - Date.parse(games.at ?? "") > 12 * HOUR, late = scoresLate(games, results, now);
  const ahead = games.games.filter((g) => g.start > now && g.start - now <= LIVE.aheadH * HOUR).map((g) => { const seen = viewOf(walk, g, games.games); return { g, seen, why: oldList ? OLD_LIST : seen.games < RULE.games ? TOO_FEW : late ? STALE : null }; });
  return { at: now, games, results, ahead, walk, requests: src.requests, note: src.note || (games.at ? "" : "no list of games is kept yet") };
}

/** Of the bets on a game, an exchange's one of each kind priced nearest 50 cents; with no fresh price only in the last minutes. */
export function pickBets(lines: readonly Line[], had: ReadonlySet<string>, now: number): Line[] {
  const best = new Map<string, Line>(), off = (l: Line) => (l.bet.bid != null && l.bet.ask != null ? Math.abs((l.bet.bid + l.bet.ask) / 2 - 0.5) : 1) + (freshAt(l.bet, now) ? 0 : 1);
  for (const l of [...lines].sort((a, b) => (a.bet.id < b.bet.id ? -1 : 1))) {
    const k = `${gameName(l.g)}|${l.bet.venue}|${l.ask.kind}`, b = best.get(k);
    if (!had.has(k) && (freshAt(l.bet, now) || l.g.start - now <= LIVE.lastMin * MIN) && (!b || off(l) < off(b))) best.set(k, l);
  }
  return [...best.values()];
}

export type RecordRun = { questions: number; bets: number; notWritten: number; finals: number; leftOut: number };
async function writeRecord(sql: Sql, r: Now): Promise<RecordRun> {
  const now = r.at, day = easternDay(now), run: RecordRun = { questions: 0, bets: 0, notWritten: 0, finals: 0, leftOut: 0 };
  const near = r.ahead.filter((x) => !x.why && x.g.start - now <= LIVE.writeFromH * HOUR), names = near.map((x) => gameName(x.g));
  if (near.length) {
    const have = (await sql.query("select venue, id, game, kind from own_game_chances where version = $1 and game = any($2::text[])", [VERSION, names])) as Array<{ venue: string; id: string; game: string; kind: string }>, ids = new Set(have.map((x) => `${x.venue}|${x.id}`));
    const row = (g: Game, seen: Seen, venue: string, id: string, q: Ask): ChanceRowIn => ({ version: VERSION, venue, id, at: iso(now), day, league: "MLB", game: gameName(g), game_day: g.day, starts_at: iso(g.start), kind: q.kind, side: q.side, line: q.line, p: chance(seen, q), p_plain: plainShare(r.walk, q), bid: null, ask: null, price_at: null });
    const asked = near.flatMap(({ g, seen }) => QUESTIONS.map((q) => row(g, seen, QUESTION, `${gameName(g)}|${q.kind}|${q.side}|${q.line}`, q))).filter((x) => !ids.has(`${QUESTION}|${x.id}`));
    run.questions = await insertRows(sql, asked, day, VERSION, ROWS);
    // Every game kept is looked at, so that a bet on a day with two games of the same teams is never given to the wrong one.
    const lines = (await storedBets(sql, now, "MLB")).flatMap((bet): Line[] => { const a = askMlb(bet, r.games.games), x = a && near.find((n) => n.g.id === a.g.id); return a && x ? [{ bet, g: a.g, ask: a.ask, seen: x.seen }] : []; });
    const bets = pickBets(lines, new Set(have.map((x) => `${x.game}|${x.venue}|${x.kind}`)), now).map((l): ChanceRowIn => ({ ...row(l.g, l.seen, l.bet.venue, l.bet.id, l.ask), ...(freshAt(l.bet, now) ? { bid: l.bet.bid, ask: l.bet.ask, price_at: l.bet.seenAt } : {}) }));
    run.bets = await insertRows(sql, bets, day, VERSION, ROWS);
    run.notWritten = asked.length + bets.length - run.questions - run.bets;
  }
  // Games without rows, each counted once with its reason: when the start is near, or when a score arrives and no run had seen the game.
  const lost = new Map(r.ahead.filter((x) => x.why && x.g.start - now <= LIVE.lastMin * MIN).map((x) => [gameName(x.g), x.why!])), done = r.results.games.map((g) => ({ game: gameName({ id: g[0], day: g[1], home: g[3], away: g[4] }), start: g[2], h: g[5], a: g[6] }));
  const first = !r.results.since;
  r.results.since ??= iso(now);
  if (done.length) {
    run.finals = ((await sql.query("update own_game_chances c set final_home = x.h, final_away = x.a from jsonb_to_recordset($1::jsonb) as x(game text, h smallint, a smallint) where c.version = $2 and c.game = x.game and c.final_home is null returning 1", [JSON.stringify(done.map(({ game, h, a }) => ({ game, h, a }))), VERSION])) as unknown[]).length;
    const since = Date.parse(r.results.since), check = done.filter((g) => g.start > since && !r.results.missed[g.game]).map((g) => g.game);
    const rows = new Set(check.length ? ((await sql.query("select distinct game from own_game_chances where version = $1 and game = any($2::text[])", [VERSION, check])) as Array<{ game: string }>).map((x) => x.game) : []);
    for (const g of check) if (!rows.has(g)) lost.set(g, UNSEEN);
  }
  for (const [g, why] of lost) if (!r.results.missed[g]) { r.results.missed[g] = why; run.leftOut++; }
  const folded = fold(r.results, now);
  if (first || run.leftOut || folded !== r.results) await put(sql, RESULTS_KEY, folded);
  await sql.query(`delete from own_game_chances where version = $1 and $2::timestamptz > $3::date + interval '${ROWS.keepDaysAfterJudge} days'`, [VERSION, iso(now), RECORD_JUDGE.on]);
  return run;
}

/** One run. `dry`: counts from what is kept; nothing is asked or written; it also runs while off. */
export async function makeMlb(sql: Sql, now = Date.now(), opts: { dry?: boolean; get?: Get } = {}) {
  const { on } = await recordSwitch(sql), table = await hasColumn(sql, "own_game_chances", "p_plain");
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0402 has not run" : "off: nothing is asked, written or shown" };
  const r = await readNow(sql, now, opts.dry ? null : (opts.get ?? (politeFetch as unknown as Get))), head = { ok: true, on, note: r.note, requests: r.requests, games: r.ahead.length, withChance: r.ahead.filter((x) => !x.why).length };
  return opts.dry ? head : { ...head, record: await writeRecord(sql, r) };
}

/** The row on /api/health, amber at worst: is the list of games being read, and the scores? Null while the record is off. */
export async function mlbCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  if (!(await recordSwitch(sql)).on) return null;
  const [g, r] = await Promise.all([kv<KeptGames>(sql, GAMES_KEY), kv<Kept>(sql, RESULTS_KEY)]), age = g?.at ? Math.round((now - Date.parse(g.at)) / HOUR) : null, limitHours = 3 * LIVE.listEveryH;
  const listOk = age != null && age <= limitHours, scoresOk = !scoresLate(g ?? { at: null, games: [] }, r, now), ok = listOk && scoresOk;
  return { id: "own-mlb-chance", ok, level: ok ? "green" : "amber", ageHours: age, limitHours, text: `Our own baseball chance: the list of games was ${age == null ? "never read" : `read ${age} hours ago (limit ${limitHours})`}; ${(r?.games.length ?? 0) + (r?.folded ?? 0)} finished games taken in${scoresOk ? "." : ", and the newest scores are over four days old."}` };
}

/** Counts only: never how anything came out. */
export async function mlbStatus(sql: Sql, now = Date.now()) {
  const [on, table, r] = await Promise.all([recordSwitch(sql), hasColumn(sql, "own_game_chances", "p_plain"), readNow(sql, now, null)]);
  const rows = table ? await sql.query("select kind, venue, count(*)::int as rows, count(distinct game)::int as games, count(price_at)::int as with_price, count(distinct game) filter (where final_home is not null)::int as finished, count(*) filter (where day = $1::date)::int as today, max(at) as last from own_game_chances where version = $2 group by 1, 2 order by 1, 2", [easternDay(now), VERSION]) : "migration 0402 has not run";
  const count = (xs: readonly string[]) => xs.reduce<Record<string, number>>((o, x) => ({ ...o, [x]: (o[x] ?? 0) + 1 }), {});
  return {
    ok: true, register: RECORD_ID, record: on, judgedOn: RECORD_JUDGE.on, gamesNeeded: RECORD_JUDGE.games, rows, cards: "closed: a kind that passed on past seasons may get cards only by a new entry",
    source: { listReadAt: r.games.at, pausedAt: r.games.pausedAt == null ? null : iso(r.games.pausedAt), namesNotKnown: r.games.unknown ?? [], scoresReadAt: r.results.at, results: r.results.games.length + (r.results.folded ?? 0), spellsWithMissingGames: r.results.holes, creditsThisMonth: r.results.credits },
    next48h: { games: r.ahead.length, withChance: r.ahead.filter((x) => !x.why).length, whyNot: count(r.ahead.flatMap((x) => x.why ?? [])) }, gamesWithoutRows: count(Object.values(r.results.missed)), note: "Counts only. How the chances came out is read once, on the registered day.",
  };
}
