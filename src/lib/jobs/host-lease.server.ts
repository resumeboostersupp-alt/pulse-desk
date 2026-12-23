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
/** The sender aborts its request this long before its lease would run out. */
export const ABORT_MARGIN_MS = 3_000;
/** The longest one request waits for its turn across the lanes. */
export const MAX_WAIT_MS = 45_000;
/** A waiter not seen for this long has gone and is skipped in the queue. */
export const WAIT_STALE_S = 5;

export type LeaseStats = { requests: number; waitedMs: number; maxWaitMs: number; timeouts: number; errors: number };
export type LeaseScope = {
  sql: Sql;
  holder: string;
  /** No turn is waited for past this (ms since epoch). */
  deadline: number;
  stats: LeaseStats;
  /** Per host: the end of the run's own queue for that host. */
  queue: Map<string, Promise<void>>;
  opts: LeaseOpts;
};
export type LeaseOpts = { leaseMs?: number; abortMarginMs?: number; maxWaitMs?: number; pollMs?: () => number; hosts?: ReadonlySet<string> };

const STORE = new AsyncLocalStorage<LeaseScope>();
const SHARED: ReadonlySet<string> = new Set(Object.keys(SHARED_HOSTS));

/** Whether a host's requests take the cross-lane lease. */
export const leasedHost = (host: string, hosts: ReadonlySet<string> = SHARED): boolean => hosts.has(host.toLowerCase());

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One try for the host's lease. True when this holder now holds it. */
export async function tryLease(sql: Sql, host: string, holder: string, leaseMs: number = LEASE_MS): Promise<boolean> {
  const gap = HOST_MIN_GAP_MS[host] ?? 0;
  const rows = await sql.query<{ holder: string }>(
    `with me as (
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
     returning l.holder`,
    [host, holder, leaseMs, gap],
  );
  return rows.length > 0;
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
    if (Date.now() >= giveUpAt) return fail(`waited ${Math.round((Date.now() - t0) / 1000)} s for ${host}'s turn across the lanes`);
    const sent = Date.now();
    let got = false;
    try {
      got = await tryLease(scope.sql, host, scope.holder, leaseMs);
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
      const timer = setTimeout(() => ctl.abort(new DOMException(`${host}'s lease across the lanes ran out`, "TimeoutError")), Math.max(1, sent + leaseMs - margin - Date.now()));
      let released = false;
      return {
        ok: true,
        signal: signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal,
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
  const scope: LeaseScope = { sql, holder: holder.slice(0, 120), deadline, stats: { requests: 0, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0 }, queue: new Map(), opts };
  const value = await STORE.run(scope, fn);
  return { value, stats: scope.stats };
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
  if (!s.requests && !s.timeouts && !s.errors) return "host lock: no shared-host request";
  const parts = [`host lock: ${s.requests} shared-host request${s.requests === 1 ? "" : "s"} one at a time across lanes, waited ${(s.waitedMs / 1000).toFixed(1)} s in all (longest ${(s.maxWaitMs / 1000).toFixed(1)} s)`];
  if (s.timeouts) parts.push(`${s.timeouts} not sent: no turn in time`);
  if (s.errors) parts.push(`${s.errors} lease reads failed and were retried`);
  return parts.join(", ");
}
