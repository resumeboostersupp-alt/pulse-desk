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
/** A waiter not seen for this long has gone and is skipped in the queue. */
export const WAIT_STALE_S = 5;

export type LeaseStats = {
  requests: number;
  waitedMs: number;
  maxWaitMs: number;
  timeouts: number;
  errors: number;
  /** audit17: leases this run took that the last holder had not released (it ran out under that holder), and from whom. */
  takeovers?: number;
  takenFrom?: string[];
};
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
export async function tryLeaseFrom(sql: Sql, host: string, holder: string, leaseMs: number = LEASE_MS): Promise<{ ok: boolean; takenFrom: string | null }> {
  const gap = HOST_MIN_GAP_MS[host] ?? 0;
  const rows = await sql.query<{ holder: string; was_holder: string | null; was_released: boolean | null }>(
    `with prev as (select holder as was_holder, released as was_released from host_lease where host = $1::text), me as (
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
       requests = l.requests + 1, takeovers = l.takeovers + (case when l.released then 0 else 1 end), updated_at = now()
     where (l.released or l.until <= now()) and l.last_start + make_interval(secs => $4::float8 / 1000) <= now()
     returning l.holder, (select was_holder from prev) as was_holder, (select was_released from prev) as was_released`,
    [host, holder, leaseMs, gap],
  );
  if (!rows.length) return { ok: false, takenFrom: null };
  const r = rows[0];
  return { ok: true, takenFrom: r.was_released === false && r.was_holder != null && r.was_holder !== holder ? String(r.was_holder) : null };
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

/** Lets the host's lease go (only this holder's), leaves the queue, and adds the wait to the host's counts. */
export async function releaseLease(sql: Sql, host: string, holder: string, waitedMs: number): Promise<void> {
  const w = Math.max(0, Math.round(waitedMs));
  await sql.query(
    `with gone as (delete from host_lease_wait where host = $1 and holder = $2)
     update host_lease set released = true, until = least(until, now()), waited_ms = waited_ms + $3, max_wait_ms = greatest(max_wait_ms, $3), updated_at = now()
     where host = $1 and holder = $2 and not released`,
    [host, holder, w],
  );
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
      if (r.takenFrom) {
        scope.stats.takeovers = (scope.stats.takeovers ?? 0) + 1;
        scope.stats.takenFrom = [...new Set([...(scope.stats.takenFrom ?? []), `${host} from ${r.takenFrom.slice(0, 60)}`])];
      }
    } catch {
      scope.stats.errors++;
    }
    if (got) {
      const waited = sent - t0;
      scope.stats.requests++;
      scope.stats.waitedMs += waited;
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
          // 4. The next request (this run's or another lane's) may start once the row says so.
          void releaseLease(scope.sql, host, scope.holder, waited)
            .catch(() => undefined)
            .finally(done);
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
  if (!s.requests && !s.timeouts && !s.errors && !s.takeovers) return "host lock: no shared-host request";
  const parts = [`host lock: ${s.requests} shared-host request${s.requests === 1 ? "" : "s"} one at a time across lanes, waited ${(s.waitedMs / 1000).toFixed(1)} s in all (longest ${(s.maxWaitMs / 1000).toFixed(1)} s)`];
  if (s.timeouts) parts.push(`${s.timeouts} not sent: no turn in time`);
  if (s.errors) parts.push(`${s.errors} lease reads failed and were retried`);
  if (s.takeovers) parts.push(`${s.takeovers} lease${s.takeovers === 1 ? "" : "s"} taken over unreleased (${(s.takenFrom ?? []).join("; ")})`);
  return parts.join(", ");
}
