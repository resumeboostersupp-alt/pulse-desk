// src3 (register 2026-12-25-src3-kalshi-archive-settle): the archive check's run. The route is /api/bets14 (cron secret,
// database window):
//   mode=src3-archive&dry=1   the integrator's first probe: asks Kalshi's cutoff, the archive for the stuck markets and
//                             old results, and Polymarket for old results (at most MAX_REQUESTS requests), and prints
//                             the counts. Writes nothing (no result, no kv row).
//   mode=src3-on / src3-off   the switch (kv src3-archive-switch). Off until the probe is read.
//   mode=src3-archive         bets-grade.yml's call after grading: with the switch on, once a UTC day, the same run with
//                             writes: a stuck market the archive settles gets its result by the grader's own rule (and
//                             a ceiling void is replaced, as the grader does); old results are checked and never changed.
//   mode=src3-archive&read=1  the kept counts (kv src3-archive-check). Asks nothing.
// Every request goes through the exchanges' pacer (bets-guard getJson, the grading share) after the other server
// processes' refusals are read in; a 403 or 429 stops the run at once and is written down for every reader, as always.
// Never while the collector is grading (its grade-run claim) or while the grading job runs (its lease).
import type { Sql } from "@/lib/db";
import { emptyRead, getJson, isRefusal, polymarketGradeUrl, readKalshiMarkets, readPolymarketMarkets, type MarketsRead } from "../bets-guard.ts";
import {
  ARCHIVE_KEY,
  ARCHIVE_SWITCH_KEY,
  archiveNote,
  archiveRows,
  compareStored,
  countVerdicts,
  dayOf,
  emptyCross,
  historicalMarketsUrl,
  isArchiveKept,
  KALSHI_PER_ASK,
  keptAfter,
  OLD_AFTER_DAYS,
  OLD_BEFORE_DAYS,
  oldPool,
  parseCutoff,
  POLY_PER_ASK,
  STUCK_MIN_ASKS,
  type ArchiveKept,
  type ArchiveRun,
} from "./archive.ts";

export const KALSHI_BASE = "https://api.elections.kalshi.com/trade-api/v2";
const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

/** Kalshi tickers the grader asked and was left out of the reply at least STUCK_MIN_ASKS times, still in its queue (asked in the last 3 days), with no result (or a ceiling void, which the grader would replace). */
export const STUCK_SQL = `
  select c.id, c.asks from bet_grade_checks c
   where c.venue = 'kalshi' and c.verdict = 'missing' and c.asks >= $1 and c.asked_at > now() - interval '3 days'
     and not exists (select 1 from bet_results r where r.venue = c.venue and r.id = c.id and not (r.yes is null and r.reason = 'ceiling'))
   order by c.asks desc, c.id`;

/** A day's sample of settled results written OLD_AFTER_DAYS to OLD_BEFORE_DAYS ago (a different sample each day). */
export const OLD_SQL = `
  select id, yes from bet_results
   where venue = $1 and yes is not null
     and checked_at < now() - make_interval(days => ${OLD_AFTER_DAYS}) and checked_at > now() - make_interval(days => ${OLD_BEFORE_DAYS})
   order by md5(id || $2) limit $3`;

/** e2e7: per exchange, the oldest settled result's write time and how many sit in the old sample's window now (archive.ts oldPool). */
export const POOL_SQL = `
  select venue, to_char(min(checked_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as oldest,
         count(*) filter (where checked_at < now() - make_interval(days => ${OLD_AFTER_DAYS}) and checked_at > now() - make_interval(days => ${OLD_BEFORE_DAYS}))::int as n
    from bet_results where yes is not null and venue in ('kalshi', 'polymarket') group by venue`;

export async function archiveSwitch(sql: Sql, on: boolean): Promise<{ ok: true; on: boolean }> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [ARCHIVE_SWITCH_KEY, JSON.stringify({ on })]);
  return { ok: true, on };
}

export async function readArchiveKept(sql: Sql): Promise<{ at: string | null; kept: ArchiveKept | null; on: boolean }> {
  const rows = (await sql.query(`select key, value, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from kv where key in ($1, $2)`, [ARCHIVE_KEY, ARCHIVE_SWITCH_KEY])) as Array<{ key: string; value: unknown; at: string }>;
  const kept = rows.find((r) => r.key === ARCHIVE_KEY);
  const sw = asJson<{ on?: unknown }>(rows.find((r) => r.key === ARCHIVE_SWITCH_KEY)?.value);
  const k = asJson<unknown>(kept?.value);
  return { at: kept?.at ?? null, kept: isArchiveKept(k) ? k : null, on: sw?.on === true };
}

export type ArchiveAnswer = { ok: boolean; ran: boolean; note: string; run?: ArchiveRun };

/** One run (see the head of this file). `fetchImpl` is for tests only; the site's run uses the pacer's getJson. */
export async function runArchiveCheck(sql: Sql, opts: { dry: boolean; nowMs?: number }): Promise<ArchiveAnswer> {
  const nowMs = opts.nowMs ?? Date.now();
  const day = dayOf(nowMs);
  const { kept, on } = await readArchiveKept(sql);
  if (!opts.dry) {
    if (!on) return { ok: true, ran: false, note: "src3 archive check is off (mode=src3-on after the dry probe): nothing asked" };
    if (kept?.last.day === day && !kept.last.dry) return { ok: true, ran: false, note: `src3 archive check already ran today: ${archiveNote(kept.last)}` };
  }
  const [held] = (await sql.query(`select at > now() - interval '3 minutes' and value <> '"job"'::jsonb as busy from kv where key = 'grade-run'`)) as Array<{ busy: boolean }>;
  if (held?.busy === true) return { ok: true, ran: false, note: "the collector is grading now: nothing asked" };
  const [{ claimRun, finishRun }, { GRADE_JOB_LEASE, loadRefusals, saveRefusals }] = await Promise.all([import("../run-lock.ts"), import("@/lib/bets.server")]);
  const holder = `src3-archive ${nowMs}-${Math.floor(Math.random() * 1e6)}`;
  if (!(await claimRun(sql, { key: GRADE_JOB_LEASE, holder, staleMinutes: 2 }))) return { ok: true, ran: false, note: "a grading call is running: nothing asked" };
  try {
    await loadRefusals(sql);
    const run: ArchiveRun = {
      day,
      at: new Date(nowMs).toISOString(),
      dry: opts.dry,
      requests: 0,
      refused: [],
      cutoff: null,
      stuck: { total: 0, asked: 0, said: countVerdicts([], "kalshi", emptyRead()), settled: 0, voided: 0, written: 0, sample: [] },
      cross: { kalshi: emptyCross(), polymarket: emptyCross(), kalshiArchive: 0, kalshiLive: 0 },
    };
    let kalshiStopped = false;
    const ask = async (url: string, label: string): Promise<unknown | null> => {
      const got = await getJson(url, { timeoutMs: 12_000, share: "grading" });
      if (!got.skipped) run.requests += 1;
      if (isRefusal(got.status)) {
        run.refused.push(`${label} ${got.status}${got.skipped ? " (still paused)" : ""}`);
        return null;
      }
      return got.status === 200 ? got.body : null;
    };
    const markets = (body: unknown): unknown[] | null => {
      const m = (body as { markets?: unknown } | null)?.markets;
      return Array.isArray(m) ? m : null;
    };

    // 1. Kalshi's cutoff.
    const cut = await ask(`${KALSHI_BASE}/historical/cutoff`, "kalshi /historical/cutoff");
    if (run.refused.length) kalshiStopped = true;
    run.cutoff = parseCutoff(cut);

    // 2. The stuck markets, asked of the archive.
    const stuck = (await sql.query(STUCK_SQL, [STUCK_MIN_ASKS])) as Array<{ id: string; asks: number }>;
    run.stuck.total = stuck.length;
    const writtenIds: string[] = [];
    if (!kalshiStopped && run.cutoff && stuck.length) {
      const ids = stuck.slice(0, KALSHI_PER_ASK).map((s) => String(s.id));
      const got = markets(await ask(historicalMarketsUrl(KALSHI_BASE, ids), "kalshi /historical/markets"));
      if (run.refused.length) kalshiStopped = true;
      if (got) {
        const read = readKalshiMarkets(ids, got);
        run.stuck.asked = ids.length;
        run.stuck.said = countVerdicts(ids, "kalshi", read);
        run.stuck.sample = stuck.slice(0, 8).map((s) => ({ id: String(s.id), asks: Number(s.asks), said: read.said.get(`kalshi|${s.id}`) ?? "not returned" }));
        const rows = archiveRows(ids, read);
        run.stuck.settled = rows.filter((r) => r.yes != null).length;
        run.stuck.voided = rows.filter((r) => r.yes == null).length;
        if (!opts.dry && rows.length) {
          // The grader's own write: a new result, or a ceiling void replaced; any other stored result is never changed.
          const written = (await sql.query(
            `insert into bet_results (venue, id, yes, reason) select venue, id, yes, reason from jsonb_to_recordset($1::jsonb) as x(venue text, id text, yes boolean, reason text)
             on conflict (venue, id) do update set yes = excluded.yes, reason = excluded.reason, checked_at = now()
             where bet_results.yes is null and bet_results.reason = 'ceiling'
             returning id`,
            [JSON.stringify(rows.map((r) => ({ venue: r.venue, id: r.id, yes: r.yes, reason: r.yes == null ? (r.reason ?? null) : null })))],
          )) as Array<{ id: string }>;
          run.stuck.written = written.length;
          writtenIds.push(...written.map((w) => String(w.id)));
        }
      }
    }

    // e2e7: what the old sample is drawn from, so an empty sample says why (archive.ts oldPool, emptyPoolWhy).
    const pools = (await sql.query(POOL_SQL)) as Array<{ venue: string; oldest: string | null; n: number }>;
    run.cross.pool = { kalshi: oldPool(pools.find((p) => p.venue === "kalshi")), polymarket: oldPool(pools.find((p) => p.venue === "polymarket")) };

    // 3. Old Kalshi results: the archive first, then the live list for any it did not hold (settled after the cutoff).
    if (!kalshiStopped && run.cutoff) {
      const old = ((await sql.query(OLD_SQL, ["kalshi", day, KALSHI_PER_ASK])) as Array<{ id: string; yes: boolean }>).map((r) => ({ venue: "kalshi", id: String(r.id), yes: r.yes === true }));
      if (old.length) {
        const read: MarketsRead = emptyRead();
        const arch = markets(await ask(historicalMarketsUrl(KALSHI_BASE, old.map((o) => o.id)), "kalshi /historical/markets"));
        if (run.refused.length) kalshiStopped = true;
        if (arch) readKalshiMarkets(old.map((o) => o.id), arch, read);
        run.cross.kalshiArchive = read.said.size;
        const rest = old.filter((o) => !read.said.has(`kalshi|${o.id}`)).map((o) => o.id);
        if (!kalshiStopped && arch && rest.length) {
          const live = markets(await ask(`${KALSHI_BASE}/markets?limit=100&tickers=${rest.map(encodeURIComponent).join(",")}`, "kalshi /markets"));
          if (live) readKalshiMarkets(rest, live, read);
          run.cross.kalshiLive = read.said.size - run.cross.kalshiArchive;
        }
        if (arch) compareStored(old, read, run.cross.kalshi);
      }
    }

    // 4. Old Polymarket results (Polymarket keeps closed markets in its own list; closed=any as the grader asks).
    const oldPoly = ((await sql.query(OLD_SQL, ["polymarket", day, POLY_PER_ASK])) as Array<{ id: string; yes: boolean }>).map((r) => ({ venue: "polymarket", id: String(r.id), yes: r.yes === true }));
    if (oldPoly.length) {
      const before = run.refused.length;
      const body = await ask(polymarketGradeUrl(oldPoly.map((o) => o.id)), "polymarket /markets");
      if (run.refused.length === before && Array.isArray(body)) compareStored(oldPoly, readPolymarketMarkets(oldPoly.map((o) => o.id), body), run.cross.polymarket);
    }

    await saveRefusals(sql);
    if (!opts.dry) {
      await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [ARCHIVE_KEY, JSON.stringify(keptAfter(kept, run, writtenIds))]);
    }
    return { ok: run.refused.length === 0, ran: true, note: archiveNote(run), run };
  } finally {
    await finishRun(sql, holder, GRADE_JOB_LEASE);
  }
}
