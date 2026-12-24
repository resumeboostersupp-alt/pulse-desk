// One reader per shared host across the collector's lanes (ownerdec1, owner 2026-12-23: "Yes on 1 and 2", switch the
// lanes on). The lanes were held off (run-lane.server.ts DEFAULT_MODE) because five lanes at once would call Yahoo and
// the other SHARED_HOSTS (jobs/lanes.ts) from up to five places together, against the one-reader-per-host rule.
//
// How. A lane run (and, with the lanes on, the grading collector and the tail) runs inside withHostLeases(). While it
// does, every request it sends to a host in SHARED_HOSTS goes through the request meter (net-meter.ts meteredFetch,
// which every outside request of the instance passes), and the meter first asks this module for a turn:
//  1. one turn at a time per host inside the run (the run's own requests to the host queue in order);
//  2. then the host's lease row in the database (migration 0352): taken only when no lease is held (or it ran out),
//     the host's published gap since the last start has passed (polite-fetch.ts HOST_MIN_GAP_MS, the existing pacing),
//     and no other holder has been waiting longer (host_lease_wait, first come first served), all in one statement;
//  3. the lease lasts LEASE_MS; the request is aborted by its sender ABORT_MARGIN_MS before that, so a lease never
//     runs out under a request still in flight (a lease taken over unreleased is counted: takeovers, which stays 0);
//  4. it is released as soon as the answer's headers arrive, or the request fails.
// A turn not got by the run's deadline, the request's own abort, or MAX_WAIT_MS fails that request as a timeout (never
// retried by polite-fetch, never sent): no request to a shared host leaves without the lease. Requests to a host only
// one lane reaches are not touched, and nothing changes while the lanes are off (the single collector is alone).
//
// Server only (AsyncLocalStorage); the SQL is in plain statements so the tests run it on in-memory Postgres.
import { AsyncLocalStorage } from "node:async_hooks";
import type { Sql } from "../db.ts";
import { setHostGate, type HostTurn } from "../net-meter.ts";
import { HOST_MIN_GAP_MS } from "../polite-fetch.ts";
import { SHARED_HOSTS } from "./lanes.ts";

/** How long one request's lease lasts. */
export const LEASE_MS = 30_000;
/**
 * The sender aborts its request this long before its lease would run out. audit17: was 3 s. Releasing is one more
 * database write after the abort, and at 05:09Z on 2026-12-24, with four lanes and the grading run writing at once,
 * one Yahoo lease ran out before its release landed (one takeover). 8 s leaves the release that long.
 */
export const ABORT_MARGIN_MS = 8_000;
/** The longest one request waits for its turn across the lanes. */
export const MAX_WAIT_MS = 45_000;
/**
 * audit18 (coordinator 08:04Z 2026-12-24): a lease that ran out longer ago than this has no request under it (its
 * sender aborts it ABORT_MARGIN_MS before the end, and a stopped function's requests are gone), so taking it is not a
 * takeover: it is a STALE lease, left by a run the host stopped. The 07:30Z window's 6 new "takeovers" were all leases
 * of the 05:00Z bets lane (holder lane bets watch@1798088890750-..., stopped by the host 2.5 hours before, before the
 * lane guard), taken by the first lane to need each host. Logged (host_lease_takeover.stale), never counted.
 */
export const STALE_LEASE_S = 30;
/** A waiter not seen for this long has gone and is skipped in the queue. */
export const WAIT_STALE_S = 5;

export type LeaseStats = {
  requests: number;
  /**
   * audit20: the wait for the host's turn ACROSS the lanes only (polling the lease row), summed over requests. Until
   * audit20 this also counted the time a request queued behind the same run's own earlier requests to the host (step
   * 1 of the module note): the grade lane of 2026-12-24 10:00Z "waited 13.7 s" in a run 4.1 s long, most of it its own
   * thirteen parallel Yahoo requests waiting for each other, which read as waiting behind the stocks lane.
   */
  waitedMs: number;
  maxWaitMs: number;
  /** audit20: the time requests queued behind the same run's own requests to the host (never another lane's), summed. */
  queuedMs?: number;
  timeouts: number;
  errors: number;
  /** audit17: leases this run took that the last holder had not released (it ran out under that holder), and from whom. */
  takeovers?: number;
  takenFrom?: string[];
  /**
   * audit18: per step (withLeaseStep) and host, the requests that took the lease, how long the step held it (lease taken
   * to release) and waited for it. Only steps run under withLeaseStep are named. The grading collector waited 16.7 s for
   * 55 shared-host requests in one window (audit17) and no row said which grader held Yahoo.
   */
  bySteps?: Record<string, { step: string; host: string; requests: number; heldMs: number; waitedMs: number; /** audit20: behind the run's own requests */ queuedMs?: number }>;
  /** audit18: releases that landed after the lease had run out; release writes retried; release writes that never landed. */
  lateReleases?: number;
  /** audit18: stale leases taken (ran out over STALE_LEASE_S before: a stopped run's), not takeovers; and from whom. */
  staleTaken?: number;
  staleFrom?: string[];
  releaseRetries?: number;
  releaseFailed?: number;
};

const STEP = new AsyncLocalStorage<string>();
/** audit18: runs `fn` with its shared-host requests counted under `step` in the run's lease counts. */
export function withLeaseStep<T>(step: string, fn: () => Promise<T>): Promise<T> {
  return STEP.run(step.slice(0, 40), fn);
}
export type LeaseScope = {
  sql: Sql;
  holder: string;
  /** No turn is waited for past this (ms since epoch). */
  deadline: number;
  stats: LeaseStats;
  /** Per host: the end of the run's own queue for that host. */
  queue: Map<string, Promise<void>>;
  opts: LeaseOpts;
  /** audit17: aborted when the run ends, so no request of the run outlives it holding a lease. */
  stop: AbortController;
};
export type LeaseOpts = { leaseMs?: number; abortMarginMs?: number; maxWaitMs?: number; pollMs?: () => number; hosts?: ReadonlySet<string> };

const STORE = new AsyncLocalStorage<LeaseScope>();
const SHARED: ReadonlySet<string> = new Set(Object.keys(SHARED_HOSTS));

/** Whether a host's requests take the cross-lane lease. */
export const leasedHost = (host: string, hosts: ReadonlySet<string> = SHARED): boolean => hosts.has(host.toLowerCase());

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One try for the host's lease. True when this holder now holds it. */
export async function tryLease(sql: Sql, host: string, holder: string, leaseMs: number = LEASE_MS): Promise<boolean> {
  return (await tryLeaseFrom(sql, host, holder, leaseMs)).ok;
}

/**
 * audit17: the same try, saying whose unreleased lease it took over (null when the lease was released or new). The
 * 05:00Z bets lane of 2026-12-24 was stopped by the host while holding Yahoo's lease; the next lane took it over and
 * host_lease counted one takeover with no word of whose it was.
 */
export async function tryLeaseFrom(sql: Sql, host: string, holder: string, leaseMs: number = LEASE_MS): Promise<{ ok: boolean; takenFrom: string | null; /** audit18: a stale lease (ran out over STALE_LEASE_S ago) taken: not a takeover. */ staleFrom?: string }> {
  const gap = HOST_MIN_GAP_MS[host] ?? 0;
  const rows = await sql.query<{ holder: string; was_holder: string | null; was_released: boolean | null; was_until: string | Date | null; was_start: string | Date | null; was_stale: boolean | null }>(
    `with prev as (select holder as was_holder, released as was_released, until as was_until, last_start as was_start from host_lease where host = $1::text), me as (
       insert into host_lease_wait (host, holder) values ($1::text, $2::text)
       on conflict (host, holder) do update set seen = now()
       returning since
     ), ahead as (
       select count(*)::int as n from host_lease_wait w, me
       where w.host = $1 and w.holder <> $2 and w.seen > now() - make_interval(secs => ${WAIT_STALE_S}) and (w.since, w.holder) < (me.since, $2::text)
     )
     insert into host_lease as l (host, holder, until, last_start, released, requests, updated_at)
     select $1::text, $2::text, now() + make_interval(secs => $3::float8 / 1000), now(), false, 1, now() where (select n from ahead) = 0
     on conflict (host) do update set holder = excluded.holder, until = excluded.until, last_start = excluded.last_start, released = false,
       requests = l.requests + 1, takeovers = l.takeovers + (case when l.released or l.holder = excluded.holder or l.until <= now() - make_interval(secs => ${STALE_LEASE_S}) then 0 else 1 end), updated_at = now()
     where (l.released or l.until <= now()) and l.last_start + make_interval(secs => $4::float8 / 1000) <= now()
     returning l.holder, (select was_holder from prev) as was_holder, (select was_released from prev) as was_released,
       (select was_until from prev) as was_until, (select was_start from prev) as was_start,
       (select was_until <= now() - make_interval(secs => ${STALE_LEASE_S}) from prev) as was_stale`,
    [host, holder, leaseMs, gap],
  );
  if (!rows.length) return { ok: false, takenFrom: null };
  const r = rows[0];
  const other = r.was_released === false && r.was_holder != null && r.was_holder !== holder;
  const stale = other && r.was_stale === true;
  const takenFrom = other && !stale ? String(r.was_holder) : null;
  // audit18: a takeover names both holders in its own row (migration 0353), so the next one can be read from the
  // database without a lane note. Only when host_lease counted one (the old lease unreleased), and never in the way
  // of the lease itself: a missing table (migration not yet run) or a failed write leaves the turn as it was.
  if (other) await logTakeover(sql, host, holder, String(r.was_holder), r.was_until, r.was_start, stale);
  return { ok: true, takenFrom, ...(stale ? { staleFrom: String(r.was_holder) } : {}) };
}

/** audit18: one takeover's row (host_lease_takeover, migration 0353). Never throws. */
export async function logTakeover(sql: Sql, host: string, taker: string, takenFrom: string, leaseUntil: string | Date | null, leaseStarted: string | Date | null, stale = false): Promise<boolean> {
  const iso = (v: string | Date | null) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
  try {
    await sql.query(`insert into host_lease_takeover (host, taker, taken_from, lease_until, lease_started, stale) values ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)`, [host, taker.slice(0, 120), takenFrom.slice(0, 120), iso(leaseUntil), iso(leaseStarted), stale]);
    return true;
  } catch {
    return false;
  }
}

export type TakeoverRow = { at: string; host: string; taker: string; takenFrom: string | null; leaseUntil: string | null; leaseStarted: string | null; lateByS: number | null; /** a stale lease (no request under it): not a takeover */ stale: boolean };

/** audit18: the latest takeovers (newest first), each naming both holders and how far past its end the lease was taken; [] before migration 0353. */
export async function readTakeovers(sql: Sql, limit = 20): Promise<TakeoverRow[]> {
  try {
    const rows = await sql.query<{ at: string | Date; host: string; taker: string; taken_from: string | null; lease_until: string | Date | null; lease_started: string | Date | null; stale: boolean | null }>(
      `select at, host, taker, taken_from, lease_until, lease_started, stale from host_lease_takeover order by at desc, id desc limit $1`,
      [Math.max(1, Math.min(200, Math.floor(limit)))],
    );
    const iso = (v: string | Date | null) => (v == null ? null : new Date(v).toISOString());
    return rows.map((r) => {
      const at = iso(r.at) as string;
      const until = iso(r.lease_until);
      return { at, host: r.host, taker: r.taker, takenFrom: r.taken_from, leaseUntil: until, leaseStarted: iso(r.lease_started), lateByS: until ? Math.round((Date.parse(at) - Date.parse(until)) / 100) / 10 : null, stale: r.stale === true };
    });
  } catch {
    return [];
  }
}

/** audit17: lets go of every lease this holder still has (a run ending, however it ends); returns how many. */
export async function releaseAllLeases(sql: Sql, holder: string): Promise<number> {
  const rows = await sql.query<{ host: string }>(
    `update host_lease set released = true, until = least(until, now()), updated_at = now() where holder = $1 and not released returning host`,
    [holder],
  );
  await sql.query(`delete from host_lease_wait where holder = $1`, [holder]).catch(() => undefined);
  return rows.length;
}

/**
 * audit17: how long a lease may be taken for with `remainingMs` of the run left: never past the run's own deadline (the
 * request is aborted `margin` before the lease ends, so it ends by the deadline), and null when too little is left for
 * one request (under a second, or a whole lease when leases are shorter, after the margin): the request is not sent.
 */
export function leaseFor(leaseMs: number, remainingMs: number, margin: number): number | null {
  const ms = Math.min(leaseMs, remainingMs + margin);
  return ms - margin >= Math.min(1000, leaseMs - margin) ? ms : null;
}

/**
 * Lets the host's lease go (only this holder's), leaves the queue, and adds the wait to the host's counts. audit18:
 * answers whether the release landed before the lease's end ("late": after it, when another lane may already have
 * counted a takeover). The write is the caller's to retry (releaseWithRetry).
 */
export async function releaseLease(sql: Sql, host: string, holder: string, waitedMs: number): Promise<"in time" | "late" | "none"> {
  const w = Math.max(0, Math.round(waitedMs));
  const rows = await sql.query<{ late: boolean }>(
    `with gone as (delete from host_lease_wait where host = $1 and holder = $2)
     update host_lease set released = true, until = least(until, now()), waited_ms = waited_ms + $3, max_wait_ms = greatest(max_wait_ms, $3), updated_at = now()
     where host = $1 and holder = $2 and not released
     returning (until < now()) as late`,
    [host, holder, w],
  );
  // `until` in RETURNING is the new value (least(until, now())): strictly before now() only when the lease had run out.
  return rows.length ? (rows[0].late ? "late" : "in time") : "none";
}

/** audit18: release delays tried after a failed release write (ms). */
export const RELEASE_RETRY_MS: readonly number[] = [250, 750, 1500];

/**
 * audit18: the release, tried again when its write fails. A release write lost under load (the 07:30Z window of
 * 2026-12-24: 936 lease requests from five lanes and their waiters' polls) left the lease unreleased until its end, and
 * the next holder counted a takeover although the request had long finished. Counts the outcome on `stats`.
 */
export async function releaseWithRetry(sql: Sql, host: string, holder: string, waitedMs: number, stats: LeaseStats, delays: readonly number[] = RELEASE_RETRY_MS): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      const r = await releaseLease(sql, host, holder, waitedMs);
      // "none" (the row no longer this holder's: taken over, counted by the taker, or let go at the run's end) is not counted.
      if (r === "late") stats.lateReleases = (stats.lateReleases ?? 0) + 1;
      if (i > 0) stats.releaseRetries = (stats.releaseRetries ?? 0) + i;
      return;
    } catch {
      if (i >= delays.length) {
        stats.releaseFailed = (stats.releaseFailed ?? 0) + 1;
        return;
      }
      await sleep(delays[i]);
    }
  }
}

/** Leaves the queue after a turn not got in time, and counts it. */
export async function giveUpLease(sql: Sql, host: string, holder: string): Promise<void> {
  await sql.query(`with gone as (delete from host_lease_wait where host = $1 and holder = $2) update host_lease set timeouts = timeouts + 1, updated_at = now() where host = $1`, [host, holder]);
}

/** Waits for this scope's turn on a host: the run's own queue, then the lease. Resolves to a turn or a refusal. */
async function takeTurn(scope: LeaseScope, host: string, signal: AbortSignal | null): Promise<HostTurn> {
  const leaseMs = scope.opts.leaseMs ?? LEASE_MS;
  const margin = scope.opts.abortMarginMs ?? ABORT_MARGIN_MS;
  const t0 = Date.now();
  const giveUpAt = Math.min(scope.deadline, t0 + (scope.opts.maxWaitMs ?? MAX_WAIT_MS));
  // 1. The run's own queue for this host: one of its requests at a time.
  const before = scope.queue.get(host) ?? Promise.resolve();
  let done!: () => void;
  const mine = new Promise<void>((r) => (done = r));
  scope.queue.set(host, before.then(() => mine));
  await before;
  // audit20: from here on the wait is for the host's turn across the lanes; before it, behind the run's own requests.
  const queuedAt = Date.now();
  const fail = async (reason: string): Promise<HostTurn> => {
    scope.stats.timeouts++;
    await giveUpLease(scope.sql, host, scope.holder).catch(() => undefined);
    done();
    return { ok: false, reason };
  };
  // 2. The lease, first come first served across the lanes.
  for (;;) {
    if (signal?.aborted) return fail("the request was cancelled while it waited for the host's turn");
    if (scope.stop.signal.aborted) return fail("the run ended while the request waited for the host's turn");
    if (Date.now() >= giveUpAt) return fail(`waited ${Math.round((Date.now() - t0) / 1000)} s for ${host}'s turn across the lanes`);
    const sent = Date.now();
    // audit17: no lease longer than the run has left.
    const thisLease = leaseFor(leaseMs, scope.deadline - sent, margin);
    if (thisLease == null) return fail(`too little of the run left for a request to ${host}`);
    let got = false;
    try {
      const r = await tryLeaseFrom(scope.sql, host, scope.holder, thisLease);
      got = r.ok;
      if (r.staleFrom) {
        scope.stats.staleTaken = (scope.stats.staleTaken ?? 0) + 1;
        scope.stats.staleFrom = [...new Set([...(scope.stats.staleFrom ?? []), `${host} from ${r.staleFrom.slice(0, 60)}`])];
      }
      if (r.takenFrom) {
        scope.stats.takeovers = (scope.stats.takeovers ?? 0) + 1;
        scope.stats.takenFrom = [...new Set([...(scope.stats.takenFrom ?? []), `${host} from ${r.takenFrom.slice(0, 60)}`])];
      }
    } catch {
      scope.stats.errors++;
      // audit18: the statement may have landed and only its answer been lost: this holder may hold the lease without
      // knowing. Letting it go (only this holder's) keeps it from running out unreleased under the next lane.
      await releaseLease(scope.sql, host, scope.holder, 0).catch(() => undefined);
    }
    if (got) {
      // audit20: the wait across the lanes (from the run's own queue to the statement that took the lease) apart from
      // the queue behind the run's own requests; the lease row's waited_ms adds the first only.
      const queued = queuedAt - t0;
      const waited = Math.max(0, sent - queuedAt);
      const step = STEP.getStore();
      const gotAt = Date.now();
      const per = step ? ((scope.stats.bySteps ??= {})[`${step}|${host}`] ??= { step, host, requests: 0, heldMs: 0, waitedMs: 0, queuedMs: 0 }) : null;
      if (per) {
        per.requests++;
        per.waitedMs += waited;
        per.queuedMs = (per.queuedMs ?? 0) + queued;
      }
      scope.stats.requests++;
      scope.stats.waitedMs += waited;
      scope.stats.queuedMs = (scope.stats.queuedMs ?? 0) + queued;
      scope.stats.maxWaitMs = Math.max(scope.stats.maxWaitMs, waited);
      // 3. Abort before the lease could run out, counted from before the statement that took it was sent.
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(new DOMException(`${host}'s lease across the lanes ran out`, "TimeoutError")), Math.max(1, sent + thisLease - margin - Date.now()));
      let released = false;
      return {
        ok: true,
        signal: AbortSignal.any([...(signal ? [signal] : []), ctl.signal, scope.stop.signal]),
        release: () => {
          if (released) return;
          released = true;
          clearTimeout(timer);
          if (per) per.heldMs += Date.now() - gotAt;
          // 4. The next request (this run's or another lane's) may start once the row says so.
          void releaseWithRetry(scope.sql, host, scope.holder, waited, scope.stats).finally(done);
        },
      };
    }
    await sleep(scope.opts.pollMs ? scope.opts.pollMs() : 60 + Math.floor(Math.random() * 80));
  }
}

/** The gate the request meter calls (net-meter.ts setHostGate): a turn for a leased host inside a scope, else null. */
function gate(host: string, signal: AbortSignal | null): Promise<HostTurn> | null {
  const scope = STORE.getStore();
  if (!scope || !leasedHost(host, scope.opts.hosts)) return null;
  return takeTurn(scope, host.toLowerCase(), signal);
}

/**
 * Runs `fn` with every request it sends to a shared host taking the host's lease first. `holder` names the run (a lane
 * run's holder); `deadline` is when it must be done. Returns fn's result and the run's lease counts.
 */
export async function withHostLeases<T>(sql: Sql, holder: string, deadline: number, fn: () => Promise<T>, opts: LeaseOpts = {}): Promise<{ value: T; stats: LeaseStats }> {
  setHostGate(gate);
  const scope: LeaseScope = { sql, holder: holder.slice(0, 120), deadline, stats: { requests: 0, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0 }, queue: new Map(), opts, stop: new AbortController() };
  try {
    const value = await STORE.run(scope, fn);
    return { value, stats: scope.stats };
  } finally {
    // audit17: however the run ends (its work done, or left at its deadline), its requests to shared hosts are aborted
    // and every lease it still holds is let go, so no lease of a finished run runs out under the next lane.
    scope.stop.abort(new DOMException("the run ended", "AbortError"));
    await releaseAllLeases(sql, scope.holder).catch(() => 0);
  }
}

/** Whether the lease tables are there (migration 0352). A lane does not run without them. */
export async function leaseTablesReady(sql: Sql): Promise<boolean> {
  try {
    await sql.query(`select 1 from host_lease limit 1`);
    await sql.query(`select 1 from host_lease_wait limit 1`);
    return true;
  } catch {
    return false;
  }
}

/** One plain part for a run's note: how many shared-host requests took the lease, and the waits. */
export function leaseNote(s: LeaseStats): string {
  if (!s.requests && !s.timeouts && !s.errors && !s.takeovers && !s.lateReleases && !s.releaseFailed) return "host lock: no shared-host request";
  const parts = [`host lock: ${s.requests} shared-host request${s.requests === 1 ? "" : "s"} one at a time across lanes, waited ${(s.waitedMs / 1000).toFixed(1)} s in all (longest ${(s.maxWaitMs / 1000).toFixed(1)} s)`];
  // audit20: the run's own requests waiting for each other are not a wait for another lane, and are named apart.
  if ((s.queuedMs ?? 0) >= 50) parts.push(`${((s.queuedMs ?? 0) / 1000).toFixed(1)} s more behind the run's own requests to the same host`);
  if (s.timeouts) parts.push(`${s.timeouts} not sent: no turn in time`);
  if (s.errors) parts.push(`${s.errors} lease reads failed and were retried`);
  if (s.staleTaken) parts.push(`${s.staleTaken} stale lease${s.staleTaken === 1 ? "" : "s"} let go of a stopped run, not a takeover (${(s.staleFrom ?? []).join("; ")})`);
  if (s.lateReleases) parts.push(`${s.lateReleases} release${s.lateReleases === 1 ? "" : "s"} landed after the lease ran out`);
  if (s.releaseRetries) parts.push(`${s.releaseRetries} release write${s.releaseRetries === 1 ? "" : "s"} retried`);
  if (s.releaseFailed) parts.push(`${s.releaseFailed} release${s.releaseFailed === 1 ? "" : "s"} never landed (let go at the run's end)`);
  if (s.takeovers) parts.push(`${s.takeovers} lease${s.takeovers === 1 ? "" : "s"} taken over unreleased (${(s.takenFrom ?? []).join("; ")})`);
  const held = heldLongest(s);
  if (held.length) parts.push(`held longest: ${held.map((h) => `${h.step} on ${h.host} ${(h.heldMs / 1000).toFixed(1)} s (${h.requests} request${h.requests === 1 ? "" : "s"}, waited ${(h.waitedMs / 1000).toFixed(1)} s${(h.queuedMs ?? 0) >= 50 ? `, ${((h.queuedMs ?? 0) / 1000).toFixed(1)} s behind its own` : ""})`).join("; ")}`);
  return parts.join(", ");
}

/** audit18: the steps that held a shared host's lease longest in a run (at most `n`, longest first). */
export function heldLongest(s: LeaseStats, n = 3): Array<{ step: string; host: string; requests: number; heldMs: number; waitedMs: number; queuedMs?: number }> {
  return Object.values(s.bySteps ?? {})
    .filter((x) => x.requests > 0)
    .sort((a, b) => b.heldMs - a.heldMs || b.requests - a.requests)
    .slice(0, n);
}
