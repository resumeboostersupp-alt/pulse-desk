// bets8: the database side. Store only: no exchange or other host is asked from here.
//   forwardRows      the rows the bets5-verdicts job writes for the two bets8 forward records (kinds history-v2 and
//                    decay in bet_verdicts), from the board it already holds in memory.
//   forwardRecords   both records for kv bets8-forward-record, from the graded rows the job already read.
//   appendPolls      once per fetch of kv feed:votehub-polls: its polls (poll_reads) and the day's plain average per
//                    question and answer (poll_daily), both append-only (migration 0325).
//   ownerRead        the owner route's read-only view (/api/jobs?bets=record): the kept records and the graded
//                    verdicts' breakdown by exchange, kind, subject, price band and hours to close.
import type { Sql } from "./db.ts";
import { subjectOf } from "./bets-board.ts";
import type { GradedVerdict } from "./bet-verdict.ts";
import { decayCellsOf, decayPick, FORWARD_KINDS, FORWARD_RECORD_KEY, forwardRecord, pollAverages, POLL_AVERAGE_METHOD, type ForwardCell, type PollIn } from "./bets8.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type ForwardRow = { venue: string; id: string; kind: "history-v2" | "decay"; side: "yes" | "no"; event_id: string; subject: string; closes_at: string | null; price: number; fee: number; cost: number; edge: number; contracts: number | null; other_venue: null; other_id: null; other_side: null; other_cost: null; placebo_cost: number | null; reason: string };

type BoardRow = Parameters<typeof decayPick>[0] & { eventId: string; event: string; category: string };
type Shown = { call: string; kind: string | null; reason: string; edges: Array<{ kind: string; side: "yes" | "no"; price: number; fee: number; cost: number; edge: number; contracts?: number | null; oppositeCost?: number | null }> };

/**
 * The bets8 forward rows from one job run: (1) every BUY the boards show resting on a history edge (after the bets7
 * gate only a v2 edge can remain), kind history-v2; (2) every time-decay pick in a passed grid cell, kind decay.
 */
export function forwardRows(rows: readonly BoardRow[], shown: ReadonlyMap<string, Shown>, judged: unknown, now: number): ForwardRow[] {
  const out: ForwardRow[] = [];
  const cells = decayCellsOf(judged);
  for (const r of rows) {
    const base = { venue: r.venue, id: r.id, event_id: r.eventId ?? "", subject: subjectOf(r.category, r.event), closes_at: r.closesAt, other_venue: null, other_id: null, other_side: null, other_cost: null } as const;
    const v = shown.get(`${r.venue}|${r.id}`);
    if (v && v.call !== "NO BET" && v.kind === "history") {
      const e = v.edges.find((x) => x.kind === "history");
      if (e) out.push({ ...base, kind: "history-v2", side: e.side, price: e.price, fee: e.fee, cost: e.cost, edge: e.edge, contracts: e.contracts ?? null, placebo_cost: e.oppositeCost ?? null, reason: v.reason.slice(0, 400) });
    }
    const d = cells.length ? decayPick(r, cells, now) : null;
    if (d) out.push({ ...base, kind: "decay", side: d.side, price: d.price, fee: d.fee, cost: d.cost, edge: d.edge, contracts: null, placebo_cost: d.placeboCost, reason: d.reason.slice(0, 400) });
  }
  return out;
}

/** The kept time-decay judgement (kv bets7-history-v2-judged), or null before the grid is judged. */
export async function keptJudgement(sql: Sql): Promise<unknown> {
  const [row] = (await sql.query(`select value from kv where key = 'bets7-history-v2-judged'`).catch(() => [])) as Array<{ value: unknown }>;
  return row ? asJson<unknown>(row.value) : null;
}

/** Both forward records from the graded rows (all kinds; each record keeps its own) and the written counts. */
export async function forwardRecords(sql: Sql, rows: ReadonlyArray<Omit<GradedVerdict, "kind"> & { kind: string }>, now: number): Promise<Record<string, ForwardCell>> {
  const counts = (await sql.query(`select kind, count(*)::int as n from bet_verdicts where kind = any($1::text[]) group by kind`, [[...FORWARD_KINDS]])) as unknown as Array<{ kind: string; n: number }>;
  const written = new Map(counts.map((c) => [c.kind, Number(c.n) || 0]));
  return Object.fromEntries(FORWARD_KINDS.map((k) => [k, forwardRecord(rows, k, written.get(k) ?? 0, now)]));
}

export { FORWARD_RECORD_KEY };

// ------------------------------------------------------------------ the poll store (brief item 3)

export const POLLS_FEED_KEY = "feed:votehub-polls";

/**
 * Appends what the kept VoteHub read holds: each poll once (poll_reads; first_seen is when the site first held it) and
 * the day's average per poll type, subject and answer (poll_daily, the UTC day of the read; the first read of a day is
 * kept, never rewritten). Store only; one kv read. Returns how many rows were new.
 */
export async function appendPolls(sql: Sql): Promise<{ polls: number; averages: number; day: string | null; note: string }> {
  const [row] = (await sql.query(`select value, at from kv where key = $1`, [POLLS_FEED_KEY])) as unknown as Array<{ value: unknown; at: unknown }>;
  if (!row) return { polls: 0, averages: 0, day: null, note: "no kept VoteHub read yet" };
  // The feed cache's store (feed-cache.server.ts): { at: ms of the read the data is current as of, data: PollsView }.
  const v = asJson<{ data?: { polls?: unknown } | null; at?: unknown } | null>(row.value);
  const kept = v?.data?.polls;
  const list = (Array.isArray(kept) ? kept : []) as PollIn[];
  const at = new Date(typeof v?.at === "number" ? v.at : NaN);
  if (!list.length || !Number.isFinite(at.getTime())) return { polls: 0, averages: 0, day: null, note: "the kept VoteHub read holds no polls" };
  const polls = list.filter((p) => p && typeof p.type === "string" && typeof p.pollster === "string" && typeof p.end === "string" && /^\d{4}-\d\d-\d\d$/.test(p.end) && Array.isArray(p.answers));
  const day = at.toISOString().slice(0, 10);
  const pr = polls.length
    ? ((await sql.query(
        `insert into poll_reads (source, poll_type, subject, pollster, end_date, answers, sample, population, first_seen)
         select 'votehub', x.t, x.s, x.p, x.e::date, x.a::jsonb, x.n, x.pop, $8::timestamptz
           from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[]) as x(t, s, p, e, a, n, pop)
         on conflict do nothing returning 1`,
        [polls.map((p) => p.type), polls.map((p) => p.subject ?? ""), polls.map((p) => p.pollster), polls.map((p) => p.end), polls.map((p) => JSON.stringify(p.answers)), polls.map((p) => num((p as { sample?: unknown }).sample)), polls.map((p) => str((p as { population?: unknown }).population)), at.toISOString()],
      )) as unknown as unknown[])
    : [];
  const avgs = pollAverages(polls);
  const pa = avgs.length
    ? ((await sql.query(
        `insert into poll_daily (day, source, poll_type, subject, choice, pct, polls, newest, oldest, read_at, method)
         select $1::date, 'votehub', x.t, x.s, x.c, x.v, x.n, x.hi::date, x.lo::date, $8::timestamptz, $9
           from unnest($2::text[], $3::text[], $4::text[], $5::float8[], $6::int[], $7::text[], $10::text[]) as x(t, s, c, v, n, hi, lo)
         on conflict do nothing returning 1`,
        [day, avgs.map((a) => a.type), avgs.map((a) => a.subject), avgs.map((a) => a.choice), avgs.map((a) => a.pct), avgs.map((a) => a.polls), avgs.map((a) => a.newest), at.toISOString(), POLL_AVERAGE_METHOD, avgs.map((a) => a.oldest)],
      )) as unknown as unknown[])
    : [];
  return { polls: pr.length, averages: pa.length, day, note: `polls: ${pr.length} new of ${polls.length} kept; ${pa.length} new daily averages for ${day}` };
}

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : null);
const str = (x: unknown): string => (typeof x === "string" ? x.slice(0, 40) : "");

// ------------------------------------------------------------------ the owner route (brief item 1)

/** The kv rows the owner route may read, by short name. Read only. */
export const OWNER_KEYS: Record<string, string> = {
  bets5: "bets5-verdict-record",
  "bets5-judged": "bets5-verdict-judged",
  bets6: "bets6-ladder-record",
  bets7: "bets7-history-v2",
  "bets7-judged": "bets7-history-v2-judged",
  bets8: FORWARD_RECORD_KEY,
  "bets8-v3": "bets8-history-v3-judged",
};

/**
 * The graded verdicts by exchange, kind, subject, the price band of the side bought and the hours from writing to the
 * close: how many, how often they won, the mean price paid (a single side's implied chance) and the mean result per
 * share after fees. One grouped read of bet_verdicts.
 */
export const BREAKDOWN_SQL = `select venue, kind, subject,
    case when price < 0.1 then '02-10' when price < 0.25 then '10-25' when price < 0.5 then '25-50' when price < 0.75 then '50-75' when price < 0.9 then '75-90' else '90-98' end as band,
    case when closes_at is null then 'unknown' when closes_at - at < interval '24 hours' then '<1d' when closes_at - at < interval '72 hours' then '1-3d'
         when closes_at - at < interval '168 hours' then '3-7d' when closes_at - at < interval '336 hours' then '7-14d' else '14d+' end as hours,
    count(*)::int as graded,
    count(*) filter (where result + cost + coalesce(other_cost, 0) > 0.5)::int as won,
    avg(price)::float8 as price, avg(result)::float8 as mean, avg(edge)::float8 as edge, avg(placebo)::float8 as placebo
  from bet_verdicts where graded_at is not null and result is not null
  group by 1, 2, 3, 4, 5 order by 1, 2, 3, 4, 5`;

/**
 * bets9 item 2: per exchange and kind, written rows, graded, voided, still open (closes later), closed and waiting for
 * the market's own result, and (pairs) closed with the market's result in but the other leg's missing. Read only.
 */
export const BY_KIND_SQL = `select v.venue, v.kind, count(*)::int as written,
    count(*) filter (where v.graded_at is not null)::int as graded,
    count(*) filter (where v.voided is true)::int as voided,
    count(*) filter (where v.graded_at is null and (v.closes_at is null or v.closes_at >= now()))::int as open,
    count(*) filter (where v.graded_at is null and v.closes_at < now() and r.venue is null)::int as waiting_result,
    count(*) filter (where v.graded_at is null and v.closes_at < now() and r.venue is not null and v.other_id is not null and o.venue is null)::int as waiting_other_leg,
    count(*) filter (where v.graded_at is null and v.closes_at < now() and v.other_id is null and v.kind in ('cross', 'ladder'))::int as pair_without_other,
    min(v.at) as first_written, max(v.at) as last_written, max(v.closes_at) as last_close
  from bet_verdicts v
  left join bet_results r on r.venue = v.venue and r.id = v.id
  left join bet_results o on o.venue = v.other_venue and o.id = v.other_id
  group by 1, 2 order by 1, 2`;

/**
 * bets10 item 1: why a closed verdict has no result yet. Each written verdict past its written close with no result,
 * by exchange and kind, split by what the grading queue last heard about its market (bet_grade_checks): "moved" (the
 * live list now closes it later: Polymarket moved its end date, so it is not closed yet), "never asked", or the last
 * answer (open = still trading past its date, pending = closed and not settled, missing = left out of an answered
 * reply, failed = the request failed); and by hours since the written close. The oldest five ids per state are kept
 * for a check by hand. Read only.
 */
export const WAITING_SQL = `with w as (
    select v.venue, v.kind, v.id, v.closes_at,
      case when b.closes_at is not null and b.closes_at > now() then 'moved'
           when c.venue is null then 'never asked' else c.verdict end as state,
      extract(epoch from (now() - v.closes_at)) / 3600 as hours, c.asks, c.asked_at
    from bet_verdicts v
    left join bet_results r on r.venue = v.venue and r.id = v.id
    left join bets b on b.venue = v.venue and b.id = v.id
    left join bet_grade_checks c on c.venue = v.venue and c.id = v.id
    where v.graded_at is null and v.closes_at < now() and r.venue is null)
  select venue, kind, state, count(*)::int as n,
    count(*) filter (where hours < 6)::int as under_6h,
    count(*) filter (where hours >= 6 and hours < 24)::int as h6_24,
    count(*) filter (where hours >= 24 and hours < 72)::int as d1_3,
    count(*) filter (where hours >= 72 and hours < 168)::int as d3_7,
    count(*) filter (where hours >= 168)::int as over_7d,
    max(hours)::float8 as oldest_hours, avg(asks)::float8 as mean_asks,
    extract(epoch from (now() - min(asked_at))) / 3600 as longest_since_asked_hours,
    (array_agg(id order by closes_at))[1:5] as oldest_ids
  from w group by 1, 2, 3 order by 1, 2, 4 desc`;

export async function ownerRead(sql: Sql, opts: { keys: string[]; full: boolean; breakdown: boolean }): Promise<Record<string, unknown>> {
  const want = opts.keys.filter((k) => OWNER_KEYS[k]);
  const rows = want.length ? ((await sql.query(`select key, value, at from kv where key = any($1::text[])`, [want.map((k) => OWNER_KEYS[k])])) as unknown as Array<{ key: string; value: unknown; at: unknown }>) : [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const records: Record<string, unknown> = {};
  for (const k of want) {
    const r = byKey.get(OWNER_KEYS[k]);
    if (!r) {
      records[k] = { key: OWNER_KEYS[k], at: null, value: null };
      continue;
    }
    let value = asJson<unknown>(r.value);
    // The gate's live cells run to thousands of rows: counted unless full=1 asks for them.
    if (!opts.full && value && typeof value === "object" && "cells" in value && (value as { cells?: unknown }).cells && !Array.isArray((value as { cells: unknown }).cells) && k === "bets7") value = { ...(value as object), cells: Object.keys((value as { cells: object }).cells).length };
    records[k] = { key: OWNER_KEYS[k], at: r.at instanceof Date ? r.at.toISOString() : String(r.at), value };
  }
  const out: Record<string, unknown> = { ok: true, records };
  if (opts.breakdown) {
    const b = (await sql.query(BREAKDOWN_SQL)) as unknown as Array<Record<string, unknown>>;
    out.breakdown = b.map((x) => ({ ...x, graded: Number(x.graded), won: Number(x.won) }));
    const [w] = (await sql.query(`select count(*)::int as written, count(*) filter (where graded_at is not null)::int as graded, count(*) filter (where graded_at is null and closes_at < now())::int as waiting from bet_verdicts`)) as unknown as Array<Record<string, unknown>>;
    out.totals = w ?? null;
    // bets9 item 2: the same counts per exchange and kind, so a kind with nothing graded says whether it was never
    // written, is still open, or closed and waits for a result (and for a pair, which leg's result).
    out.byKind = ((await sql.query(BY_KIND_SQL)) as unknown as Array<Record<string, unknown>>).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "venue" || k === "kind" || k === "first_written" || k === "last_written" || k === "last_close" ? (v instanceof Date ? v.toISOString() : v) : Number(v)])));
    // bets10 item 1: the closed-and-waiting rows split by what the grading queue last heard.
    out.waiting = ((await sql.query(WAITING_SQL)) as unknown as Array<Record<string, unknown>>).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "venue" || k === "kind" || k === "state" || k === "oldest_ids" ? v : v == null ? null : Number(v)])));
  }
  return out;
}
