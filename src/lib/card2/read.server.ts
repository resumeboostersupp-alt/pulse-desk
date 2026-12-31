// card2 (register 2026-12-31-card2-lines-on-time-rule): the step behind /api/jobs?mode=line-read, called by the Watch right after its
// lanes have stored the exchanges' prices. OFF until switched on. At most three requests a day to The Odds API, through that host's
// one reader (outside/the-odds-api.ts readOnTime: its count, pacing and stop), and the answers go into game_lines alone, under ids
// of their own. How a bet ended is never read here.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import type { HotQuote } from "../bets-board.ts";
import { periods } from "../ingest/quota.ts";
import { quotaCounts } from "../ingest/quota.server.ts";
import { storedLines, writeLines } from "../kpm166/lines.server.ts";
import { lineTables } from "../kpm166/table.server.ts";
import type { GameLine } from "../kpm166/lines.ts";
import type { GameQ } from "../kpm166/question.ts";
import { oddsApiKey, readOnTime } from "../outside/the-odds-api.ts";
import { easternDay } from "../sports-slate.ts";
import { askedOf, COLLEGE, type NotAsked } from "./games.ts";
import { LEAGUES, READ, TIME_RULE_ID, type League } from "./ids.ts";
import { lineOnTime } from "./lines.ts";
import { dueNow, pricesFor, roomOf, type Day, type Open, type Used } from "./plan.ts";
import { schoolIn } from "./schools.ts";

export const READ_SWITCH = "card2-read-switch", READ_KEY = "card2-reads";
const MIN = 60_000, HOUR = 60 * MIN;
const iso = (t: number) => new Date(t).toISOString();
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => { const [r] = (await sql.query("select value from kv where key = $1", [key])) as Array<{ value: unknown }>; return ((typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) ?? null) as T | null; };
const put = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [key, JSON.stringify(value)]);

export type OneRead = { league: League; at: string; listed: number; withLine: number; note: string | null };
export type Reads = {
  /** The New York day the list below is for. */ day: string; reads: OneRead[];
  pausedAt?: number; /** the last look, whether or not it asked */ lookedAt: string; days: Day[]; why: Record<string, string>; used: Used;
  /** names of the last lists that the table does not know */ unknown: string[]; /** since the switch */ total: number;
};
export type Listed = { q: GameQ; other: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null };

export const readSwitchOn = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, READ_SWITCH);
export async function setReadSwitch(sql: Sql, on: boolean) {
  if (on && !(await lineTables(sql))) return { ok: false, note: "migration 0400 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, READ_SWITCH, on)) };
}

/** Open questions about who wins a game, with the newest stored price of each. */
export async function openWinners(sql: Sql, now: number, newest?: ReadonlyMap<string, HotQuote>): Promise<Listed[]> {
  const later = newest ?? (await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>()));
  const rows = (await sql.query(
    `select b.venue, b.id, b.event, b.outcome, b.other, b.closes_at, r.rule, r.terms->>'game' as game, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.seen_at
       from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
      where b.closes_at > $1::timestamptz and b.closes_at < $1::timestamptz + interval '9 days' and b.seen_at > $1::timestamptz - interval '12 hours'
        and ((b.venue = 'kalshi' and split_part(b.id, '-', 1) = any($2::text[])) or (b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.event !~* '(:| - )'))
      order by b.venue, b.id limit 6000`, [iso(now), Object.keys(LEAGUES).map((l) => `KX${l}GAME`)])) as Array<Record<string, unknown>>;
  const n = (x: unknown) => (x == null ? null : Number(x)), t = (x: unknown) => (x == null ? null : iso(new Date(x as string).getTime()));
  return rows.map((r): Listed => {
    const q = { venue: String(r.venue), id: String(r.id), event: String(r.event), outcome: String(r.outcome), closes: t(r.closes_at), rule: r.rule == null ? null : String(r.rule), game: r.game == null ? null : String(r.game) }, seen = t(r.seen_at), l = later.get(`${q.venue}|${q.id}`);
    const base = { q, other: String(r.other ?? ""), bidSize: n(r.bid_size), askSize: n(r.ask_size), feeRate: n(r.fee_rate) };
    return l && !(Date.parse(l.at) <= Date.parse(seen ?? "")) ? { ...base, bid: l.bid, ask: l.ask, bidSize: l.bidSize ?? base.bidSize, askSize: l.askSize ?? base.askSize, seenAt: l.at } : { ...base, bid: n(r.bid), ask: n(r.ask), seenAt: seen };
  });
}
export function openOf(list: readonly Listed[]): { open: Array<Open & Pick<Listed, "other" | "bidSize" | "askSize" | "feeRate">>; left: NotAsked[] } {
  const by = new Map(list.map((x) => [`${x.q.venue}|${x.q.id}`, x])), { asked, left } = askedOf(list.map((x) => x.q));
  return { open: asked.map((a) => { const x = by.get(a.key)!; return { ...a, bid: x.bid, ask: x.ask, seenAt: x.seenAt, other: x.other, bidSize: x.bidSize, askSize: x.askSize, feeRate: x.feeRate }; }), left };
}

/** What this source has been asked today and this month: our count or the provider's own, whichever is higher. */
export async function usedOf(sql: Sql, now: number): Promise<Used> {
  const mine = (await quotaCounts(sql, now)).filter((x) => x.id === "the-odds-api"), of = (w: string) => Number(mine.find((x) => x.win === w)?.used ?? 0);
  const [rep] = (await sql.query("select provider_used, reported_at from api_quota_provider where id = 'the-odds-api'")) as Array<{ provider_used: number | null; reported_at: string }>;
  const theirs = rep?.provider_used != null && periods(new Date(rep.reported_at).getTime()).month === periods(now).month ? Number(rep.provider_used) : 0;
  return { day: of("day"), month: Math.max(of("month"), theirs) };
}
const doneOn = (r: Reads | null, now: number): OneRead[] => (r?.day === easternDay(now) ? r.reads : []);
const paused = (r: Reads | null, now: number) => r?.pausedAt != null && now - r.pausedAt < READ.pauseH * HOUR;

export type ReadRun = { ok: boolean; on: boolean; asked: number; lines: number; note: string; why?: Record<string, string>; days?: Day[] };
/** One look. `dry`: what it would ask now, asking and writing nothing; it does so with the switch off as well. */
export async function readLines(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<ReadRun> {
  const { on } = await readSwitchOn(sql), base = { ok: true, on, asked: 0, lines: 0 };
  if (!opts.dry && !on) return { ...base, note: "off: nothing is asked" };
  if (!(await lineTables(sql))) return { ...base, note: "migration 0400 has not run" };
  const kept = await kv<Reads>(sql, READ_KEY), done = doneOn(kept, now), [list, used] = await Promise.all([openWinners(sql, now), usedOf(sql, now)]);
  const { open } = openOf(list), due = dueNow(open, new Set(done.map((r) => r.league)), used, now), key = oddsApiKey(), stop = paused(kept, now);
  if (opts.dry) return { ...base, note: `dry: ${due.read.length ? `would read ${due.read.join(", ")}` : "nothing is due"}${stop ? "; paused after a refusal" : ""}${key ? "" : "; no key is set here"}`, why: due.why, days: due.days };
  const next: Reads = { day: easternDay(now), reads: [...done], lookedAt: iso(now), days: due.days, why: due.why, used, unknown: kept?.unknown ?? [], total: kept?.total ?? 0, ...(stop ? { pausedAt: kept!.pausedAt } : {}) };
  let asked = 0, lines = 0, note = due.read.length ? "" : "nothing is due";
  if (stop) note = "The Odds API refused within the last day; not asked";
  else if (due.read.length && !key) note = "no key is set";
  else for (const league of due.read) {
    // A request is written down before it is made, so that a run cut short can never ask twice.
    const one: OneRead = { league, at: iso(now), listed: 0, withLine: 0, note: "asked, no answer kept" };
    next.reads.push(one);
    next.total += 1;
    await put(sql, READ_KEY, next);
    const r = await readOnTime(LEAGUES[league].sport, key!, now);
    if (r.asked) asked += 1;
    if (r.refused) { next.pausedAt = now; one.note = note = "The Odds API refused; it is not asked for a day"; break; }
    if (!r.events) { one.note = r.asked ? "no list in the answer" : "the shared count allowed no request"; note = one.note; continue; }
    const rows = r.events.flatMap((e): GameLine[] => { const l = lineOnTime(e, now); return l && l.league === league ? [l] : []; });
    one.listed = r.events.length;
    one.withLine = rows.length;
    one.note = null;
    if (COLLEGE.has(league)) next.unknown = [...new Set([...next.unknown, ...r.events.flatMap((e) => [e.home, e.away]).filter((x) => !schoolIn(x))])].sort().slice(-60);
    lines += await writeLines(sql, now, rows);
  }
  await put(sql, READ_KEY, next);
  return { ...base, asked, lines, note: note || `read ${asked}`, why: due.why, days: due.days };
}

/** Kalshi questions whose price is wanted just before a read, for the free places of the re-reads (kpm156). None while the switch is off. */
export async function onTimeKalshiIds(sql: Sql, now = Date.now()): Promise<string[]> {
  if (!(await readSwitchOn(sql)).on || !(await lineTables(sql))) return [];
  const kept = await kv<Reads>(sql, READ_KEY);
  if (paused(kept, now) || !roomOf(await usedOf(sql, now), doneOn(kept, now).length, now).reads) return [];
  return pricesFor(openOf(await openWinners(sql, now, new Map())).open, new Set(doneOn(kept, now).map((r) => r.league)), now);
}
/** The lines read on time that are still of use: at most a quarter of an hour old. */
export const freshLines = async (sql: Sql, now: number, maxMin: number): Promise<GameLine[]> => (await lineTables(sql)) ? (await storedLines(sql, now, true)).filter((l) => now - Date.parse(l.said) <= maxMin * MIN) : [];

export async function readStatus(sql: Sql, now: number) {
  const on = await readSwitchOn(sql), k = await kv<Reads>(sql, READ_KEY), used = await usedOf(sql, now), done = doneOn(k, now);
  return { ...on, rule: TIME_RULE_ID, readToday: done, readsSinceTheStart: k?.total ?? 0, lookedAt: k?.lookedAt ?? null, today: (k?.days ?? []).map((d) => ({ ...d, first: iso(d.first) })), whyNot: k?.why ?? {}, pausedAt: k?.pausedAt == null ? null : iso(k.pausedAt), namesNotKnown: k?.unknown ?? [], budget: { askedToday: used.day, askedThisMonth: used.month, cap: 400, stillAllowedNow: roomOf(used, done.length, now) } };
}
/** A row on the health page while the switch is on: amber when the step has not looked for three hours or the source refused. */
export async function readCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  if (!(await readSwitchOn(sql)).on) return null;
  const k = await kv<Reads>(sql, READ_KEY), age = k ? Math.round(((now - Date.parse(k.lookedAt)) / HOUR) * 10) / 10 : null, stop = paused(k, now), ok = age != null && age <= 3 && !stop;
  return { id: "bookmaker-lines-on-time", ok, level: ok ? "green" : "amber", ageHours: age, limitHours: 3, text: `Bookmakers' lines before the games: ${stop ? "The Odds API refused within the last day, so it is not asked" : age == null ? "the step has not run yet" : `last look ${age} hours ago (limit 3)`}; ${doneOn(k, now).length} of at most ${READ.perDay} lists read today.` };
}
