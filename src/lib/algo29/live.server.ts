// algo29: the live part of the BUYs that know the score (register 2026-12-30-algo29-score-buys-nhl-forward, -nfl-forward).
// A last step of the BUY job (bet-verdict-job.server.ts, twice an hour), OFF until switched on
// (/api/jobs?mode=algo29-on&what=record). It reads the score of running games, keeps it, and writes beside every open winner,
// spread or total bet on them the chance worked out from it. It never changes, hides or stops a BUY.
//
// Requests: one to the NHL's own score answer (api-web.nhle.com, a host the site already reads) per run, only while an NHL
// game with an open bet is on; at most 2 an hour. Once, to catch the season up: 15 schedule weeks, one a run. None else: an NFL
// score comes from the Polymarket answers the bets refresh already reads (keepPolyScores). A refusal pauses it for a day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { BoardBet } from "../bets-board.ts";
import { hasColumn } from "../game-start.server.ts";
import { politeFetch, REFUSAL_STATUSES } from "../polite-fetch.ts";
import { parseNhlWeek, type NhlWeekGame } from "../sports-slate.ts";
import { look, take, expected, teamKey, type Played, type Walk } from "./before.ts";
import { buyOf } from "./buy.ts";
import { eventsOrNone, keepLast, readKept, spreadsNote, takesOrNot } from "../kpm185/spreads.server.ts";
import { clubsNote, keepClubs, keptClubs, readsClubs } from "../kpm187/clubs.server.ts";
import { tallyOf } from "../kpm187/clubs.ts";
import { FITS, START } from "./fit.ts";
import { BUY_RULE, FIRST_DAY, FORWARD, LAST_MIN } from "./ids.ts";
import type { KeptGame, KeptLines } from "./show.ts";
import { alreadyPast, beforeChances, paceChances, scoreChances, VERSION, type Ask, type Before, type League } from "./score-chance.ts";
import { askOf, conventions, gameKey, nhlStates, playedOf, polyGame, polyRaw, polyState, type GameState, type PolyRaw, type Scheduled } from "./state.ts";

export const SWITCH = "algo29-switch", LINES = "algo29-lines", FINALS = "algo29-nhl-finals";
export type Switch = { record: boolean; show: boolean };
/** NHL seasons start in late September; the catch-up walks schedule weeks from here. */
const SEASON_FROM = "2026-09-22", SEASON = 2027;
const H = 3_600_000, DAY = 24 * H;
/** A game not known to be over is taken as running this long after its start. */
export const RUNNING_H: Record<League, number> = { NFL: 5, NHL: 4.5 };
const KEEP = { nhl: "200 days", poly: "430 days" } as const;

const json = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`; return json<T>(r?.value); };
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export async function scoreSwitch(sql: Sql): Promise<Switch> {
  const v = await kv<Partial<Switch>>(sql, SWITCH);
  return { record: v?.record === true, show: v?.show === true };
}
export async function setScoreSwitch(sql: Sql, what: string | null, on: boolean) {
  if (what !== "record" && what !== "show") return { ok: false, note: "what must be record (keep scores and write chances) or show (the line on a bet's row)" };
  if (on && !(await hasColumn(sql, "score_chances", "p_pace"))) return { ok: false, note: "migration 0393 has not run" };
  const now = { ...(await scoreSwitch(sql)), [what]: on };
  await put(sql, SWITCH, now);
  // Off for a while: the results missed since are read again, a week a run.
  const kept = on && what === "record" ? await kv<Finals>(sql, FINALS) : null;
  if (kept && kept.next == null && kept.games.length) await put(sql, FINALS, { ...kept, next: kept.games[kept.games.length - 1][1] });
  return { ok: true, ...now };
}

/** What the Polymarket answers just read say of running or finished NFL and NHL games. No request. Called by the bets refresh. */
export async function keepPolyScores(sql: Sql, events: readonly PolyRaw[]): Promise<number> {
  const said = events.filter((e) => e.live === true || e.ended === true);
  if (!said.length || !(await scoreSwitch(sql)).record || !(await hasColumn(sql, "game_states", "said"))) return 0;
  // A finished event is said once: its rows after the first say nothing new.
  const rows = await sql.query(
    `insert into game_states (game, source, read_at, said)
     select 'poly|' || (x->>'eventId'), 'poly', (x->>'readAt')::timestamptz, x from jsonb_array_elements($1::jsonb) x
     where not (coalesce((x->>'ended')::boolean, false) and exists (select 1 from game_states g where g.game = 'poly|' || (x->>'eventId') and g.source = 'poly' and (g.said->>'ended')::boolean))
     on conflict do nothing returning 1`, [JSON.stringify(said)]) as unknown[];
  return rows.length;
}
export { polyRaw };

// ------------------------------------------------------------------ the games, and our view of them before the start

type NflGame = { id: string; week: number; day: string; kickoff: number | null; home: string; away: string; margin: number | null; hs: number | null; as: number | null };
type Finals = { next: string | null; games: Array<[id: string, day: string, start: string, home: string, away: string, hs: number, as: number]>; pausedAt?: number };
type Known = Scheduled & { key: string; start: number; id: string; final: { home: number; away: number } | null; names: { home: string; away: string }; margin: number | null };

/** The NFL desk's stored week, only the fields needed. */
async function nflGames(sql: Sql): Promise<{ week: NflGame[]; done: NflGame[] }> {
  const [r] = await sql<{ m: unknown; r: unknown }>`
    select (select jsonb_agg(jsonb_build_object('id', m->'id', 'week', m->'week', 'day', m->'day', 'kickoff', m->'kickoff', 'home', m->'home'->'team', 'away', m->'away'->'team', 'margin', m->'model'->'margin', 'hs', m->'homeScore', 'as', m->'awayScore')) from jsonb_array_elements(case jsonb_typeof(value->'data'->'matchups') when 'array' then value->'data'->'matchups' else '[]'::jsonb end) m) as m,
           value->'data'->'results' as r
    from kv where key = 'nfl-desk-core'`;
  const week = json<NflGame[]>(r?.m) ?? [];
  const done = (json<Array<{ id: string; week: number; home: string; away: string; homeScore: number; awayScore: number }>>(r?.r) ?? []).map((x) => ({ id: x.id, week: x.week, day: "", kickoff: null, home: x.home, away: x.away, margin: null, hs: x.homeScore, as: x.awayScore }));
  return { week, done: done.sort((a, b) => a.week - b.week || (a.id < b.id ? -1 : 1)) };
}

const over = (g: NhlWeekGame) => (g.state === "OFF" || g.state === "FINAL") && g.home.score != null && g.away.score != null;
const real = (g: NhlWeekGame) => (g.gameType === 2 || g.gameType === 3) && !["PPD", "CNCL", "SUSP"].includes(g.scheduleState);

/** Adds the finals of a schedule week. Returns whether anything was new. */
export function addFinals(f: Finals, games: readonly NhlWeekGame[]): boolean {
  const had = new Set(f.games.map((g) => g[0])), fresh = games.filter((g) => real(g) && over(g) && !had.has(g.id) && Number(g.id.slice(0, 4)) + 1 === SEASON);
  f.games.push(...fresh.map((g) => [g.id, g.day, g.start, g.home.abbrev, g.away.abbrev, g.home.score!, g.away.score!] as Finals["games"][number]));
  f.games.sort((a, b) => (a[1] + a[2] + a[0] < b[1] + b[2] + b[0] ? -1 : 1));
  return fresh.length > 0;
}

const copy = (w: Walk): Walk => ({ season: w.season, totals: [...w.totals], teams: { ...w.teams }, elo: { ...w.elo } });
/** What is known after every game finished so far. */
export function walkOf(league: League, played: readonly Played[]): Walk {
  const walk = copy(START[league]);
  for (const p of played) take(league, walk, p);
  return walk;
}
/** Each side's expected points before a game; null where a part is not held. The NFL margin comes from the frozen game model. */
export function viewBefore(league: League, walk: Walk, g: { id: string; season: number; home: string; away: string; margin: number | null }): Before | null {
  if (league === "NFL" && g.margin == null) return null;
  if (!walk.teams[teamKey(league, g.home)] || !walk.teams[teamKey(league, g.away)]) return null;
  const x = look(league, walk, g);
  return x ? expected(x, FITS[league].before, league === "NFL" ? g.margin! : undefined) : null;
}
/** The share of past games in which the same thing happened (the nearest line of the history test). */
export function plainShare(league: League, q: Ask): number {
  const flip = q.kind === "winner" ? q.side === "away" : q.kind === "spread" && q.line < 0, side = flip ? (q.side === "home" ? "away" : "home") : q.side;
  const near = FITS[league].plain.filter((x) => x[0] === q.kind && (q.kind === "winner" || x[1] === side)).sort((a, b) => Math.abs(a[2] - Math.abs(q.line)) - Math.abs(b[2] - Math.abs(q.line)))[0];
  return flip ? 1 - near[3] : near[3];
}

type Get = (url: string, init?: RequestInit) => Promise<Response>;
async function ask(url: string, get: Get): Promise<{ body: unknown; refused: boolean }> {
  try {
    const r = await get(url, { headers: { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (REFUSAL_STATUSES.has(r.status)) return { body: null, refused: true };
    return { body: r.status === 200 ? await r.json() : null, refused: false };
  } catch { return { body: null, refused: false }; }
}

const clockWords = (s: GameState): string => (s.phase === "extra" ? "overtime" : s.league === "NFL" ? (s.phase === "break" && s.period === 2 ? "half-time" : `quarter ${s.period}`) : `period ${s.period}`) + (s.phase === "break" && !(s.league === "NFL" && s.period === 2) ? " over" : s.phase === "live" && s.left != null ? `, ${Math.floor(s.left / 60)}:${String(Math.floor(s.left % 60)).padStart(2, "0")} left` : "");
type Row = Record<string, string | number | boolean | null>;

export type StepRun = { on: boolean; requests: number; games: number; /** games still to start with a chance of ours */ ahead: number; written: number; buys: number; unknown: number; finals: number; note: string };
/** One run of the step on the board the BUY job has just read. */
export async function runScoreStep(sql: Sql, board: readonly BoardBet[], now: number, get: Get = politeFetch as Get): Promise<StepRun> {
  const run: StepRun = { on: false, requests: 0, games: 0, ahead: 0, written: 0, buys: 0, unknown: 0, finals: 0, note: "" };
  const say = (note: string): StepRun => ({ ...run, note: `with the score (algo29): ${note}` });
  if (!(await scoreSwitch(sql)).record) return say("off");
  if (!(await hasColumn(sql, "score_chances", "p_pace"))) return say("its tables are not there yet");
  run.on = true;
  const [week, core, kept] = [await kv<{ data?: { games?: NhlWeekGame[] }; pausedAt?: number }>(sql, "feed:sports-nhl"), await nflGames(sql), (await kv<Finals>(sql, FINALS)) ?? { next: SEASON_FROM, games: [] }];
  const nhl = (week?.data?.games ?? []).filter(real), paused = [week?.pausedAt, kept.pausedAt].some((t) => t != null && now - t < DAY);
  let keep = addFinals(kept, nhl);
  const fetchDay = async (url: string) => { run.requests++; const r = await ask(url, get); if (r.refused) { kept.pausedAt = now; keep = true; } return r.body; };

  const known: Known[] = [
    ...nhl.map((g): Known => ({ league: "NHL", day: g.day, home: g.home.abbrev, away: g.away.abbrev, startsAt: g.start, homeNames: g.home, awayNames: g.away, key: gameKey("NHL", g.day, g.away.abbrev, g.home.abbrev), start: Date.parse(g.start), id: g.id, final: over(g) ? { home: g.home.score!, away: g.away.score! } : null, names: { home: g.home.common, away: g.away.common }, margin: null })),
    ...core.week.filter((g) => g.kickoff != null).map((g): Known => ({ league: "NFL", day: g.day, home: g.home, away: g.away, startsAt: new Date(g.kickoff!).toISOString(), key: gameKey("NFL", g.day, g.away, g.home), start: g.kickoff!, id: g.id, final: g.hs != null && g.as != null ? { home: g.hs, away: g.as } : null, names: { home: g.home, away: g.away }, margin: g.margin })),
  ];
  const on = known.filter((g) => !g.final && g.start <= now && now - g.start < RUNNING_H[g.league] * H), ahead = known.filter((g) => !g.final && g.start > now), byKey = new Map([...on, ...ahead].map((g) => [g.key, g]));
  // kpm185: a Polymarket point spread names no team in its listing; where its own rule does, it is read under that text. Every other bet as it stands.
  const takes = new Set<League>();
  for (const [league, name] of [["NHL", "nhl"], ["NFL", "nfl"]] as const) if (await takesOrNot(sql, name, now, true)) takes.add(league);
  const spreads = await eventsOrNone(sql, byKey.size === 0 ? [] : board.map((b) => ({ venue: b.venue, id: b.id, url: b.url, event: b.event, outcome: b.outcome, other: b.otherName ?? null })), takes);
  if (byKey.size) await keepLast(sql, "lastGames", spreads.tally, now);
  // kpm187: Kalshi writes four hockey clubs with two letters; a bet on their games is read where its letters and its names agree.
  const clubs = await readsClubs(sql, "nhl", now, true), tally = clubs && byKey.size ? tallyOf(board, [...on, ...ahead], (b) => askOf({ ...b, eventId: "", url: "" }, [...on, ...ahead], true)?.g ?? null) : null;
  if (tally) await keepClubs(sql, tally, now);
  const all = byKey.size === 0 ? [] : board.flatMap((b) => { const a = askOf({ venue: b.venue, id: b.id, eventId: b.eventId, event: spreads.events.get(`${b.venue}|${b.id}`) ?? b.event, outcome: b.outcome, other: b.otherName, url: b.url }, [...on, ...ahead], clubs); return a ? [{ b, q: a.ask, g: byKey.get(gameKey(a.g.league, a.g.day, a.g.away, a.g.home))! }] : []; });

  const bets = all.filter((x) => x.g.start <= now);

  // 1. The score. NHL: its own answer, one request a day of games on.
  const states = new Map<string, GameState>(), readAt = new Date(now).toISOString();
  const days = [...new Set(bets.filter((x) => x.g.league === "NHL").map((x) => x.g.day))];
  if (!paused) for (const day of days) for (const s of nhlStates(await fetchDay(`https://api-web.nhle.com/v1/score/${day}`), readAt)) states.set(s.game, s);
  if (states.size) await sql.query(
    `insert into game_states (game, source, read_at, phase, period, left_s, home, away, starts_at, players)
     select x->>'game', 'nhl', (x->>'readAt')::timestamptz, x->>'phase', (x->>'period')::smallint, (x->>'left')::smallint, (x->>'home')::smallint, (x->>'away')::smallint, (x->>'startsAt')::timestamptz, x->'players'
     from jsonb_array_elements($1::jsonb) x on conflict do nothing`, [JSON.stringify([...states.values()])]);
  else if (!paused && !days.length && kept.next) {
    // Nothing on: one week of the season's earlier finals, until they are all here.
    const from = kept.next, body = await fetchDay(`https://api-web.nhle.com/v1/schedule/${from}`);
    if (Array.isArray((body as { gameWeek?: unknown } | null)?.gameWeek)) {
      addFinals(kept, parseNhlWeek(body));
      const next = new Date(Date.parse(`${from}T12:00:00Z`) + 7 * DAY);
      kept.next = next.getTime() > now ? null : next.toISOString().slice(0, 10);
      keep = true;
    }
  }
  // Polymarket's: only once stored rows prove which side comes first and which way the clock runs, league by league.
  const waiting: Partial<Record<League, string>> = {};
  if (on.some((g) => !states.has(g.key)) && bets.length) {
    const said = (await sql<{ said: unknown }>`select said from game_states where source = 'poly' order by read_at desc limit 6000`).flatMap((r) => json<PolyRaw>(r.said) ?? []);
    const ended: Array<Scheduled & { final: { home: number; away: number } }> = [
      // The season's results carry no day; two games between the same teams then match twice and prove nothing.
      ...core.done.filter((g) => !core.week.some((w) => w.id === g.id && w.hs != null)).map((g) => ({ league: "NFL" as const, day: "", home: g.home, away: g.away, startsAt: null, final: { home: g.hs!, away: g.as! } })),
      ...core.week.filter((g) => g.hs != null && g.as != null).map((g) => ({ league: "NFL" as const, day: g.day, home: g.home, away: g.away, startsAt: null, final: { home: g.hs!, away: g.as! } })),
      ...known.filter((g) => g.league === "NHL" && g.final).map((g) => ({ ...g, final: g.final! })),
    ];
    for (const league of ["NFL", "NHL"] as const) {
      const mine = said.filter((s) => s.league === league), finals = new Map<string, readonly [number, number]>();
      for (const e of new Map(mine.filter((s) => s.ended === true).map((s) => [s.eventId, s])).values()) {
        const at = polyGame(e, ended.flatMap((g) => (g.league !== league || (g.day && g.day !== e.day) ? [] : [{ ...g, day: e.day }])));
        const f = (at?.g as (typeof ended)[number] | undefined)?.final;
        if (at && f) finals.set(e.eventId, at.firstIsHome ? [f.home, f.away] : [f.away, f.home]);
      }
      const how = conventions(mine, finals);
      if (!how.order || !how.clock) { waiting[league] = `the way Polymarket writes it is not proved yet (${how.orderCases} finals, ${how.clockCases} clocks)`; }
      if (!how.order) continue;
      const newest = new Map<string, PolyRaw>();
      for (const s of mine) if (now - Date.parse(s.readAt) < RUNNING_H[league] * H && !newest.has(s.eventId)) newest.set(s.eventId, s);
      for (const s of newest.values()) {
        const at = polyGame(s, on), st = at && polyState(s, at, how);
        if (st && !states.has(st.game)) states.set(st.game, st);
      }
    }
  }

  // 2. The chances. One view before the game and one state a game; every bet on it at once.
  const toShow: KeptLines = { at: readAt, ...(clubs ? { clubs } : {}), games: [], lines: {} }, rows: Row[] = [], walks: Partial<Record<League, Walk>> = {};
  const walk = (league: League): Walk => (walks[league] ??= walkOf(league, league === "NHL"
    ? kept.games.map((g) => ({ id: g[0], season: SEASON, day: g[1], home: g[3], away: g[4], homePts: g[5], awayPts: g[6] }))
    : core.done.map((g) => ({ id: g.id, season: Number(g.id.slice(0, 4)), day: "", home: g.home, away: g.away, homePts: g.hs, awayPts: g.as }))));
  const caughtUp = (league: League) => league === "NFL" || kept.next == null;
  const viewOf = (g: Known) => (caughtUp(g.league) ? viewBefore(g.league, walk(g.league), { id: g.id, season: g.league === "NHL" ? SEASON : Number(g.id.slice(0, 4)), home: g.home, away: g.away, margin: g.margin }) : null);
  const plan = ({ league, day, home, away, startsAt, homeNames, awayNames }: Known): Scheduled => ({ league, day, home, away, startsAt, homeNames, awayNames });
  for (const g of on) {
    const mine = bets.filter((x) => x.g === g);
    if (mine.length) run.games++;
    const s = states.get(g.key), old = s ? (now - Date.parse(s.readAt)) / 60_000 : null, minute = s ? playedOf(s) : null;
    const view = viewOf(g);
    const why = !s ? (g.league === "NFL" ? (waiting.NFL ?? "no score was in Polymarket's answers") : "the NHL's score could not be read") : s.phase === "final" ? "the game is over" : s.phase === "extra" ? "overtime is not part of the test" : old! > BUY_RULE.oldMin ? `it was last read ${Math.round(old!)} minutes ago` : minute == null ? (waiting[g.league] ?? "the clock is not known") : !view ? (caughtUp(g.league) ? "our own view of the game before it started is missing" : "this season's earlier results are still being read") : null;
    const shown: KeptGame = { g: plan(g), pre: false, home: s?.home ?? null, away: s?.away ?? null, homeName: g.names.home, awayName: g.names.away, clock: s ? clockWords(s) : "", scoreAt: s?.readAt ?? null, why, passed: [...FITS[g.league].passed] };
    const n = toShow.games.push(shown) - 1;
    if (!mine.length) continue;
    if (why || !s || !view || minute == null) {
      run.unknown += mine.length;
      continue;
    }
    const st = { played: minute, home: s.home, away: s.away }, asks = mine.map((x) => x.q), fit = FITS[g.league];
    const p = scoreChances(g.league, fit.score, view, st, asks), pre = beforeChances(g.league, fit.score, view, asks), pace = paceChances(g.league, fit.score, view, st, asks);
    mine.forEach((x, i) => {
      if (alreadyPast(x.q, st)) return;
      const passed = fit.passed.includes(x.q.kind), w = buyOf(p[i], x.b, Date.parse(s.readAt), now, passed);
      if (w.side) run.buys++;
      toShow.lines[`${x.b.venue}|${x.b.id}`] = [n, x.q.kind, Math.round(p[i] * 1e4) / 1e4];
      rows.push({ venue: x.b.venue, id: x.b.id, at: readAt, version: VERSION, league: g.league, game: g.key, starts_at: new Date(g.start).toISOString(), early: g.start < Date.parse(FIRST_DAY), phase: "during", kind: x.q.kind, side: x.q.side, line: x.q.line, played: minute, home: s.home, away: s.away, source: s.source, score_at: s.readAt, price_at: x.b.seenAt, p: p[i], p_before: pre[i], p_pace: pace[i], p_plain: null, bid: x.b.bid, ask: x.b.ask, buy_side: w.side, cost: w.cost, fee: w.fee, edge: w.edge, why: w.why });
    });
  }
  // Before the start: the same model at 0:0 with all the time left. Shown for the whole stored week, written once or twice, just
  // before the start, for its own record.
  for (const g of ahead) {
    const mine = all.filter((x) => x.g === g), view = mine.length ? viewOf(g) : null, fit = FITS[g.league];
    if (!view) continue;
    run.ahead++;
    const n = toShow.games.push({ g: plan(g), pre: true, home: null, away: null, homeName: g.names.home, awayName: g.names.away, clock: "", scoreAt: null, why: null, passed: [...fit.passedBefore] }) - 1;
    const p = beforeChances(g.league, fit.score, view, mine.map((x) => x.q)), last = g.start - now <= LAST_MIN * 60_000;
    mine.forEach((x, i) => {
      const passed = fit.passedBefore.includes(x.q.kind);
      if (passed) toShow.lines[`${x.b.venue}|${x.b.id}`] = [n, x.q.kind, Math.round(p[i] * 1e4) / 1e4];
      if (!last) return;
      const w = buyOf(p[i], x.b, now, now, passed);
      if (w.side) run.buys++;
      rows.push({ venue: x.b.venue, id: x.b.id, at: readAt, version: VERSION, league: g.league, game: g.key, starts_at: new Date(g.start).toISOString(), early: g.start < Date.parse(FIRST_DAY), phase: "before", kind: x.q.kind, side: x.q.side, line: x.q.line, played: 0, home: 0, away: 0, source: null, score_at: null, price_at: x.b.seenAt, p: p[i], p_before: null, p_pace: null, p_plain: plainShare(g.league, x.q), bid: x.b.bid, ask: x.b.ask, buy_side: w.side, cost: w.cost, fee: w.fee, edge: w.edge, why: w.why });
    });
  }
  const cols = "venue text, id text, at timestamptz, version text, league text, game text, starts_at timestamptz, early boolean, phase text, kind text, side text, line real, played real, home smallint, away smallint, source text, score_at timestamptz, price_at timestamptz, p real, p_before real, p_pace real, p_plain real, bid real, ask real, buy_side text, cost real, fee real, edge real, why text";
  const names = cols.split(", ").map((c) => c.split(" ")[0]).join(", ");
  if (rows.length) run.written = ((await sql.query(`insert into score_chances (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols}) on conflict do nothing returning 1`, [JSON.stringify(rows)])) as unknown[]).length;

  // 3. Final scores onto the rows, and what is no longer needed off the tables.
  const finals = [...known.filter((g) => g.final).map((g) => ({ game: g.key, h: g.final!.home, a: g.final!.away })), ...[...states.values()].filter((s) => s.source === "nhl" && s.phase === "final").map((s) => ({ game: s.game, h: s.home, a: s.away })), ...kept.games.slice(-120).map((g) => ({ game: gameKey("NHL", g[1], g[4], g[3]), h: g[5], a: g[6] }))];
  if (finals.length) run.finals = ((await sql.query(`update score_chances c set final_home = x.h, final_away = x.a from (select distinct on (game) game, h, a from jsonb_to_recordset($1::jsonb) as x(game text, h smallint, a smallint) order by game) x where c.game = x.game and c.final_home is null returning 1`, [JSON.stringify(finals)])) as unknown[]).length;
  await sql.query(`delete from game_states where read_at < $1::timestamptz - (case source when 'nhl' then $2 else $3 end)::interval`, [readAt, KEEP.nhl, KEEP.poly]);
  for (const f of Object.entries(FORWARD)) if (now > Date.parse(f[1].judgeOn) + 60 * DAY) await sql.query(`delete from score_chances where league = $1 and starts_at < $2::timestamptz + interval '1 day'`, [f[0], f[1].through]);
  await put(sql, LINES, toShow);
  if (keep) await put(sql, FINALS, kept);
  return say(`${run.games} games on with ${bets.length} bets, ${run.ahead} to come; ${run.written} chances written, ${run.buys} of them BUYs, ${run.unknown} bets without a known score; ${run.finals} rows given a final score; ${run.requests} requests${spreadsNote(spreads.tally)}${clubsNote(tally)}${paused ? "; the NHL's answers are paused after a refusal" : ""}${kept.next ? `; earlier NHL results read up to ${kept.next}` : ""}`);
}

/** The lines the pages show on a bet's row while the switch is on; null when off or older than an hour. */
export async function shownLines(sql: Sql, now: number): Promise<KeptLines | null> {
  if (!(await scoreSwitch(sql)).show) return null;
  const v = await kv<KeptLines>(sql, LINES);
  return v && now - Date.parse(v.at) < H ? v : null;
}

/** Counts only: rows, games and BUYs written, never how anything came out. */
export async function scoreStatus(sql: Sql) {
  const on = await scoreSwitch(sql);
  if (!(await hasColumn(sql, "score_chances", "p_pace"))) return { ok: true, switch: on, note: "migration 0393 has not run" };
  const spreads = await readKept(sql), clubs = await keptClubs(sql);
  const [rows, states, says, kept, poly, fourClubs] = [
    await sql`select league, phase, early, count(*)::int as rows, count(distinct game)::int as games, count(buy_side)::int as buys, count(distinct game) filter (where final_home is not null)::int as finished, max(at) as last, round(avg(extract(epoch from at - score_at) / 60)::numeric, 1)::float8 as score_age_min, round(avg(extract(epoch from at - price_at) / 60)::numeric, 1)::float8 as price_age_min from score_chances group by 1, 2, 3 order by 1, 2, 3`,
    await sql`select source, count(*)::int as rows, count(distinct game)::int as games, max(read_at) as last from game_states group by 1 order by 1`,
    await sql`select said from game_states where source = 'poly' and said->>'league' = 'NFL' order by read_at desc limit 3`,
    await kv<Finals>(sql, FINALS),
    await sql`select league, phase, early, count(*)::int as rows, count(distinct id)::int as bets, count(distinct game)::int as games, count(buy_side)::int as buys from score_chances where venue = 'polymarket' and kind = 'spread' group by 1, 2, 3 order by 1, 2, 3`,
    await sql`select phase, early, count(*)::int as rows, count(distinct id)::int as bets, count(distinct game)::int as games, count(buy_side)::int as buys from score_chances where venue = 'kalshi' and league = 'NHL' and string_to_array(game, '|') && array['LAK', 'NJD', 'SJS', 'TBL'] group by 1, 2 order by 1, 2`,
  ];
  return { ok: true, switch: on, rows, states, /** kpm185 */ polymarketSpreads: { from: { nhl: spreads.nhl ?? null, nfl: spreads.nfl ?? null, nhlCards: spreads.nhlCards ?? null }, lastRun: spreads.lastGames ?? null, rows: poly }, /** kpm187 */ kalshiFourClubs: { from: { nhl: clubs.nhl ?? null, nhlCards: clubs.nhlCards ?? null }, lastRun: clubs.lastGames ?? null, rows: fourClubs }, polymarketSays: says.map((r) => json((r as { said: unknown }).said)), nhlResults: { games: kept?.games.length ?? 0, next: kept == null ? SEASON_FROM : kept.next, pausedAt: kept?.pausedAt ?? null }, note: "Counts only. How the chances and BUYs came out is read once, on the registered day." };
}
