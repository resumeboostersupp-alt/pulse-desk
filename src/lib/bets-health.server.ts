// A picture of the whole Kalshi and Polymarket pipeline, each exchange on its own, read from the database only:
// nothing here asks an exchange. Every query is bounded (counts, or a few hundred grouped rows at most), and each
// one fails alone: a query that errors leaves its part of the picture empty rather than throwing. The rules that
// judge the picture are in src/lib/bets-health.ts.
import type { Sql } from "@/lib/db";
import { cardTable, coinTable } from "@/lib/kpm158/table.server";
import { lineTables } from "@/lib/kpm166/table.server";
import { COUNTS_KEY_PREFIX, isKeptCounts, sumCounts } from "@/lib/exchange-pacer";
import { REFUSAL_LOG_KEY, refusalPicture } from "@/lib/exchange-queue";
import { parseKept, isCover, keptPause, keyHost, overdueSql, BEST_BET_LEGS_SQL, FIELD_RULE_SQL, BET_FIELDS_STATE_KEY, fieldsFresh, isBetFieldsState } from "@/lib/bets-guard";
import { VENUES, venueOfHost, type BetsPicture, type CollectorNote, type ObservationRow, type SourceRow, type Venue, type VenuePicture } from "@/lib/bets-health";

/** audit19: the kept parts of an exchanges' run note ([name, seconds], at most 12), or null when there are none. */
const keptParts = (x: unknown): Array<[string, number]> | null => {
  if (!Array.isArray(x)) return null;
  const out = x.filter((p): p is [string, number] => Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "number" && Number.isFinite(p[1])).slice(0, 12).map(([n, sec]) => [n.slice(0, 40), sec] as [string, number]);
  return out.length ? out : null;
};

/** How far back the grading queue is counted: past the two-week void rule and the broken line of fifteen days. */
const WAIT_WINDOW_DAYS = 45;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;
const iso = (col: string) => `to_char((${col}) at time zone 'UTC', ${ISO})`;
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (x: unknown): number | null => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);
const strOrNull = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

/**
 * Runs one query; an error gives no rows, so one broken part cannot take the rest of the picture with it. The
 * names of the parts that failed are collected, so a failed read is never shown as an empty table.
 */
async function rows<T = Record<string, unknown>>(sql: Sql, text: string, params: unknown[] = [], failed?: string[], part = ""): Promise<T[]> {
  try {
    return (await sql.query<T>(text, params)) ?? [];
  } catch {
    if (failed && part) failed.push(part);
    return [];
  }
}

const emptyVenue = (venue: Venue): VenuePicture => ({
  venue,
  open: 0,
  questions: 0,
  newestSeen: null,
  oldestSeen: null,
  newestAgeMin: null,
  oldestAgeMin: null,
  seen30: 0,
  seen120: 0,
  seen1440: 0,
  twoSided: 0,
  bidAboveAsk: 0,
  outsideUnit: 0,
  emptyOutcome: 0,
  closedListed: 0,
  refusedAt: null,
  refusedAgeMin: null,
  coolingUntil: null,
  gradedDay: 0,
  voidDay: 0,
  waiting: 0,
  waitingOverDay: 0,
  oldestWaitHours: null,
  waitingOnUs: 0,
  waitingOnExchange: 0,
  oldestOnUsHours: null,
  marksToday: 0,
  lastMarkDay: null,
  askedToday: 0,
  missedOnce: 0,
  missedTwice: 0,
});

export function emptyPicture(error: string | null = null): BetsPicture {
  const now = new Date();
  return {
    at: now.toISOString(),
    today: now.toISOString().slice(0, 10),
    hoursIntoDay: now.getUTCHours() + now.getUTCMinutes() / 60,
    error,
    venues: { kalshi: emptyVenue("kalshi"), polymarket: emptyVenue("polymarket") },
    refresh: { lastStoredAt: null, lastStoredAgeMin: null, lastTriedAt: null, lastTriedAgeMin: null, cover: null, kalshiMidPass: false, kalshiPassStartedAt: null },
    gaps: { lastCheckAt: null, lastCheckAgeMin: null, checksDay: 0 },
    forward: { rows: [], today: 0, all: 0, settled: 0, rev2All: 0, lastAt: null, lastAgeMin: null },
    observations: { rows: [], today: 0, all: 0, lastAgeMin: null },
    notes: [],
    notesKept: false,
    listAsOf: null,
  };
}

/**
 * Open questions per exchange from the figures kept beside the question grouping (BET_FIELDS_STATE_KEY), or null
 * when they are missing, over two hours old, or older than the newest stored bet.
 */
async function keptQuestions(sql: Sql, nowMs: number): Promise<Array<{ venue: string; n: number }> | null> {
  try {
    const [row] = await sql.query<{ value: unknown; seen: string | null }>(`select (select value from kv where key = $1) as value, (select max(seen_at)::text from bets) as seen`, [BET_FIELDS_STATE_KEY]);
    const state = parseKept(row?.value, isBetFieldsState);
    if (!state?.facets || !fieldsFresh(state, nowMs) || (row?.seen ?? null) !== (state.seen ?? null)) return null;
    return state.facets.questionCounts.map((c) => ({ venue: c.venue, n: c.questions }));
  } catch {
    return null;
  }
}

/**
 * The stored list's counts per exchange: the one part of the picture that cannot use an index (out-of-range prices,
 * empty outcomes and closed rows are counted over every stored bet). ~2,300 full reads a day before 2026-12-08.
 */
export const LIST_SQL = `select venue, count(*)::int as open,
           ${iso("max(seen_at)")} as newest, ${iso("min(seen_at)")} as oldest,
           extract(epoch from max(seen_at)) * 1000 as newest_ms, extract(epoch from min(seen_at)) * 1000 as oldest_ms,
           extract(epoch from (now() - max(seen_at))) / 60 as newest_age, extract(epoch from (now() - min(seen_at))) / 60 as oldest_age,
           count(*) filter (where seen_at > now() - interval '30 minutes')::int as seen30,
           count(*) filter (where seen_at > now() - interval '120 minutes')::int as seen120,
           count(*) filter (where seen_at > now() - interval '1440 minutes')::int as seen1440,
           count(*) filter (where bid is not null and ask is not null)::int as two_sided,
           count(*) filter (where bid is not null and ask is not null and bid > ask)::int as crossed,
           count(*) filter (where price < 0 or price > 1 or bid < 0 or bid > 1 or ask < 0 or ask > 1)::int as outside_unit,
           count(*) filter (where btrim(outcome) = '')::int as empty_outcome,
           count(*) filter (where closes_at < now() - interval '1 day')::int as closed_listed
         from bets group by venue`;

/**
 * The list's counts kept in kv by the exchanges' run right after it refreshes the list (collector round 2026-12-08):
 * LIST_SQL's own rows, the newest stored bet's time they were counted at (`seen`) and when (`at`, the database's
 * clock). Every write to bets is made by that refresh, which is always followed by storeListSummary, so while no bet
 * has been stored since (`seen` still the newest) the counts are exactly a full pass's at `at`; the windows (seen in
 * the last 30/120/1,440 minutes, closed over a day ago) end at `at`, which the picture names (listAsOf). The ages are
 * worked out at read time from the kept newest and oldest times, to the millisecond, as the live pass would.
 */
export const LIST_SUMMARY_KEY = "bets-list-summary";
/** How old the kept counts may be before the picture counts live again (the list is refreshed every half hour). */
export const LIST_SUMMARY_MAX_MS = 40 * 60_000;
type ListSummary = { seen: string | null; at: number; rows: Array<Record<string, unknown>> };
const isListSummary = (x: unknown): x is ListSummary =>
  x != null && typeof x === "object" && typeof (x as ListSummary).at === "number" && Array.isArray((x as ListSummary).rows) && ((x as ListSummary).seen === null || typeof (x as ListSummary).seen === "string");

/** Counts the list once and keeps the counts (one statement, so the counts and `seen` are one snapshot). Never throws. */
export async function storeListSummary(sql: Sql): Promise<string> {
  try {
    const [row] = await sql.query<{ seen: string | null; ms: unknown; rows: unknown }>(
      `with l as (${LIST_SQL}) select (select max(seen_at)::text from bets) as seen, extract(epoch from now()) * 1000 as ms, coalesce((select json_agg(l) from l), '[]'::json) as rows`,
    );
    const rowsIn = typeof row?.rows === "string" ? JSON.parse(row.rows) : row?.rows;
    const value: ListSummary = { seen: row?.seen ?? null, at: Number(row?.ms), rows: Array.isArray(rowsIn) ? rowsIn : [] };
    if (!Number.isFinite(value.at)) throw new Error("no clock");
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [LIST_SUMMARY_KEY, JSON.stringify(value)]);
    return `list counts kept (${value.rows.reduce((n, r) => n + num(r.open), 0)} bets)`;
  } catch (error) {
    // Counts that could not be kept must not stand in for the list afterwards: the old copy goes, the picture counts live.
    await sql.query(`delete from kv where key = $1`, [LIST_SUMMARY_KEY]).catch(() => undefined);
    return `list counts not kept: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/** The kept counts when they are current (no bet stored since, under LIST_SUMMARY_MAX_MS old), with ages worked out at `nowMs`; else null. */
export function keptListRows(value: unknown, seenNow: string | null, nowMs: number, maxMs = LIST_SUMMARY_MAX_MS): { rows: Array<Record<string, unknown>>; asOf: string } | null {
  const v = parseKept(value, isListSummary);
  if (!v || (v.seen ?? null) !== (seenNow ?? null) || !(nowMs - v.at < maxMs) || v.at > nowMs + 60_000) return null;
  const age = (ms: unknown) => (ms == null || !Number.isFinite(Number(ms)) ? null : (nowMs - Number(ms)) / 60_000);
  return { rows: v.rows.map((r) => ({ ...r, newest_age: age(r.newest_ms), oldest_age: age(r.oldest_ms) })), asOf: new Date(v.at).toISOString() };
}

/** The list's counts: the kept summary when current, else one pass over the stored bets (as before). */
async function listRows(sql: Sql, nowMs: number, failed: string[]): Promise<{ rows: Array<Record<string, unknown>>; asOf: string | null }> {
  try {
    const [row] = await sql.query<{ value: unknown; seen: string | null }>(`select (select value from kv where key = $1) as value, (select max(seen_at)::text from bets) as seen`, [LIST_SUMMARY_KEY]);
    const kept = keptListRows(row?.value, row?.seen ?? null, nowMs);
    if (kept) return kept;
  } catch {
    // An unreadable summary is counted live below.
  }
  return { rows: await rows(sql, LIST_SQL, [], failed, "list"), asOf: null };
}

/** The picture. Never throws: a database that does not answer gives an empty picture carrying the reason. */

/**
 * The waiting count's SQL, per exchange: n, over_day, oldest_hours, on_us, on_exchange, oldest_on_us_hours. Exported
 * (audit15) so the backlog route (audit13/grading-backlog.server.ts) can read health's own "on us" figure beside its
 * rows and say whether the two agree.
 */
export function waitingSql(/** kpm158: the table of our own coin chances is there (migration 0397) */ coins = true, /** card1: the table of the cards shown is there (0399) */ cards = true, /** kpm166: the bookmakers' lines written beside a price (migration 0400) */ gameLines = true): string {
  return `select t.venue, count(*)::int as n, count(*) filter (where t.closed < now() - interval '1 day')::int as over_day, extract(epoch from (now() - min(t.closed))) / 3600 as oldest_hours,
           count(*) filter (where ${overdueSql("c", "t.closed")})::int as on_us,
           count(*) filter (where c.asked_at is not null and c.verdict <> 'part' and not ${overdueSql("c", "t.closed")})::int as on_exchange,
           count(*) filter (where c.verdict = 'part' and not ${overdueSql("c", "t.closed")})::int as in_part,
           extract(epoch from (now() - min(t.closed) filter (where ${overdueSql("c", "t.closed")}))) / 3600 as oldest_on_us_hours
         from (
           select g.venue, g.id, coalesce(b.closes_at, g.closed) as closed
           from (
             -- audit14 2026-12-23: by the LATEST close any record wrote, as gradeBets takes a bet (max(m.closes_at)):
             -- by the earliest, a bet whose later mark's close is still ahead read as "on us" while the queue rightly
             -- waited (audit13's backlog route names them "latest close ahead").
             select m.venue, m.id, max(m.closes_at) as closed
             from (select venue, id, closes_at from bet_marks where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   union all select venue, id, closes_at from outside_marks where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   union all select venue, id, closes_at from bet_refs where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   union all select venue, id, closes_at from bet_ref_flags where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   -- bets6: the BUY verdicts' markets are in the grading queue too (bets.server.ts gradeBets).
                   union all select venue, id, closes_at from bet_verdicts where graded_at is null and closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   union all select other_venue, other_id, closes_at from bet_verdicts where graded_at is null and other_id is not null and closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   -- polish1: the Kalshi 91-99c maker test's markets are in gradeBets's queue too (bets13, maker_markets).
                   union all select 'kalshi', ticker, close_at from maker_markets where close_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   ${coins ? `union all select venue, id, closes_at from coin_chances where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'` : ""}
                   ${cards ? `union all select venue, id, closes_at from bet_shown where what = 'card' and closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'` : ""}
                   ${gameLines ? `union all select venue, id, closes_at from game_line_marks where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'` : ""}
                   -- audit16: the two sources gradeBets takes that this count left out (gradeBets's own SQL, bets.server.ts):
                   -- the bets a family member tracks by hand, and both legs (and the other listing) of a written best bet.
                   union all select venue, id, closes_at from tracked_bets where closes_at > now() - interval '${WAIT_WINDOW_DAYS} days'
                   union all ${BEST_BET_LEGS_SQL(WAIT_WINDOW_DAYS)}) m
             group by m.venue, m.id) g
           left join bets b on b.venue = g.venue and b.id = g.id
           -- the close filter first, so the result lookup runs only for bets whose latest close has passed
           where coalesce(b.closes_at, g.closed) < now() - interval '2 hours'
             and not exists (select 1 from bet_results r where r.venue = g.venue and r.id = g.id)) t
         left join bet_grade_checks c on c.venue = t.venue and c.id = t.id
         where t.closed < now() - interval '2 hours'
         group by t.venue`;
}
export async function betsPicture(sql: Sql): Promise<BetsPicture> {
  try {
    const [clock] = await sql.query<{ at: string; today: string; hours: unknown; ms: unknown }>(
      `select ${iso("now()")} as at, current_date::text as today, extract(epoch from (now() - current_date::timestamptz)) / 3600 as hours, extract(epoch from now()) * 1000 as ms`,
    );
    const p = emptyPicture();
    p.at = clock?.at ?? p.at;
    p.today = clock?.today ?? p.today;
    p.hoursIntoDay = num(clock?.hours);
    const nowMs = num(clock?.ms) || Date.now();

    const failed: string[] = [];
    const [list, questions, kv, graded, waiting, marks, seen, forward, forwardMeta, observations, obsMeta, gaps] = await Promise.all([
      listRows(sql, nowMs, failed).then((r) => {
        p.listAsOf = r.asOf;
        return r.rows;
      }),
      // Questions as the tabs count them (the same rule as FIELDS in bets.server.ts): a field of outcomes of which one
      // wins is one question; any other bet is its own. Read from the figures refreshBetFields keeps in kv beside the
      // grouping when they are under two hours old and no bet was stored since; otherwise worked out live. The live
      // count took about 1.4 s per health read (database audit 2026-12-06).
      keptQuestions(sql, nowMs).then((kept) => kept ?? rows(
        sql,
        `select b.venue, count(distinct case when f.field then 'e:' || b.event_id else 'b:' || b.id end)::int as n
         from bets b join (select venue, event_id, ${FIELD_RULE_SQL} as field from bets where closes_at is null or closes_at > now() group by venue, event_id) f
           on f.venue = b.venue and f.event_id = b.event_id
         where b.closes_at is null or b.closes_at > now() group by b.venue`,
      )),
      rows<{ key: string; value: unknown; at: string; age: unknown }>(
        sql,
        `select key, value, ${iso("at")} as at, extract(epoch from (now() - at)) / 60 as age from kv where key in ('bets-cover', 'bets-started', 'bets-cursor', 'bets-pass', 'exchange-refusals', 'bets-notes')`,
      ),
      rows(
        sql,
        `select venue, count(*)::int as n, count(*) filter (where yes is null)::int as void from bet_results where checked_at > now() - interval '1 day' group by venue`,
      ),
      // The same queue gradeBets works from: bets in either record that closed over two hours ago and have no result.
      // Bounded to bets that closed in the last WAIT_WINDOW_DAYS (on the closes_at index), so the count does not scan
      // the whole growing record on every health call; a wait longer than that is past the void rule many times over.
      rows(
        sql,
        // betsnext 2026-12-14: the close is the live list's when the bet is still listed (as gradeBets reads it), so a
        // Polymarket market whose end date moved later is no longer counted as waiting; and the wait is split by the
        // grading queue's memory (bet_grade_checks): on us (never asked, or not asked again in time; alert after an
        // hour) or on the exchange (asked in time, it has not settled the market yet).
        waitingSql(await coinTable(sql), await cardTable(sql), await lineTables(sql)),
      ),
      // Marks are written only for bets closing over six hours later, so every mark written today (and most of the
      // recent days') closes after yesterday: the closes_at index bounds the read without losing any of today's.
      rows(sql, `select venue, count(*) filter (where day = current_date)::int as today, max(day)::text as last from bet_marks where closes_at > now() - interval '1 day' group by venue`),
      rows(
        sql,
        `select venue,
           count(*) filter (where event_id not like '%#miss_')::int as asked,
           count(*) filter (where event_id like '%#miss1')::int as miss1,
           count(*) filter (where event_id like '%#miss2')::int as miss2
         from outside_seen where day = current_date group by venue`,
      ),
      rows(
        sql,
        `select o.source, o.rev, count(*) filter (where o.day = current_date)::int as today, count(*)::int as n,
           count(*) filter (where r.yes is not null)::int as settled
         from outside_marks o left join bet_results r on r.venue = o.venue and r.id = o.id
         group by o.source, o.rev order by count(*) desc limit 200`,
      ),
      rows(sql, `select ${iso("max(at)")} as last, extract(epoch from (now() - max(at))) / 60 as age from outside_marks`),
      rows(
        sql,
        `select source, count(*) filter (where day = current_date)::int as today, count(*)::int as n from outside_observations group by source order by count(*) desc limit 200`,
      ),
      rows(sql, `select extract(epoch from (now() - max(at))) / 60 as age from outside_observations`),
      rows(sql, `select ${iso("max(at)")} as last, extract(epoch from (now() - max(at))) / 60 as age, count(*) filter (where at > now() - interval '1 day')::int as day from gap_checks`),
    ]);

    // The stored list is the heart of the picture: if it could not be read, the exchanges cannot be judged at all,
    // and an empty table must not be reported as "no bets stored".
    if (failed.includes("list")) return { ...emptyPicture("The stored list of bets could not be read."), at: p.at, today: p.today, hoursIntoDay: p.hoursIntoDay };
    const byVenue = <T extends Record<string, unknown>>(list: T[]) => new Map(list.filter((r) => r.venue === "kalshi" || r.venue === "polymarket").map((r) => [r.venue as Venue, r]));
    const L = byVenue(list);
    const Q = byVenue(questions);
    const G = byVenue(graded);
    const W = byVenue(waiting);
    const M = byVenue(marks);
    const S = byVenue(seen);
    for (const venue of VENUES) {
      const v = p.venues[venue];
      const l = L.get(venue);
      if (l) {
        v.open = num(l.open);
        v.newestSeen = strOrNull(l.newest);
        v.oldestSeen = strOrNull(l.oldest);
        v.newestAgeMin = numOrNull(l.newest_age);
        v.oldestAgeMin = numOrNull(l.oldest_age);
        v.seen30 = num(l.seen30);
        v.seen120 = num(l.seen120);
        v.seen1440 = num(l.seen1440);
        v.twoSided = num(l.two_sided);
        v.bidAboveAsk = num(l.crossed);
        v.outsideUnit = num(l.outside_unit);
        v.emptyOutcome = num(l.empty_outcome);
        v.closedListed = num(l.closed_listed);
      }
      v.questions = num(Q.get(venue)?.n);
      v.gradedDay = num(G.get(venue)?.n);
      v.voidDay = num(G.get(venue)?.void);
      v.waiting = num(W.get(venue)?.n);
      v.waitingOverDay = num(W.get(venue)?.over_day);
      v.oldestWaitHours = numOrNull(W.get(venue)?.oldest_hours);
      v.waitingOnUs = num(W.get(venue)?.on_us);
      v.waitingOnExchange = num(W.get(venue)?.on_exchange);
      v.paidInPart = num(W.get(venue)?.in_part);
      v.oldestOnUsHours = numOrNull(W.get(venue)?.oldest_on_us_hours);
      v.marksToday = num(M.get(venue)?.today);
      v.lastMarkDay = strOrNull(M.get(venue)?.last);
      v.askedToday = num(S.get(venue)?.asked);
      v.missedOnce = num(S.get(venue)?.miss1);
      v.missedTwice = num(S.get(venue)?.miss2);
    }

    // kv: the refresh markers, the refusals still cooling off, and the bets step's notes if the collector keeps them.
    const K = new Map(kv.map((r) => [r.key, r]));
    const cover = K.get("bets-cover");
    p.refresh.lastStoredAt = cover?.at ?? null;
    p.refresh.lastStoredAgeMin = numOrNull(cover?.age);
    p.refresh.cover = parseKept(cover?.value, isCover);
    const tried = K.get("bets-started");
    p.refresh.lastTriedAt = tried?.at ?? null;
    p.refresh.lastTriedAgeMin = numOrNull(tried?.age);
    const cursor = parseKept(K.get("bets-cursor")?.value, (x): x is string => typeof x === "string");
    p.refresh.kalshiMidPass = !!cursor;
    p.refresh.kalshiPassStartedAt = parseKept(K.get("bets-pass")?.value, (x): x is string => typeof x === "string") || null;
    const refusals = parseKept(K.get("exchange-refusals")?.value, (x): x is Record<string, unknown> => x != null && typeof x === "object" && !Array.isArray(x)) ?? {};
    for (const [key, value] of Object.entries(refusals)) {
      // Written by host, or for Polymarket by endpoint ("gamma-api.polymarket.com/markets"); a time, or { at, until }.
      const venue = venueOfHost(keyHost(key));
      const pause = keptPause(value);
      if (!venue || !pause) continue;
      const { at, until } = pause;
      const v = p.venues[venue];
      // The latest refusal from any of the exchange's hosts.
      if (v.refusedAt && Date.parse(v.refusedAt) >= at) continue;
      v.refusedAt = new Date(at).toISOString();
      v.refusedAgeMin = Math.max(0, (nowMs - at) / 60000);
      v.coolingUntil = nowMs < until && nowMs >= at ? new Date(until).toISOString() : null;
    }
    // Requests sent to the exchanges, from every server process's kept counts (one kv row each).
    const counted = await rows<{ value: unknown }>(sql, `select value from kv where key like '${COUNTS_KEY_PREFIX}%' and at > now() - interval '25 hours'`);
    const kept = counted.map((r) => parseKept(r.value, isKeptCounts)).filter((x): x is NonNullable<typeof x> => x != null);
    p.requests = kept.length ? sumCounts(kept, nowMs) : null;
    const [log] = await rows<{ value: unknown }>(sql, `select value from kv where key = '${REFUSAL_LOG_KEY}'`);
    p.refusals = refusalPicture(parseKept(log?.value, (x): x is unknown[] => Array.isArray(x)) ?? [], nowMs);
    const notes = parseKept(K.get("bets-notes")?.value, (x): x is unknown[] => Array.isArray(x));
    p.notesKept = notes != null;
    p.notes = (notes ?? [])
      .filter((n): n is CollectorNote => n != null && typeof n === "object" && typeof (n as CollectorNote).note === "string")
      .slice(0, 5)
      .map((n): CollectorNote => {
        const parts = keptParts(n.parts);
        return { at: String(n.at ?? ""), ok: n.ok === true, note: n.note.slice(0, 600), ...(parts ? { parts } : {}) };
      });

    p.forward.rows = forward.map((r): SourceRow => ({ source: String(r.source), rev: num(r.rev), today: num(r.today), all: num(r.n), settled: num(r.settled) }));
    p.forward.today = p.forward.rows.reduce((s, r) => s + r.today, 0);
    p.forward.all = p.forward.rows.reduce((s, r) => s + r.all, 0);
    p.forward.settled = p.forward.rows.reduce((s, r) => s + r.settled, 0);
    p.forward.rev2All = p.forward.rows.filter((r) => r.rev >= 2).reduce((s, r) => s + r.all, 0);
    p.forward.lastAt = strOrNull(forwardMeta[0]?.last);
    p.forward.lastAgeMin = numOrNull(forwardMeta[0]?.age);
    p.observations.rows = observations.map((r): ObservationRow => ({ source: String(r.source), today: num(r.today), all: num(r.n) }));
    p.observations.today = p.observations.rows.reduce((s, r) => s + r.today, 0);
    p.observations.all = p.observations.rows.reduce((s, r) => s + r.all, 0);
    p.observations.lastAgeMin = numOrNull(obsMeta[0]?.age);
    p.gaps.lastCheckAt = strOrNull(gaps[0]?.last);
    p.gaps.lastCheckAgeMin = numOrNull(gaps[0]?.age);
    p.gaps.checksDay = num(gaps[0]?.day);
    return p;
  } catch (error) {
    return emptyPicture(error instanceof Error && /timeout|timed out/i.test(error.message) ? "The database took too long to answer." : "The database did not answer.");
  }
}
