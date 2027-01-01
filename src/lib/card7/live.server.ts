// card7 (register 2026-12-31-card7-nba-before-start-forward): the live part of our own NBA chance, behind /api/jobs?mode=nba-chance-make,
// called twice an hour by bets5-verdicts.yml. OFF until switched on (nba-chance-on&what=record). It reads the coming games (free) and,
// every second day, the finished scores (two credits) from The Odds API, moves the ratings on, and in the last three hours before a
// game writes our chance down beside the price stored for the bet. It changes no call on the boards and asks no exchange.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import { withHot, type HotQuote } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { noteProviderQuota, takeQuota } from "../ingest/quota.server.ts";
import { oddsApiKey } from "../outside/the-odds-api.ts";
import { politeFetch } from "../polite-fetch.ts";
import { partShut } from "../shut-markets.ts";
import { easternDay } from "../sports-slate.ts";
import { askNba, gameName, nbaTeam, type Game } from "./bets.ts";
import { FITTED, HALF, START } from "./fit.ts";
import { LIVE, RECORD_ID, RECORD_JUDGE } from "./ids.ts";
import { spreadsAGame, type Tally } from "../kpm185/spreads.ts";
import { eventsOrNone, keepLast, readKept, takesOrNot } from "../kpm185/spreads.server.ts";
import { chance, copyWalk, look, plainShare, RULE, seasonOf, takeDay, VERSION, type Ask, type Kind, type Played, type Seen, type Walk } from "./nba.ts";

export const RECORD_SWITCH = "card7-nba-record-switch", GAMES_KEY = "card7-nba-games", RESULTS_KEY = "card7-nba-results";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, HOST = "https://api.the-odds-api.com";
const iso = (t: number) => new Date(t).toISOString();
const json = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
export const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => json<T>(((await sql.query("select value from kv where key = $1", [key])) as Array<{ value: unknown }>)[0]?.value);
export const put = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [key, JSON.stringify(value)]);

/** The coming games and those of the last days, and when the list was read. */
export type KeptGames = { at: string | null; games: Game[]; /** the last try, read or not */ tried?: number; /** a refusal: nothing is asked for a day */ pausedAt?: number; /** names the site knows no team for */ unknown?: string[] };
export type Final = [id: string, day: string, start: number, home: string, away: string, homePts: number, awayPts: number];
/** This season's finished games as read, the credits taken this month, and the games that got no chance, by reason. */
export type KeptResults = { at: string | null; tried?: number; games: Final[]; credits: { month: string; n: number }; /** spells in which finished games may be missing */ holes: number; missed: Record<string, string> };

export const recordSwitch = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, RECORD_SWITCH);
export async function setRecord(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "own_game_chances", "p_plain"))) return { ok: false, note: "migration 0402 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, RECORD_SWITCH, on)) };
}

// ------------------------------------------------------------------ the source

type Any = Record<string, unknown>;
/** card10: what differs from league to league: the source's name of it, where its games and scores are kept, its teams, and the fewest a side can score. */
export type Feed = { sport: string; games: string; results: string; team: (name: string) => string | null; least: number };
const NBA_FEED: Feed = { sport: "basketball_nba", games: GAMES_KEY, results: RESULTS_KEY, team: nbaTeam, least: 1 };
const sidesOf = (x: Any, feed: Feed): { home: string; away: string } | null => {
  const home = feed.team(String(x.home_team ?? "")), away = feed.team(String(x.away_team ?? ""));
  return home && away && home !== away ? { home, away } : null;
};
/** The games of the source's list. */
export function gamesOf(body: unknown, feed: Feed = NBA_FEED): { games: Game[]; unknown: string[] } {
  const games: Game[] = [], unknown: string[] = [];
  for (const x of Array.isArray(body) ? (body as Any[]) : []) {
    const start = Date.parse(String(x?.commence_time ?? "")), t = x && sidesOf(x, feed);
    if (x?.id == null || !Number.isFinite(start)) continue;
    if (!t) { unknown.push(`${String(x.away_team).slice(0, 40)} at ${String(x.home_team).slice(0, 40)}`); continue; }
    games.push({ id: String(x.id), day: easternDay(start), start, ...t });
  }
  return { games, unknown };
}
/** The finished games of the source's scores. A score that cannot be read, or a level one, is no result. */
export function finalsOf(body: unknown, feed: Feed = NBA_FEED): Final[] {
  return (Array.isArray(body) ? (body as Any[]) : []).flatMap((x): Final[] => {
    const start = Date.parse(String(x?.commence_time ?? "")), t = x && sidesOf(x, feed), scores = Array.isArray(x?.scores) ? (x.scores as Any[]) : [];
    if (x?.completed !== true || !t || x.id == null || !Number.isFinite(start)) return [];
    const of = (abbr: string) => { const s = scores.filter((y) => feed.team(String(y?.name ?? "")) === abbr), n = s[0]?.score == null || s[0].score === "" ? NaN : Number(s[0].score); return s.length === 1 && Number.isInteger(n) && n >= feed.least && n < 400 ? n : null; };
    const h = of(t.home), a = of(t.away);
    return h == null || a == null || h === a ? [] : [[String(x.id), easternDay(start), start, t.home, t.away, h, a]];
  });
}
/** The new list over the old: what is still to start comes from the new one alone; games of the last six days stay. */
export function mergeGames(old: readonly Game[], fresh: readonly Game[], now: number): Game[] {
  const by = new Map(old.filter((g) => g.start <= now && now - g.start < 6 * DAY).map((g) => [g.id, g]));
  for (const g of fresh) by.set(g.id, g);
  return [...by.values()].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
}

export type Get = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;
/** One request; the key goes in the header only and is never logged. */
async function ask(sql: Sql, sport: string, path: string, key: string, now: number, get: Get): Promise<{ body: unknown; refused: boolean }> {
  try {
    const r = await get(`${HOST}/v4/sports/${sport}/${path}`, { headers: { "x-api-key": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    if ([401, 403, 418, 429, 451].includes(r.status)) return { body: null, refused: true };
    const n = (h: string) => { const v = r.headers.get(h); return v == null || !Number.isFinite(Number(v)) ? null : Number(v); };
    await noteProviderQuota(sql, "the-odds-api", { used: n("x-requests-used"), remaining: n("x-requests-remaining") }, now);
    return { body: r.status === 200 ? await r.json() : null, refused: false };
  } catch { return { body: null, refused: false }; }
}

/** Whether the finished scores are due: every second day, at the first run after a night's games are over, and never without a new game. */
export function resultsDue(r: KeptResults, games: readonly Game[], now: number): boolean {
  const last = Date.parse(r.at ?? ""), hour = new Date(now).getUTCHours();
  if (r.tried != null && now - r.tried < LIVE.resultsRetryH * HOUR) return false;
  if (r.credits.month === iso(now).slice(0, 7) && r.credits.n + LIVE.creditsARead > LIVE.creditsAMonth) return false;
  if (!Number.isFinite(last)) return true;
  if (!games.some((g) => g.start + LIVE.gameH * HOUR <= now && !r.games.some((f) => f[0] === g.id))) return false;
  return now - last >= LIVE.resultsEveryH * HOUR + 12 * HOUR || (now - last >= LIVE.resultsEveryH * HOUR - HOUR && hour >= 8 && hour < 17);
}

export async function readSource(sql: Sql, now: number, get: Get, feed: Feed = NBA_FEED): Promise<{ games: KeptGames; results: KeptResults; requests: number; note: string }> {
  const month = iso(now).slice(0, 7), games = (await kv<KeptGames>(sql, feed.games)) ?? { at: null, games: [] }, results = (await kv<KeptResults>(sql, feed.results)) ?? { at: null, games: [], credits: { month, n: 0 }, holes: 0, missed: {} };
  if (results.credits.month !== month) results.credits = { month, n: 0 };
  const out = { games, results, requests: 0, note: "" }, key = oddsApiKey();
  if (!key) return { ...out, note: "no key for The Odds API here" };
  if (games.pausedAt != null && now - games.pausedAt < DAY) return { ...out, note: "The Odds API refused within the last day; not asked" };
  if (now - Math.max(Date.parse(games.at ?? "") || 0, games.tried ?? 0) >= LIVE.listEveryH * HOUR) {
    out.requests++;
    const r = await ask(sql, feed.sport, "events?dateFormat=iso", key, now, get);
    if (r.refused) { await put(sql, feed.games, { ...games, pausedAt: now }); return { ...out, note: "The Odds API refused; it is not asked for a day" }; }
    if (Array.isArray(r.body)) {
      const f = gamesOf(r.body, feed);
      out.games = { at: iso(now), games: mergeGames(games.games, f.games, now), ...(f.unknown.length ? { unknown: f.unknown.slice(0, 10) } : {}) };
      await put(sql, feed.games, out.games);
    } else {
      // Not read: the next try waits its turn too, so that four tries a day is the most.
      out.games = { ...games, tried: now };
      await put(sql, feed.games, out.games);
      out.note = "the list of games could not be read";
    }
  }
  if (resultsDue(results, out.games.games, now)) {
    results.tried = now;
    let took = 0;
    while (took < LIVE.creditsARead && (await takeQuota(sql, "the-odds-api", now)).ok) took++;
    results.credits.n += took;
    if (took === LIVE.creditsARead) {
      out.requests++;
      const r = await ask(sql, feed.sport, "scores/?daysFrom=3&dateFormat=iso", key, now, get);
      if (r.refused) { await put(sql, feed.games, { ...out.games, pausedAt: now }); out.note = "The Odds API refused; it is not asked for a day"; }
      if (Array.isArray(r.body)) {
        const had = new Set(results.games.map((g) => g[0]));
        // The answer reaches three days back: a longer wait may have lost games.
        if (results.at && now - Date.parse(results.at) > 3 * DAY) results.holes++;
        results.games.push(...finalsOf(r.body, feed).filter((g) => !had.has(g[0])));
        results.games.sort((a, b) => a[2] - b[2] || (a[0] < b[0] ? -1 : 1));
        results.at = iso(now);
      }
    } else out.note = "the month's or the day's share of The Odds API is used up; the scores wait";
    await put(sql, feed.results, results);
  }
  return out;
}

// ------------------------------------------------------------------ the chance

/** What stands after every finished game kept, day by day. */
export function walkOf(finals: readonly Final[]): Walk {
  const w = copyWalk(START), days = new Map<string, Played[]>();
  for (const [, day, , home, away, homePts, awayPts] of finals) days.set(day, [...(days.get(day) ?? []), { day, season: seasonOf(day), home, away, neutral: false, homePts, awayPts }]);
  for (const day of [...days.keys()].sort()) if (day > START.day) takeDay(w, days.get(day)!, FITTED);
  return w;
}
/** Our view of a game to come; who played the day before is read off the list of games, since that result may not be in yet. */
export function viewOf(w: Walk, g: Game, games: readonly Game[]): Seen {
  const before = easternDay(Date.parse(`${g.day}T17:00:00Z`) - DAY), on = (t: string) => games.some((x) => x.day === before && (x.home === t || x.away === t));
  return look(w, { day: g.day, season: seasonOf(g.day), home: g.home, away: g.away, neutral: false }, FITTED, { home: on(g.home), away: on(g.away) });
}

export type Quoted = { venue: string; id: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null; event: string; outcome: string; other: string | null; url: string };
export type Line = { bet: Quoted; g: Game; ask: Ask; seen: Seen; p: number; share: number; /** kpm185: a Polymarket point spread, read by its own rule; only for the records that take them */ byRule?: true };
export type Now = { at: number; games: KeptGames; results: KeptResults; /** games of the next 48 hours */ ahead: Array<{ g: Game; seen: Seen; /** why it has no chance */ why: string | null }>; lines: Line[]; /** kpm185: of the stored Polymarket spreads, how many could be read */ spreads?: Tally; /** kpm185: whether the record takes them */ takesSpreads?: boolean; requests: number; note: string };
export const TOO_FEW = `a team has fewer than ${RULE.games} results read`, STALE = "the finished scores are over four days old", OLD_LIST = "the list of games is over 12 hours old";

/** The open winner, spread and total bets stored for a league in the last 12 hours, with the newest price held of each. */
export async function storedBets(sql: Sql, now: number, league: "NBA" | "NFL" | "MLB" = "NBA"): Promise<Quoted[]> {
  const [{ readShut }, { newestAll }] = await Promise.all([import("@/lib/shut-markets.server"), import("@/lib/bets-board.server")]);
  const [rows, newest, shut] = await Promise.all([
    sql.query(`select venue, id, event, outcome, other, url, price::float8 as price, bid::float8 as bid, ask::float8 as ask, bid_size::float8 as bid_size, ask_size::float8 as ask_size, fee_rate::float8 as fee_rate, seen_at from bets
      where seen_at > $1::timestamptz - interval '12 hours' and ((venue = 'kalshi' and id ~ $2) or (venue = 'polymarket' and url like $3))`, [iso(now), `^KX${league}(GAME|SPREAD|TOTAL)-`, `%/event/${league.toLowerCase()}-%`]) as Promise<unknown> as Promise<Any[]>,
    newestAll(sql).catch(() => new Map<string, HotQuote>()), readShut(sql).catch(() => ({}))]);
  const n = (x: unknown) => (x == null ? null : Number(x));
  return partShut(withHot(rows.map((r) => ({ venue: String(r.venue), id: String(r.id), event: String(r.event), outcome: String(r.outcome), other: r.other ? String(r.other) : null, url: String(r.url ?? ""), price: n(r.price), bid: n(r.bid), ask: n(r.ask), bidSize: n(r.bid_size), askSize: n(r.ask_size), feeRate: n(r.fee_rate), seenAt: r.seen_at == null ? null : iso(new Date(r.seen_at as string).getTime()) })), newest), shut).open;
}

/** Scores not read for over four days although games were played since. */
export function scoresLate(games: KeptGames, results: KeptResults | null, now: number): boolean {
  const read = Date.parse(results?.at ?? "");
  return !(now - read <= 4 * DAY) && games.games.some((g) => g.start < now - 4 * DAY && !(g.start < read - LIVE.gameH * HOUR));
}

/** Everything one run works from. `ask`: the source may be asked when it is due; without it only what is kept is used. */
export async function readNow(sql: Sql, now: number, get: Get | null): Promise<Now> {
  const src = get ? await readSource(sql, now, get) : { games: (await kv<KeptGames>(sql, GAMES_KEY)) ?? { at: null, games: [] }, results: (await kv<KeptResults>(sql, RESULTS_KEY)) ?? { at: null, games: [], credits: { month: "", n: 0 }, holes: 0, missed: {} }, requests: 0, note: "" };
  const { games, results } = src, coming = games.games.filter((g) => g.start > now && g.start - now <= LIVE.aheadH * HOUR);
  const out: Now = { at: now, games, results, ahead: [], lines: [], requests: src.requests, note: src.note || (games.at ? "" : "no list of games is kept yet") };
  if (!coming.length) return out;
  const w = walkOf(results.games), oldList = now - Date.parse(games.at ?? "") > 12 * HOUR;
  const late = scoresLate(games, results, now);
  out.ahead = coming.map((g) => { const seen = viewOf(w, g, games.games); return { g, seen, why: oldList ? OLD_LIST : seen.games < RULE.games ? TOO_FEW : late ? STALE : null }; });
  const good = new Map(out.ahead.filter((x) => !x.why).map((x) => [x.g.id, x]));
  if (!good.size) return out;
  const list = [...good.values()].map((x) => x.g), shares = new Map<string, number>();
  // kpm185: a Polymarket point spread is read under the text its own rule gives; every other bet as it stands.
  const bets = await storedBets(sql, now), spreads = await eventsOrNone(sql, bets, new Set(["NBA"] as const));
  out.spreads = spreads.tally;
  for (const bet of bets) {
    const byRule = spreads.events.get(`${bet.venue}|${bet.id}`), a = askNba(byRule ? { ...bet, event: byRule } : bet, list);
    if (!a || HALF[a.ask.kind] == null) continue;
    const seen = good.get(a.g.id)!.seen, key = `${a.ask.kind}${a.ask.side}${a.ask.line}`;
    if (!shares.has(key)) shares.set(key, plainShare(w, a.ask));
    out.lines.push({ bet, g: a.g, ask: a.ask, seen, p: chance(seen, a.ask), share: shares.get(key)!, ...(byRule ? { byRule: true as const } : {}) });
  }
  return out;
}

// ------------------------------------------------------------------ the record

const middle = (b: Quoted) => (b.bid != null && b.ask != null ? (b.bid + b.ask) / 2 : null);
export const freshAt = (b: Quoted, now: number) => middle(b) != null && b.seenAt != null && now - Date.parse(b.seenAt) <= LIVE.freshMin * MIN;
/** The bets to write down now: every winner bet, and of a game's spreads and totals on an exchange the three priced nearest 50 cents, once each. */
export function toWrite<L extends Pick<Line, "bet" | "g" | "ask">>(lines: readonly L[], had: ReadonlyMap<string, { game: string; venue: string; kind: Kind }>, now: number, nameOf: (g: Game) => string = gameName, perKind: (l: L) => number = () => LIVE.perKind): L[] {
  const groups = new Map<string, L[]>(), out: L[] = [];
  for (const l of lines) if (l.g.start - now <= LIVE.writeFromH * HOUR && l.g.start > now) { const k = `${nameOf(l.g)}|${l.bet.venue}|${l.ask.kind}`; groups.set(k, [...(groups.get(k) ?? []), l]); }
  for (const [k, list] of groups) {
    const l0 = list[0], written = [...had.values()].filter((h) => `${h.game}|${h.venue}|${h.kind}` === k).length, off = (l: L) => { const m = middle(l.bet); return m == null ? 1 : Math.abs(m - 0.5); };
    const open = list.filter((l) => !had.has(`${l.bet.venue}|${l.bet.id}`)).sort((a, b) => off(a) - off(b) || (a.bet.id < b.bet.id ? -1 : 1));
    const take = l0.ask.kind === "winner" ? open : open.slice(0, Math.max(0, perKind(l0) - written));
    out.push(...take.filter((l) => freshAt(l.bet, now) || l.g.start - now <= LIVE.lastMin * MIN));
  }
  return out;
}

export type ChanceRowIn = { version: string; venue: string; id: string; at: string; day: string; league: string; game: string; game_day: string; starts_at: string; kind: Kind; side: Ask["side"]; line: number; p: number; p_plain: number; bid: number | null; ask: number | null; price_at: string | null };
/** Adds rows up to the version's own ceilings (card8: each version is counted alone, so that one league never takes another's place); a row already there stays as it is. */
export async function insertRows(sql: Sql, rows: readonly ChanceRowIn[], day: string, version: string, most: { rowsPerDay: number; rowsInAll: number }): Promise<number> {
  const [c] = (await sql.query("select count(*)::int as n, count(*) filter (where day = $1::date)::int as today from own_game_chances where version = $2", [day, version])) as Array<{ n: number; today: number }>;
  const fit = rows.slice(0, Math.max(0, Math.min(most.rowsPerDay - Number(c.today), most.rowsInAll - Number(c.n))));
  const cols = "version text, venue text, id text, at timestamptz, day date, league text, game text, game_day date, starts_at timestamptz, kind text, side text, line real, p real, p_plain real, bid real, ask real, price_at timestamptz", names = cols.split(", ").map((x) => x.split(" ")[0]).join(", ");
  return fit.length ? ((await sql.query(`insert into own_game_chances (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols}) on conflict do nothing returning 1`, [JSON.stringify(fit)])) as unknown[]).length : 0;
}

export type RecordRun = { written: number; notWritten: number; finals: number };
/** Writes the rows of this moment, puts final scores onto older ones and drops what is past keeping. */
export async function writeRecord(sql: Sql, r: Now): Promise<RecordRun> {
  const now = r.at, day = easternDay(now), near = r.lines.filter((l) => l.g.start - now <= LIVE.writeFromH * HOUR && (!l.byRule || r.takesSpreads === true)), run: RecordRun = { written: 0, notWritten: 0, finals: 0 };
  if (near.length) {
    const had = new Map(((await sql.query("select venue, id, game, kind from own_game_chances where version = $1 and game = any($2::text[])", [VERSION, [...new Set(near.map((l) => gameName(l.g)))]])) as Array<{ venue: string; id: string; game: string; kind: Kind }>).map((x) => [`${x.venue}|${x.id}`, x]));
    // kpm185: on a day with so many games that the day's ceiling is near, fewer of these spreads a game, so that none takes another row's place.
    const a = spreadsAGame(r.games.games.filter((g) => g.day === day).length, LIVE.rowsPerDay, LIVE.perKind);
    const rows = toWrite(near, had, now, gameName, (l) => (l.byRule ? a : LIVE.perKind)).map((l) => { const fresh = freshAt(l.bet, now); return { version: VERSION, venue: l.bet.venue, id: l.bet.id, at: iso(now), day, league: "NBA", game: gameName(l.g), game_day: l.g.day, starts_at: iso(l.g.start), kind: l.ask.kind, side: l.ask.side, line: l.ask.line, p: l.p, p_plain: l.share, bid: fresh ? l.bet.bid : null, ask: fresh ? l.bet.ask : null, price_at: fresh ? l.bet.seenAt : null }; });
    if (rows.length) {
      run.written = await insertRows(sql, rows, day, VERSION, LIVE);
      run.notWritten = rows.length - run.written;
    }
  }
  // A game about to start without a chance is counted once, with its reason.
  const matched = new Set(r.lines.map((l) => l.g.id)), missed = r.ahead.filter((x) => x.g.start - now <= LIVE.lastMin * MIN && !matched.has(x.g.id)).map((x) => [gameName(x.g), x.why ?? "no bet on it is stored"] as const).filter(([g]) => !r.results.missed[g]);
  if (missed.length) { for (const [g, why] of missed) r.results.missed[g] = why; await put(sql, RESULTS_KEY, r.results); }
  const done = r.results.games.filter((g) => now - g[2] < 12 * DAY).map((g) => ({ game: gameName({ day: g[1], home: g[3], away: g[4] }), h: g[5], a: g[6] }));
  if (done.length) run.finals = ((await sql.query("update own_game_chances c set final_home = x.h, final_away = x.a from jsonb_to_recordset($1::jsonb) as x(game text, h smallint, a smallint) where c.game = x.game and c.final_home is null returning 1", [JSON.stringify(done)])) as unknown[]).length;
  await sql.query(`delete from own_game_chances where version = $1 and game_day <= $2::date and $3::timestamptz > $4::date + interval '${LIVE.keepDaysAfterJudge} days'`, [VERSION, RECORD_JUDGE.through, iso(now), RECORD_JUDGE.on]);
  return run;
}

export type MakeAnswer = { ok: boolean; on: boolean; note: string; requests?: number; games?: number; withChance?: number; bets?: number; record?: RecordRun; cards?: unknown };
/** One run: the source when due, the rows, then the cards. `dry`: from what is kept only; nothing is asked or written; it also runs while off. */
export async function makeNba(sql: Sql, now = Date.now(), opts: { dry?: boolean; get?: Get } = {}): Promise<MakeAnswer> {
  const { on } = await recordSwitch(sql), table = await hasColumn(sql, "own_game_chances", "p_plain");
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0402 has not run" : "off: nothing is asked, written or shown" };
  const r = await readNow(sql, now, opts.dry ? null : (opts.get ?? (politeFetch as unknown as Get)));
  r.takesSpreads = await takesOrNot(sql, "nba", now, !opts.dry);
  if (!opts.dry && r.spreads) await keepLast(sql, "lastNba", r.spreads, now);
  const record = opts.dry ? undefined : await writeRecord(sql, r);
  // The record is written by now; cards that cannot be made are said, and the answer is then not ok.
  const cards = await import("./cards.server.ts").then((m) => m.makeNbaCards(sql, r, { dry: opts.dry })).catch((e: unknown) => ({ ok: false, note: e instanceof Error ? e.message.slice(0, 160) : "not made" }));
  return { ok: cards.ok, on, note: r.note, requests: r.requests, games: r.ahead.length, withChance: r.ahead.filter((x) => !x.why).length, bets: r.lines.length, ...(record ? { record } : {}), cards };
}

/** The row on /api/health, amber at worst: is the list of games being read, and the scores? Null while the record is off. */
export async function nbaCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  if (!(await recordSwitch(sql)).on) return null;
  const [g, r] = await Promise.all([kv<KeptGames>(sql, GAMES_KEY), kv<KeptResults>(sql, RESULTS_KEY)]), age = g?.at ? Math.round((now - Date.parse(g.at)) / HOUR) : null, limitHours = 3 * LIVE.listEveryH;
  const listOk = age != null && age <= limitHours, scoresOk = !scoresLate(g ?? { at: null, games: [] }, r, now), ok = listOk && scoresOk;
  return { id: "own-nba-chance", ok, level: ok ? "green" : "amber", ageHours: age, limitHours, text: `Our own NBA chance: the list of games was ${age == null ? "never read" : `read ${age} hours ago (limit ${limitHours})`}; ${r?.games.length ?? 0} finished games kept${scoresOk ? "." : ", and the newest scores are over four days old."}` };
}

/** Counts only: never how anything came out. */
export async function nbaStatus(sql: Sql, now = Date.now()) {
  const [on, table, r, cards, spreads] = await Promise.all([recordSwitch(sql), hasColumn(sql, "own_game_chances", "p_plain"), readNow(sql, now, null), import("./cards.server.ts").then((m) => m.nbaCardStatus(sql, now)), readKept(sql)]);
  const rows = table ? await sql.query("select kind, venue, count(*)::int as rows, count(distinct game)::int as games, count(price_at)::int as with_price, count(distinct game) filter (where final_home is not null)::int as finished, count(*) filter (where day = $1::date)::int as today, max(at) as last from own_game_chances where version = $2 group by 1, 2 order by 1, 2", [easternDay(now), VERSION]) : "migration 0402 has not run";
  const teams = new Map<string, number>(), why: Record<string, number> = {}, missed: Record<string, number> = {};
  for (const g of r.results.games) for (const t of [g[3], g[4]]) teams.set(t, (teams.get(t) ?? 0) + 1);
  for (const x of r.ahead) if (x.why) why[x.why] = (why[x.why] ?? 0) + 1;
  for (const w of Object.values(r.results.missed)) missed[w] = (missed[w] ?? 0) + 1;
  return {
    ok: true, register: RECORD_ID, record: on, judgedOn: RECORD_JUDGE.on, rows, cards,
    polymarketSpreads: { from: { nba: spreads.nba ?? null, nbaCards: spreads.nbaCards ?? null }, lastRun: spreads.lastNba ?? null },
    source: { listReadAt: r.games.at, pausedAt: r.games.pausedAt == null ? null : iso(r.games.pausedAt), namesNotKnown: r.games.unknown ?? [], scoresReadAt: r.results.at, results: r.results.games.length, spellsWithMissingGames: r.results.holes, creditsThisMonth: r.results.credits, teamsWithTen: [...teams.values()].filter((n) => n >= RULE.games).length },
    next48h: { games: r.ahead.length, withChance: r.ahead.filter((x) => !x.why).length, whyNot: why, bets: r.lines.length }, gamesWithoutAChance: missed, note: "Counts only. How the chances came out is read once, on the registered day.",
  };
}
