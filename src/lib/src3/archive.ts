// src3 (free sources round 3, G2: buy records graded right; register 2026-12-25-src3-kalshi-archive-settle). Kalshi's
// settled-market archive (GET /historical/cutoff and /historical/markets on api.elections.kalshi.com, a host the site
// already reads, public: the endpoints' OpenAPI entry carries `security: []`) and Polymarket's own markets reply, read to
// (1) settle the Kalshi markets the grading queue can no longer reach and (2) check stored results 30 to 200 days old.
//
// Why. Kalshi moves a market that settled before its archive cutoff (`market_settled_ts`) out of the live data set:
// "Settled markets and their candlesticks older than the cutoff will not appear" in GET /markets (docs.kalshi.com,
// Historical Data). The grader asks GET /markets?tickers= only, and a ticker left out of the reply is "missing"
// (bets-guard.ts gradeChecks): it is never settled and never ceiling-voided (a ceiling void needs a returned market), so
// it is asked again every run for up to 200 days and every record that names it waits for good. audit23 re-asks stored
// results 24 hours later in the same requests; nothing re-reads a result once Kalshi has archived its market.
//
// Rules. The verdict is the grader's own (kalshiVerdict, polymarketVerdict, gradeRows with no ceiling): only Kalshi's
// own "yes" or "no" settles and only its own void or cancelled voids. A stored result is never changed by the check:
// a difference is listed for the owner, never applied. Pure: no request and no database here.
import { gradeRows, type GradeRow, type MarketsRead, type Verdict } from "../bets-guard.ts";

/** The kv row the check keeps (the last run's counts, the running totals, the archived ids it settled). */
export const ARCHIVE_KEY = "src3-archive-check";
/** The kv row of the switch (mode=src3-on / src3-off). Off until the integrator's dry probe is read. */
export const ARCHIVE_SWITCH_KEY = "src3-archive-switch";
/** Kalshi tickers asked per request: the grader's own batch (bets.server.ts gradeBets asks 60 at a time). */
export const KALSHI_PER_ASK = 60;
/** Polymarket ids asked per request: the grader's own batch. */
export const POLY_PER_ASK = 40;
/** The most requests one run sends: cutoff, the stuck markets, the old Kalshi results in the archive and then live, Polymarket. */
export const MAX_REQUESTS = 5;
/** Stored results younger than this are audit23's (asked again a day later); this check reads the older ones. */
export const OLD_AFTER_DAYS = 30;
/** As far back as the grader's queue reaches (bets.server.ts gradeBets: 200 days). */
export const OLD_BEFORE_DAYS = 200;
/** A missing ticker counts as stuck once it was asked and left out of the reply at least this many times. */
export const STUCK_MIN_ASKS = 2;
/** Examples kept of each difference, and archived ids kept. */
export const KEEP_EXAMPLES = 40;
export const KEEP_SETTLED_IDS = 500;

/** Kalshi's archive cutoff for markets (GET /historical/cutoff `market_settled_ts`), as ISO, or null. */
export function parseCutoff(body: unknown): string | null {
  const raw = body && typeof body === "object" ? (body as { market_settled_ts?: unknown }).market_settled_ts : null;
  const t = typeof raw === "string" ? Date.parse(raw) : typeof raw === "number" ? (raw > 1e12 ? raw : raw * 1000) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** The archive request for these tickers (at most KALSHI_PER_ASK); the tickers filter returns archived markets only. */
export function historicalMarketsUrl(base: string, tickers: readonly string[]): string {
  return `${base}/historical/markets?limit=100&tickers=${tickers.slice(0, KALSHI_PER_ASK).map(encodeURIComponent).join(",")}`;
}

export type VerdictCounts = Record<Verdict | "not returned", number>;
export const emptyVerdicts = (): VerdictCounts => ({ yes: 0, no: 0, void: 0, open: 0, pending: 0, "not returned": 0 });

/** What the archive said of each stuck ticker asked. */
export function countVerdicts(asked: readonly string[], venue: string, read: MarketsRead): VerdictCounts {
  const out = emptyVerdicts();
  for (const id of asked) out[read.said.get(`${venue}|${id}`) ?? "not returned"] += 1;
  return out;
}

/**
 * The results the archive gives for stuck tickers: the grader's own rule (gradeRows) with no ceiling, so only the
 * exchange's own yes, no or void is ever written. A ticker the archive did not return writes nothing.
 */
export function archiveRows(asked: readonly string[], read: MarketsRead): GradeRow[] {
  return gradeRows(asked.map((id) => ({ venue: "kalshi", id, old: true, ceiling: false })), read.found, read.said);
}

export type Cross = { asked: number; same: number; flipped: number; unsettled: number; notReturned: number; examples: Array<{ key: string; stored: string; now: string }> };
export const emptyCross = (): Cross => ({ asked: 0, same: 0, flipped: 0, unsettled: 0, notReturned: 0, examples: [] });

/**
 * Stored settled results against what the exchange says now. same: the same side; flipped: the other side; unsettled:
 * the exchange now says void, open or pending; not returned: left out of every reply (says nothing). Never applied.
 */
export function compareStored(stored: ReadonlyArray<{ venue: string; id: string; yes: boolean }>, read: MarketsRead, into: Cross = emptyCross()): Cross {
  for (const s of stored) {
    const key = `${s.venue}|${s.id}`;
    into.asked += 1;
    const said = read.said.get(key);
    if (said == null) {
      into.notReturned += 1;
      continue;
    }
    if (said === "yes" || said === "no") {
      if ((said === "yes") === s.yes) into.same += 1;
      else {
        into.flipped += 1;
        if (into.examples.length < KEEP_EXAMPLES) into.examples.push({ key, stored: s.yes ? "yes" : "no", now: said });
      }
      continue;
    }
    into.unsettled += 1;
    if (into.examples.length < KEEP_EXAMPLES) into.examples.push({ key, stored: s.yes ? "yes" : "no", now: said });
  }
  return into;
}

export type ArchiveRun = {
  day: string;
  at: string;
  dry: boolean;
  requests: number;
  refused: string[];
  cutoff: string | null;
  stuck: { total: number; asked: number; said: VerdictCounts; settled: number; voided: number; written: number; sample: Array<{ id: string; asks: number; said: string }> };
  cross: { kalshi: Cross; polymarket: Cross; kalshiArchive: number; kalshiLive: number; pool?: { kalshi: OldPool; polymarket: OldPool } };
};

/**
 * e2e7: the stored results the old sample is drawn from, per exchange: the oldest settled result's write time, how many
 * sit in the OLD_AFTER_DAYS to OLD_BEFORE_DAYS window now, and when the window first holds a result. The first run (16:31Z
 * 2026-12-25) sampled 0 on both exchanges because the oldest stored result was written 2026-12-01 13:36Z, 24 days
 * before: the sample is empty by its registered window, not by a fault, until 30 days after that. Without this the run
 * printed "Kalshi 0, Polymarket 0" with no reason.
 */
export type OldPool = { oldest: string | null; inWindow: number; opensAt: string | null };

/** The pool from one store row per exchange (oldest write time, count in the window). */
export function oldPool(row: { oldest?: unknown; n?: unknown } | null | undefined): OldPool {
  const t = row?.oldest == null ? NaN : Date.parse(String(row.oldest));
  const oldest = Number.isFinite(t) ? new Date(t).toISOString() : null;
  const n = Number(row?.n);
  return { oldest, inWindow: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0, opensAt: oldest ? new Date(Date.parse(oldest) + OLD_AFTER_DAYS * 86_400_000).toISOString() : null };
}

/** Why an exchange's old sample is empty, in words, or null when it is not (or nothing is known). */
export function emptyPoolWhy(venue: string, pool: OldPool | undefined, nowMs: number): string | null {
  if (!pool || pool.inWindow > 0) return null;
  if (!pool.oldest) return `${venue}: no settled result stored`;
  const opens = pool.opensAt ? Date.parse(pool.opensAt) : NaN;
  if (Number.isFinite(opens) && opens > nowMs)
    return `${venue}: none ${OLD_AFTER_DAYS} days old yet (the oldest was written ${pool.oldest.slice(0, 16).replace("T", " ")}Z; the sample opens ${pool.opensAt!.slice(0, 16).replace("T", " ")}Z)`;
  return `${venue}: none written ${OLD_AFTER_DAYS} to ${OLD_BEFORE_DAYS} days ago`;
}

export type ArchiveKept = { last: ArchiveRun; runs: number; since: string; totals: { settled: number; voided: number; flipped: number; unsettled: number; checked: number }; settledIds: string[] };

/** The kept row after one run (never after a dry run): the last run, running totals and the ids settled from the archive. */
export function keptAfter(prev: ArchiveKept | null, run: ArchiveRun, writtenIds: readonly string[]): ArchiveKept {
  const t = prev?.totals ?? { settled: 0, voided: 0, flipped: 0, unsettled: 0, checked: 0 };
  return {
    last: run,
    runs: (prev?.runs ?? 0) + 1,
    since: prev?.since ?? run.at,
    totals: {
      settled: t.settled + run.stuck.settled,
      voided: t.voided + run.stuck.voided,
      flipped: t.flipped + run.cross.kalshi.flipped + run.cross.polymarket.flipped,
      unsettled: t.unsettled + run.cross.kalshi.unsettled + run.cross.polymarket.unsettled,
      checked: t.checked + run.cross.kalshi.asked + run.cross.polymarket.asked,
    },
    settledIds: [...writtenIds, ...(prev?.settledIds ?? [])].slice(0, KEEP_SETTLED_IDS),
  };
}

export const isArchiveKept = (x: unknown): x is ArchiveKept =>
  !!x && typeof x === "object" && typeof (x as ArchiveKept).runs === "number" && !!(x as ArchiveKept).last && Array.isArray((x as ArchiveKept).settledIds);

/** The run's one line (workflow summary, route answer). */
export function archiveNote(run: ArchiveRun): string {
  const s = run.stuck;
  const k = run.cross.kalshi;
  const p = run.cross.polymarket;
  const parts = [
    `Kalshi archive cutoff ${run.cutoff ? run.cutoff.slice(0, 10) : "unread"}`,
    `stuck ${s.total} (asked ${s.asked}: settled ${s.settled}, void ${s.voided}, not in the archive ${s.said["not returned"]}${run.dry ? "; dry, nothing written" : `; written ${s.written}`})`,
    `old results checked: Kalshi ${k.asked} (same ${k.same}, flipped ${k.flipped}, unsettled ${k.unsettled}, not returned ${k.notReturned}), Polymarket ${p.asked} (same ${p.same}, flipped ${p.flipped}, unsettled ${p.unsettled}, not returned ${p.notReturned})`,
  ];
  // e2e7: an empty old sample says why (oldPool).
  const nowMs = Date.parse(run.at);
  const why = [emptyPoolWhy("Kalshi", run.cross.pool?.kalshi, nowMs), emptyPoolWhy("Polymarket", run.cross.pool?.polymarket, nowMs)].filter((x): x is string => !!x);
  if (why.length) parts.push(`old sample empty: ${why.join("; ")}`);
  parts.push(
    `${run.requests} request${run.requests === 1 ? "" : "s"}`,
  );
  if (run.refused.length) parts.push(`refused: ${run.refused.join(", ")} (stopped)`);
  return parts.join("; ");
}

/** The UTC day of a time, YYYY-MM-DD. */
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
