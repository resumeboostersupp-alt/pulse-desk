// card8 (register 2026-12-31-card8-nfl-before-start-forward): the live record of our own NFL chance, behind
// /api/jobs?mode=nfl-chance-make, called twice an hour by bets5-verdicts.yml. OFF until switched on (nfl-chance-on). It asks nobody:
// the coming games and the finals are what the site keeps of nflverse's files (kv nfl-desk-core). In the last three hours before a
// game it writes our answers to 14 fixed questions down (the test) and, beside them, our chance for the stored bets with their
// price (no test). It changes no call on the boards, makes no card and never reads how a bet ended.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import { askOf } from "../algo29/state.ts";
import { freshAt, insertRows, kv, put, storedBets, toWrite, type ChanceRowIn } from "../card7/live.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { easternDay } from "../sports-slate.ts";
import { COUNTS, FITTED, START } from "./fit.ts";
import { LAST_JUDGE, LIVE, RECORD_ID, RECORD_JUDGE } from "./ids.ts";
import { chance, copyWalk, look, plainShare, QUESTIONS, takeWeek, VERSION, type Ask, type Kind, type Seen, type Walk } from "./nfl.ts";

export const RECORD_SWITCH = "card8-nfl-record-switch", KEPT_KEY = "card8-nfl-kept", CORE_KEY = "nfl-desk-core", QUESTION = "question";
const MIN = 60_000, HOUR = 60 * MIN;
const iso = (t: number) => new Date(t).toISOString();

/** A finished game. `id` is nflverse's own, "2026_17_BUF_NE"; it is also the name of the game in the record. */
export type Final = { id: string; season: number; week: number; home: string; away: string; h: number; a: number; neutral?: true };
export type Coming = { id: string; season: number; week: number; day: string; start: number | null; home: string; away: string; neutral: boolean; played: boolean };
/** Every final since the ratings' start; what was expected of a game when its rows were written [H, margin, L, total]; games without rows, by reason; games already begun at the first run. */
export type Kept = { since: string; games: Final[]; views: Record<string, readonly [number, number, number, number]>; missed: Record<string, string>; before: string[] };
export type List = { at: number | null; week: number; games: Coming[]; finals: Final[] };
export const NEUTRAL = "on a neutral floor", NO_START = "its start is not known", MISSING = "an earlier score is missing", UNSEEN = "its week was not listed in time";

export const recordSwitch = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, RECORD_SWITCH);
export async function setRecord(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "own_game_chances", "p_plain"))) return { ok: false, note: "migration 0402 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, RECORD_SWITCH, on)) };
}

/** The listed week and this season's finals, from what the NFL page keeps. Only these fields are read: the store also holds bookmakers' lines. */
export async function readList(sql: Sql): Promise<List> {
  const [r] = (await sql.query(`select (value->>'at')::float8 as at, (value->'data'->>'season')::int as season, (value->'data'->>'week')::int as week,
      (select jsonb_agg(jsonb_build_object('id', m->'id', 'season', m->'season', 'week', m->'week', 'day', m->'day', 'start', m->'kickoff', 'home', m->'home'->'team', 'away', m->'away'->'team', 'neutral', m->'neutral', 'played', m->'played')) from jsonb_array_elements(case jsonb_typeof(value->'data'->'matchups') when 'array' then value->'data'->'matchups' else '[]'::jsonb end) m) as games,
      (select jsonb_agg(jsonb_build_object('id', m->'id', 'week', m->'week', 'home', m->'home', 'away', m->'away', 'h', m->'homeScore', 'a', m->'awayScore', 'neutral', m->'neutral')) from jsonb_array_elements(case jsonb_typeof(value->'data'->'results') when 'array' then value->'data'->'results' else '[]'::jsonb end) m) as finals
    from kv where key = $1`, [CORE_KEY])) as Array<{ at: number | null; season: number | null; week: number | null; games: unknown; finals: unknown }>;
  const list = <T,>(v: unknown): T[] => (typeof v === "string" ? JSON.parse(v) : v) ?? [];
  if (!r?.season || !r.week) return { at: null, week: 0, games: [], finals: [] };
  return {
    at: r.at == null ? null : Number(r.at), week: Number(r.week), games: list<Coming>(r.games).map((g) => ({ ...g, neutral: g.neutral === true, played: g.played === true })),
    finals: list<Final & { neutral: boolean | null }>(r.finals).filter((g) => Number.isFinite(g.h) && Number.isFinite(g.a) && g.h !== null && g.a !== null)
      .map((g) => ({ id: g.id, season: Number(r.season), week: g.week, home: g.home, away: g.away, h: g.h, a: g.a, ...(g.neutral === true ? { neutral: true as const } : {}) })),
  };
}

const later = (g: { season: number; week: number }) => g.season > START.season || (g.season === START.season && g.week > START.week);
/** The finals with the newest reading of each game; games the ratings' start already holds are left out. */
export function mergeFinals(had: readonly Final[], fresh: readonly Final[]): Final[] {
  const by = new Map(had.map((g) => [g.id, g]));
  for (const g of fresh) if (later(g)) by.set(g.id, g);
  return [...by.values()].sort((a, b) => a.season - b.season || a.week - b.week || (a.id < b.id ? -1 : 1));
}
/** The fewest games a finished week can have: at most six teams rest in a week; then the four playoff rounds. */
export const LAST_WEEK = 22;
const fewest = (week: number) => (week <= 18 ? 13 : ({ 19: 6, 20: 4, 21: 2, 22: 1 } as Record<number, number>)[week] ?? 0);
/** Whether every week between the ratings' start and a game's week is there. */
export function complete(games: readonly Final[], season: number, week: number): boolean {
  const n = new Map<string, number>();
  for (const g of games) n.set(`${g.season}|${g.week}`, (n.get(`${g.season}|${g.week}`) ?? 0) + 1);
  for (let s = START.season; s <= season; s++) for (let w = s === START.season ? START.week + 1 : 1; w <= (s === season ? week - 1 : LAST_WEEK); w++) if ((n.get(`${s}|${w}`) ?? 0) < fewest(w)) return false;
  return true;
}
/** What was known before a week: the kept start and every later finished week before it. */
export function walkTo(games: readonly Final[], season: number, week: number): Walk {
  const w = copyWalk(START), weeks = new Map<string, Final[]>();
  for (const g of games) if (g.season < season || (g.season === season && g.week < week)) { const k = `${g.season}|${g.week}`; weeks.set(k, [...(weeks.get(k) ?? []), g]); }
  for (const list of weeks.values()) takeWeek(w, list.map((g) => ({ season: g.season, week: g.week, home: g.home, away: g.away, neutral: g.neutral === true, homePts: g.h, awayPts: g.a })), FITTED);
  return w;
}

export type Ahead = { g: Coming; seen: Seen | null; walk: Walk | null; /** why it has no chance */ why: string | null };
/** The games of the listed week that have not begun. */
export function aheadOf(list: List, kept: readonly Final[], now: number): Ahead[] {
  let walk: Walk | null = null, whole: boolean | null = null;
  return list.games.filter((g) => !g.played && (g.start == null || g.start > now)).map((g) => {
    whole ??= complete(kept, g.season, g.week);
    const why = g.neutral ? NEUTRAL : g.start == null ? NO_START : !whole ? MISSING : null;
    if (why) return { g, seen: null, walk: null, why };
    walk ??= walkTo(kept, g.season, g.week);
    return { g, walk, seen: look(walk, g, FITTED, COUNTS), why };
  });
}

export type RecordRun = { questions: number; bets: number; notWritten: number; finals: number; leftOut: number };
const askId = (game: string, q: Ask) => `${game}|${q.kind}|${q.side}|${q.line}`;
const emptyKept = (now: number, list: List): Kept => ({ since: iso(now), games: [], views: {}, missed: {}, before: list.games.filter((g) => g.played || (g.start != null && g.start <= now)).map((g) => g.id) });

/** One run. `dry`: counts from what is kept; nothing is written; it also runs while off. No request is ever made. */
export async function makeNfl(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}) {
  const { on } = await recordSwitch(sql), table = await hasColumn(sql, "own_game_chances", "p_plain");
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0402 has not run" : "off: nothing is written or shown" };
  const list = await readList(sql), stored = await kv<Kept>(sql, KEPT_KEY), first = !stored, kept = stored ?? emptyKept(now, list);
  const had = new Set(kept.games.map((g) => g.id)), games = mergeFinals(kept.games, list.finals), fresh = first ? [] : games.filter((g) => !had.has(g.id));
  const ahead = aheadOf(list, games, now), near = ahead.filter((x) => x.why == null && x.g.start! - now <= LIVE.writeFromH * HOUR);
  const head = { on, note: list.at == null ? "the NFL page has kept no list of games yet" : "", week: list.week, games: ahead.length, withChance: ahead.filter((x) => !x.why).length, near: near.length };
  if (opts.dry) return { ok: true, ...head };

  const run: RecordRun = { questions: 0, bets: 0, notWritten: 0, finals: 0, leftOut: 0 }, day = easternDay(now);
  // 1. What is kept goes first, so that no row stands without what was expected of its game.
  for (const x of near) kept.views[x.g.id] ??= [x.seen!.H, x.seen!.margin, x.seen!.L, x.seen!.total];
  kept.games = games;
  await put(sql, KEPT_KEY, kept);
  // 2. The 14 questions of every game near its start, then the stored bets on it.
  if (near.length) {
    const have = new Map(((await sql.query("select venue, id, game, kind from own_game_chances where version = $1 and game = any($2::text[])", [VERSION, near.map((x) => x.g.id)])) as Array<{ venue: string; id: string; game: string; kind: Kind }>).map((x) => [`${x.venue}|${x.id}`, x]));
    const row = (x: Ahead, venue: string, id: string, q: Ask): ChanceRowIn => ({ version: VERSION, venue, id, at: iso(now), day, league: "NFL", game: x.g.id, game_day: x.g.day, starts_at: iso(x.g.start!), kind: q.kind, side: q.side, line: q.line, p: chance(x.seen!, q), p_plain: plainShare(x.walk!, q), bid: null, ask: null, price_at: null });
    const asked = near.flatMap((x) => QUESTIONS.map((q) => row(x, QUESTION, askId(x.g.id, q), q))).filter((r) => !have.has(`${QUESTION}|${r.id}`));
    run.questions = await insertRows(sql, asked, day, VERSION, LIVE);
    const names = near.map((x) => ({ x, s: { league: "NFL" as const, day: x.g.day, home: x.g.home, away: x.g.away, startsAt: iso(x.g.start!) } }));
    const lines = (await storedBets(sql, now, "NFL")).flatMap((bet) => {
      const a = askOf({ venue: bet.venue, id: bet.id, eventId: "", event: bet.event, outcome: bet.outcome, other: bet.other, url: bet.url }, names.map((n) => n.s)), x = a && names.find((n) => n.s === a.g)?.x;
      return a && x ? [{ bet, ask: a.ask, x, g: { id: x.g.id, day: x.g.day, start: x.g.start!, home: x.g.home, away: x.g.away } }] : [];
    });
    const bets = toWrite(lines, have, now, (g) => g.id).map((l): ChanceRowIn => ({ ...row(l.x, l.bet.venue, l.bet.id, l.ask), ...(freshAt(l.bet, now) ? { bid: l.bet.bid, ask: l.bet.ask, price_at: l.bet.seenAt } : {}) }));
    run.bets = await insertRows(sql, bets, day, VERSION, LIVE);
    run.notWritten = asked.length + bets.length - run.questions - run.bets;
  }
  // 3. Final scores onto the rows, once.
  if (games.length) run.finals = ((await sql.query("update own_game_chances c set final_home = x.h, final_away = x.a from jsonb_to_recordset($1::jsonb) as x(id text, h smallint, a smallint) where c.version = $2 and c.game = x.id and c.final_home is null returning 1", [JSON.stringify(games.map(({ id, h, a }) => ({ id, h, a }))), VERSION])) as unknown[]).length;
  // 4. Games without rows, each counted once with its reason: when its start is near, or when its score arrives and no run had seen it.
  const lost = new Map(ahead.filter((x) => x.why && (x.g.start == null ? x.g.day <= day : x.g.start - now <= LIVE.lastMin * MIN)).map((x) => [x.g.id, x.why!]));
  const unseen = fresh.filter((g) => !kept.before.includes(g.id) && !kept.missed[g.id]).map((g) => g.id);
  if (unseen.length) {
    const rows = new Set(((await sql.query("select distinct game from own_game_chances where version = $1 and game = any($2::text[])", [VERSION, unseen])) as Array<{ game: string }>).map((x) => x.game));
    for (const g of fresh) if (unseen.includes(g.id) && !rows.has(g.id)) lost.set(g.id, g.neutral ? NEUTRAL : UNSEEN);
  }
  for (const [g, why] of lost) if (!kept.missed[g]) { kept.missed[g] = why; run.leftOut++; }
  if (run.leftOut) await put(sql, KEPT_KEY, kept);
  await sql.query(`delete from own_game_chances where version = $1 and $2::timestamptz > $3::date + interval '${LIVE.keepDaysAfterJudge} days'`, [VERSION, iso(now), LAST_JUDGE]);
  return { ok: true, ...head, record: run };
}

/** The row on /api/health, amber at worst: is the list fresh, and is no earlier score missing? Null while the record is off. */
export async function nflCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  if (!(await recordSwitch(sql)).on) return null;
  const [list, kept] = await Promise.all([readList(sql), kv<Kept>(sql, KEPT_KEY)]), age = list.at == null ? null : Math.round((now - list.at) / HOUR), limitHours = LIVE.listOldH;
  const fresh = age != null && age <= limitHours, whole = !list.games.length || complete(mergeFinals(kept?.games ?? [], list.finals), list.games[0].season, list.week), ok = fresh && whole;
  return { id: "own-nfl-chance", ok, level: ok ? "green" : "amber", ageHours: age, limitHours, text: `Our own NFL chance: the list of games was ${age == null ? "never read" : `read ${age} hours ago (limit ${limitHours})`}; ${kept?.games.length ?? 0} finished games kept${whole ? "." : ", and an earlier score is missing, so no chance is written."}` };
}

/** Counts only: never how anything came out. */
export async function nflStatus(sql: Sql, now = Date.now()) {
  const [on, table, list, kept] = await Promise.all([recordSwitch(sql), hasColumn(sql, "own_game_chances", "p_plain"), readList(sql), kv<Kept>(sql, KEPT_KEY)]);
  const rows = table ? await sql.query("select kind, venue, count(*)::int as rows, count(distinct game)::int as games, count(price_at)::int as with_price, count(distinct game) filter (where final_home is not null)::int as finished, count(*) filter (where day = $1::date)::int as today, max(at) as last from own_game_chances where version = $2 group by 1, 2 order by 1, 2", [easternDay(now), VERSION]) : "migration 0402 has not run";
  const count = (xs: readonly string[]) => xs.reduce<Record<string, number>>((o, x) => ({ ...o, [x]: (o[x] ?? 0) + 1 }), {}), ahead = aheadOf(list, mergeFinals(kept?.games ?? [], list.finals), now);
  return {
    ok: true, register: RECORD_ID, record: on, judgedOn: Object.fromEntries(Object.entries(RECORD_JUDGE).map(([k, j]) => [k, j.on])), rows, cards: "closed: a kind may have cards only after its part of the record has passed, by a new entry",
    source: { listReadAt: list.at == null ? null : iso(list.at), finalsKept: kept?.games.length ?? 0, since: kept?.since ?? null, requests: 0 },
    listed: { week: list.week, games: ahead.length, withChance: ahead.filter((x) => !x.why).length, whyNot: count(ahead.flatMap((x) => x.why ?? [])) }, gamesWithoutRows: count(Object.values(kept?.missed ?? {})), note: "Counts only. How the chances came out is read once for each kind, on its registered day.",
  };
}
