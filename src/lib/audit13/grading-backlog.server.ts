// audit13 (owner 2026-12-22: "Audit everything. Data formulas and edges and upgrade any weakenesses"), item 1: the
// bets /api/health counts as waiting on this site's grading, listed one by one with what the grading queue knows of
// each, read only. /api/health said "76 closed bets on Kalshi wait on this site's grading, the oldest closed 20 days
// ago" while 10,513 were graded in a day, and no route said which bets they were or why the queue never reached them.
//
// Each row is a bet /api/health counts as "on us" (bets-health.server.ts: closed over two hours ago by the EARLIEST
// close any record wrote down, and never asked or not asked again in time, bets-guard overdueSql), with:
//   - the records that hold it and the earliest and latest close they wrote, and the live list's close;
//   - the grading queue's memory (bet_grade_checks): when it was asked, what the exchange said, its close, how often;
//   - `queue`: why gradeBets would or would not take it on its next run, by gradeBets's own rules:
//       "latest close ahead"  the latest close written (or the live list's) has not passed: the queue does not take it
//                             yet, so the health count and the queue disagree about this bet;
//       "waits its recheck"   asked recently and the exchange said pending or still trading;
//       "in the queue"        due now: with audit13's late-first order it is among the first places of the next run.
// Store reads only: no exchange is asked, nothing is written. Reached through the secret-guarded
// GET /api/jobs?bets=grading-backlog[&venue=kalshi|polymarket][&limit=N], in the database window.
import type { Sql } from "../db.ts";
import { BEST_BET_LEGS_SQL, overdueSql, recheckSql } from "../bets-guard.ts";
import { cardTable, coinTable } from "../kpm158/table.server.ts";
import { lineTables } from "../kpm166/table.server.ts";
import { waitSql } from "../kpm198/waits.ts";

/** The same window /api/health counts in (bets-health.server.ts WAIT_WINDOW_DAYS). */
export const BACKLOG_WINDOW_DAYS = 45;

export type BacklogRow = {
  venue: string;
  id: string;
  records: string[];
  earliestClose: string | null;
  latestClose: string | null;
  liveClose: string | null;
  askedAt: string | null;
  verdict: string | null;
  exchangeClose: string | null;
  asks: number | null;
  queue: "latest close ahead" | "waits its recheck" | "in the queue";
};

export type Backlog = {
  at: string;
  /** Per exchange: how many bets health counts as on us, and how many for each queue state. */
  counts: Array<{ venue: string; onUs: number; byQueue: Record<string, number>; oldestClose: string | null; health?: HealthAgreement }>;
  rows: BacklogRow[];
  note: string;
};

/**
 * audit15: /api/health's own "waiting on us" figure read beside the rows. Since audit14 health counts a bet by its
 * latest close, as gradeBets takes it, so health's figure should equal these rows less those "latest close ahead".
 * `agrees` false names a rule the two no longer share (audit14 found one: earliest against latest close).
 */
export type HealthAgreement = { waitingOnUs: number; expected: number; agrees: boolean };

/** Adds health's figure to each exchange's counts (an exchange only health counts gets a row of its own). Pure. */
export function withHealth(b: Backlog, health: ReadonlyArray<{ venue: string; on_us: unknown }>, venue = ""): Backlog {
  const counts = [...b.counts];
  for (const h of health) {
    if (venue && h.venue !== venue) continue;
    if (!counts.some((c) => c.venue === h.venue) && Number(h.on_us) > 0) counts.push({ venue: h.venue, onUs: 0, byQueue: {}, oldestClose: null });
  }
  for (const c of counts) {
    const waitingOnUs = Number(health.find((h) => h.venue === c.venue)?.on_us ?? 0) || 0;
    const expected = c.onUs - (c.byQueue["latest close ahead"] ?? 0);
    c.health = { waitingOnUs, expected, agrees: waitingOnUs === expected };
  }
  return { ...b, counts };
}

const iso = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** Every bet a record waits for, one row a record, as gradeBets takes them (closes within `w` days). Pure. */
export function recordsSql(w: number, coins = true, cards = true, gameLines = true): string {
  const src = (table: string, venue: string, id: string, closes: string, extra = "") =>
    `select ${venue} as venue, ${id} as id, ${closes} as closes_at, '${table}' as rec from ${table} where ${closes} > now() - interval '${w} days'${extra}`;
  return `      ${src("bet_marks", "venue", "id", "closes_at")}
      union all ${src("outside_marks", "venue", "id", "closes_at")}
      union all ${src("bet_refs", "venue", "id", "closes_at")}
      union all ${src("bet_ref_flags", "venue", "id", "closes_at")}
      union all ${src("bet_verdicts", "venue", "id", "closes_at", " and graded_at is null")}
      union all select other_venue, other_id, closes_at, 'bet_verdicts' from bet_verdicts where graded_at is null and other_id is not null and closes_at > now() - interval '${w} days'
      union all select 'kalshi', ticker, close_at, 'maker_markets' from maker_markets where close_at > now() - interval '${w} days'
      ${coins ? `union all ${src("coin_chances", "venue", "id", "closes_at")}` : ""}
      ${cards ? `union all ${src("bet_shown", "venue", "id", "closes_at", " and what = 'card'")}` : ""}
      ${gameLines ? `union all ${src("game_line_marks", "venue", "id", "closes_at")}` : ""}
      union all select venue, id, closes_at, 'tracked_bets' from tracked_bets where closes_at > now() - interval '${w} days'
      -- audit16: health now counts these two as gradeBets takes them (bets-health.server.ts waitingSql).
      union all select b.venue, b.id, b.due_at, 'best-bet' from (${BEST_BET_LEGS_SQL(w)}) b`;
}

/** The SQL (one parameter: the venue filter $1, '' for both). Pure. */
export function backlogSql(/** kpm158: as waitingSql */ coins = true, cards = true, gameLines = true): string {
  const w = BACKLOG_WINDOW_DAYS;
  return `
    with m as (
${recordsSql(w, coins, cards, gameLines)}
    ),
    g as (
      select m.venue, m.id,
        min(m.closes_at) filter (where m.closes_at < now() - interval '2 hours') as earliest_past,
        min(m.closes_at) as earliest, max(m.closes_at) as latest,
        array_agg(distinct m.rec order by m.rec) as recs,
        true as health_counts
      from m
      where not exists (select 1 from bet_results r where r.venue = m.venue and r.id = m.id)
      group by m.venue, m.id
    ),
    t as (
      select g.*, b.closes_at as live, coalesce(b.closes_at, g.earliest_past) as closed, coalesce(b.closes_at, g.latest) as queue_close,
        c.asked_at, c.verdict, c.closes_at, c.asks
      from g
      left join bets b on b.venue = g.venue and b.id = g.id
      left join bet_grade_checks c on c.venue = g.venue and c.id = g.id
      where g.health_counts and g.earliest_past is not null
    ),
    late as (
      select t.*,
        case when t.queue_close >= now() - interval '2 hours' then 'latest close ahead'
             when t.asked_at is not null and t.asked_at > now() - ${waitSql("t", "t.closed", recheckSql("t.verdict", "t.closes_at"))} then 'waits its recheck'
             else 'in the queue' end as queue
      from t
      where t.closed < now() - interval '2 hours' and ${overdueSql("t", "t.closed")}
        and ($1 = '' or t.venue = $1)
    )
    select venue, id, recs as records, ${iso("earliest")} as "earliestClose", ${iso("latest")} as "latestClose", ${iso("live")} as "liveClose",
      ${iso("asked_at")} as "askedAt", verdict, ${iso("closes_at")} as "exchangeClose", asks, queue,
      count(*) over (partition by venue)::int as n_venue,
      count(*) over (partition by venue, queue)::int as n_queue,
      ${iso("min(closed) over (partition by venue)")} as oldest,
      row_number() over (partition by venue order by closed asc) as k
    from late
    order by venue, closed asc`;
}

/** Folds the rows into per-exchange counts and keeps the oldest `limit` rows of each. Pure. */
export function foldBacklog(raw: Array<Record<string, unknown>>, limit: number, at = new Date().toISOString()): Backlog {
  const counts = new Map<string, { venue: string; onUs: number; byQueue: Record<string, number>; oldestClose: string | null }>();
  const rows: BacklogRow[] = [];
  for (const r of raw) {
    const venue = String(r.venue);
    const c = counts.get(venue) ?? { venue, onUs: Number(r.n_venue) || 0, byQueue: {}, oldestClose: (r.oldest as string | null) ?? null };
    c.byQueue[String(r.queue)] = Number(r.n_queue) || 0;
    counts.set(venue, c);
    if (Number(r.k) <= limit) {
      rows.push({
        venue, id: String(r.id), records: Array.isArray(r.records) ? (r.records as unknown[]).map(String) : String(r.records ?? "").replace(/[{}]/g, "").split(",").filter(Boolean),
        earliestClose: (r.earliestClose as string | null) ?? null, latestClose: (r.latestClose as string | null) ?? null, liveClose: (r.liveClose as string | null) ?? null,
        askedAt: (r.askedAt as string | null) ?? null, verdict: (r.verdict as string | null) ?? null, exchangeClose: (r.exchangeClose as string | null) ?? null,
        asks: r.asks == null ? null : Number(r.asks), queue: String(r.queue) as BacklogRow["queue"],
      });
    }
  }
  return {
    at, counts: [...counts.values()], rows,
    note: "Bets /api/health counts as waiting on this site's grading. queue: why gradeBets would or would not take each on its next run. Store reads only.",
  };
}

export async function readBacklog(sql: Sql, opts: { venue?: string; limit?: number } = {}): Promise<Backlog> {
  const venue = opts.venue === "kalshi" || opts.venue === "polymarket" ? opts.venue : "";
  const limit = Math.max(1, Math.min(500, Math.round(opts.limit ?? 200)));
  const coins = await coinTable(sql), cards = await cardTable(sql), gameLines = await lineTables(sql);
  const raw = (await sql.query(backlogSql(coins, cards, gameLines), [venue])) as unknown as Array<Record<string, unknown>>;
  const folded = foldBacklog(raw, limit);
  // audit15: health's own figure, by its own SQL, so a rule the two stop sharing shows here as agrees: false.
  const { waitingSql } = await import("../bets-health.server.ts");
  const health = (await sql.query(waitingSql(coins, cards, gameLines)).catch(() => null)) as Array<{ venue: string; on_us: unknown }> | null;
  return health ? withHealth(folded, health, venue) : folded;
}
