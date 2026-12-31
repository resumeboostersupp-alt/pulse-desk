// Stored answers for the page server functions (latency round 2026-12-07, owner: "This takes a really long time to
// load"). A page function used to ask its outside hosts while the visitor waited: 3 to 8 seconds for weather,
// politics, the economy and the props board on a cold server. Now each answer is kept in kv ("page:<name>") with the
// time it was read, and a request is answered from the stored copy at once:
//
//   - stored copy younger than the feed's refresh age: returned as it is;
//   - older: returned as it is, and ONE refresh runs after the answer is sent (the host's waitUntil). A lock row in kv
//     ("page-lock:<name>") makes the refresh single-flight across every server instance, so many viewers never fan out
//     to the outside host; a refresh that fails keeps the old copy and its old time, and the lock lets the next try
//     happen only after it expires;
//   - made by another build (e2e13, the copy's `build`): served as above, and the one refresh starts at once whatever its
//     age, so a deploy that changes a figure reaches the second visitor instead of waiting out the refresh age;
//   - no stored copy (the first visitor ever, or one older than a day): the answer is read inline, as before.
//
// The stored data is the function's own answer, read-at time included: a stored copy keeps the time it was read and is
// never shown as fresher than it is.
//
// LIVE DATA IS NEVER SERVED STALE (owner 2026-12-07: "I don't want to compromise live data either"). Live prices (the
// board quotes, the live snapshot, series, streams, the Pyth token, the market board) never go through this file. A
// context feed that carries exchange prices beside its context (the weather, economy, politics and props boards show
// the Kalshi or Polymarket price of each contract) is marked `priced`: its stored copy is served only while it is
// younger than the feed's own keep time (the same limit the in-memory copy had before), a refresh starts at half that
// age so the next visitor gets a newer one, and past the limit the answer is read inline as before. So a price is
// never older than it was before this change; only the wait is gone. The collector warms every copy (warmAnswer), so a visitor rarely meets a stale one.
//
// Every answer's server time is counted into a small histogram per function and day (latency.ts), flushed to kv at most
// once a minute per server instance, so the daily health check can judge the 95th percentile.
import { BUILD_ID, fromOtherBuild } from "./build-id.ts";
import { fromOwnCheck, goodForCheck } from "./kpm175/check.ts";
import { addDuration, latencyDay, LATENCY_KEY_PREFIX, type LatencyHist } from "./latency.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const ANSWER_KEY_PREFIX = "page:";
export const ANSWER_LOCK_PREFIX = "page-lock:";
/** A refresh lock is held this long at most; a refresh that died leaves it to expire. */
export const ANSWER_LOCK_MS = 90_000;
/** A stored copy older than this is not served: the answer is read inline instead. */
export const ANSWER_MAX_SERVE_MS = 24 * 3600_000;

export type AnswerSpec<T> = {
  /** kv suffix and the latency name, e.g. "weather". */
  name: string;
  /** How old a stored copy may be before a refresh is started. */
  refreshMs: number;
  /** One full read of the answer (the function's old body). */
  compute: () => Promise<T>;
  /** Whether an answer is worth storing (an empty or failed read is not); default: always. */
  keep?: (data: T) => boolean;
  /** A per-answer refresh age, e.g. a minute for a read with one venue missing; default refreshMs. */
  refreshFor?: (data: T) => number;
  lockMs?: number;
  /** Unpriced feeds only: a stored copy older than this is not served (default a day). */
  maxServeMs?: number;
  /**
   * The answer carries exchange prices: the copy is served only while younger than its refresh age, and the refresh
   * starts at PRICED_REFRESH_AT of that age.
   */
  priced?: boolean;
  /** kpm178: a second kv key whose copy of this answer counts too; the newer of the two is used. */
  alsoIn?: string;
  /** kpm178: asked after a read: the kv key it is kept under in place of "page:<name>"; undefined for that one. */
  storeIn?: () => string | undefined;
};

/** A priced answer starts its refresh at this share of its refresh age. */
export const PRICED_REFRESH_AT = 0.5;

export type AnswerDeps = {
  sql?: Sql;
  clock?: () => number;
  /** Runs a promise after the answer is sent (the host's waitUntil); default: the Vercel request context, else nothing. */
  defer?: (p: Promise<unknown>) => void;
  /** The running build (tests only; default this build's id). */
  build?: string;
};

type Kept<T> = { v: 1; at: number; refreshMs: number; build?: string; data: T };
export type AnswerState = "fresh" | "stale" | "inline" | "unstored";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The host's waitUntil when there is one (Vercel exposes it on a global symbol, as @vercel/functions reads it). */
export function hostDefer(p: Promise<unknown>): void {
  p.catch(() => undefined);
  try {
    const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
    ctx?.waitUntil?.(p);
  } catch {
    /* no host context: the promise runs on its own */
  }
}

async function sqlOf(deps: AnswerDeps): Promise<Sql> {
  return deps.sql ?? (await (await import("@/lib/db")).getSql());
}

async function readKept<T>(sql: Sql, name: string, alsoIn?: string): Promise<Kept<T> | null> {
  if (alsoIn) {
    const [own, other] = await Promise.all([readKey<T>(sql, ANSWER_KEY_PREFIX + name), readKey<T>(sql, alsoIn)]);
    return other && (!own || other.at > own.at) ? other : own;
  }
  return readKey<T>(sql, ANSWER_KEY_PREFIX + name);
}

async function readKey<T>(sql: Sql, key: string): Promise<Kept<T> | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    const k = row ? asJson<Kept<T>>(row.value) : null;
    return k && typeof k.at === "number" && Number.isFinite(k.at) && "data" in k ? k : null;
  } catch {
    return null;
  }
}

async function saveKept<T>(sql: Sql, key: string, kept: Kept<T>): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Takes the refresh lock when it is free or expired. True when this caller holds it. */
export async function takeAnswerLock(sql: Sql, name: string, now: number, lockMs = ANSWER_LOCK_MS): Promise<boolean> {
  try {
    const got = await sql.query(
      `insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at where (kv.value->>'until')::float8 < $3 returning key`,
      [ANSWER_LOCK_PREFIX + name, JSON.stringify({ until: now + lockMs }), now],
    );
    return got.length > 0;
  } catch {
    return false;
  }
}

async function releaseLock(sql: Sql, name: string): Promise<void> {
  await sql`delete from kv where key = ${ANSWER_LOCK_PREFIX + name}`.catch(() => undefined);
}

/** In-process single flight: one read of a name at a time per server instance. */
const inflight = new Map<string, Promise<unknown>>();

/** One full read, stored when worth keeping. Throws when the read throws (the stored copy is left alone). */
async function readAndStore<T>(sql: Sql, spec: AnswerSpec<T>, clock: () => number, build: string): Promise<T> {
  const running = inflight.get(spec.name) as Promise<T> | undefined;
  if (running) return running;
  const work = (async () => {
    const started = clock();
    const data = await spec.compute();
    noteLatency(`${spec.name}.refresh`, clock() - started);
    if (spec.keep ? spec.keep(data) : true) {
      // The copy is dated when its read began: a copy is never taken as newer than its figures.
      await saveKept(sql, spec.storeIn?.() ?? ANSWER_KEY_PREFIX + spec.name, { v: 1, at: started, refreshMs: spec.refreshFor ? spec.refreshFor(data) : spec.refreshMs, build, data }).catch(() => undefined);
    }
    return data;
  })();
  inflight.set(spec.name, work);
  try {
    return await work;
  } finally {
    inflight.delete(spec.name);
  }
}

/** The background refresh: single-flight across instances by the kv lock; the lock is released only on success. */
async function refreshInBackground<T>(sql: Sql, spec: AnswerSpec<T>, clock: () => number, build: string): Promise<void> {
  try {
    await readAndStore(sql, spec, clock, build);
    await releaseLock(sql, spec.name);
  } catch {
    // The old copy and its old time stay; the lock expires and the next request after that tries again.
  }
}

/** The page function's answer: the stored copy at once when there is one, a refresh after the answer when stale. */
export async function storedAnswer<T>(spec: AnswerSpec<T>, deps: AnswerDeps = {}): Promise<T> {
  const r = await storedAnswerWithState(spec, deps);
  return r.data;
}

/** As storedAnswer, saying which path answered (for tests and the timing log). */
export async function storedAnswerWithState<T>(spec: AnswerSpec<T>, deps: AnswerDeps = {}): Promise<{ data: T; state: AnswerState; at: number | null }> {
  const clock = deps.clock ?? Date.now;
  const defer = deps.defer ?? hostDefer;
  const build = deps.build ?? BUILD_ID;
  const t0 = clock();
  const sql = await sqlOf(deps);
  const kept = await readKept<T>(sql, spec.name, spec.alsoIn);
  const now = clock();
  const done = (data: T, state: AnswerState, at: number | null) => {
    noteLatency(spec.name, clock() - t0, sql, defer);
    return { data, state, at };
  };
  const age = kept ? now - kept.at : Infinity;
  const refreshAge = kept?.refreshMs ?? spec.refreshMs;
  const startAt = spec.priced ? refreshAge * PRICED_REFRESH_AT : refreshAge;
  const serveTo = spec.priced ? refreshAge : (spec.maxServeMs ?? ANSWER_MAX_SERVE_MS);
  if (kept && age >= 0 && age < startAt && !fromOtherBuild(kept, build)) return done(kept.data, "fresh", kept.at);
  // kpm175: a page load of our own live check takes the stored copy as it is, with its own time, and starts no read (switched off by default).
  if (kept && fromOwnCheck() && goodForCheck(spec, kept, age, fromOtherBuild(kept, build)) && (await (await import("./kpm175/own.server.ts")).ownChecksOn(sql).catch(() => false))) return done(kept.data, "stale", kept.at);
  if (kept && age >= 0 && age < serveTo) {
    if (!inflight.has(spec.name) && (await takeAnswerLock(sql, spec.name, now, spec.lockMs))) defer(refreshInBackground(sql, spec, clock, build));
    return done(kept.data, "stale", kept.at);
  }
  const data = await readAndStore(sql, spec, clock, build);
  const stored = spec.keep ? spec.keep(data) : true;
  return done(data, stored ? "inline" : "unstored", stored ? now : null);
}

/**
 * The collector's warm-up of one answer: reads it when the stored copy is missing or within `earlyMs` of its refresh
 * age, under the same lock as a page's refresh. A short note for the collector's log.
 */
export async function warmAnswer<T>(spec: AnswerSpec<T>, deps: AnswerDeps & { earlyMs?: number } = {}): Promise<string> {
  const clock = deps.clock ?? Date.now;
  const sql = await sqlOf(deps);
  const kept = await readKept<T>(sql, spec.name);
  const now = clock();
  const limit = kept ? (kept.refreshMs ?? spec.refreshMs) * (spec.priced ? PRICED_REFRESH_AT : 1) - (deps.earlyMs ?? 0) : 0;
  if (kept && now - kept.at < limit && !fromOtherBuild(kept, deps.build)) return `${spec.name} fresh`;
  if (!(await takeAnswerLock(sql, spec.name, now, spec.lockMs))) return `${spec.name} being read`;
  try {
    const data = await readAndStore(sql, spec, clock, deps.build ?? BUILD_ID);
    await releaseLock(sql, spec.name);
    if (spec.keep && !spec.keep(data)) {
      const why = spec.priced ? await exchangePauseWords(clock()) : null;
      return why ? `${spec.name} empty: ${why} (old copy kept)` : `${spec.name} empty (old copy kept)`;
    }
    return `${spec.name} stored`;
  } catch {
    // The error's own words are left out: a host's "fetch failed" would mark the whole collector run as failed.
    return `${spec.name} not read (old copy kept)`;
  }
}

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/**
 * datacheck1: why a priced answer came back empty, when the reason is an exchange's pause. The collector run of 17:08Z
 * on 2026-12-22 (the Watch's run 51118664345) said "weather empty (old copy kept), economy empty (old copy kept), props
 * empty (old copy kept)" and nothing more: Kalshi had refused (the same run's crowd step: "Kalshi could not be read for:
 * Rates, Inflation, Jobs, Fuel, NBA, NFL"; props-book: "Kalshi is cooling off after a refusal"), so every Kalshi ask of
 * the three boards threw at once and each board read as empty. The note now names the pause and when it ends; "paused"
 * makes the step a step cut short (collector-budget.ts noteState), not a fault with no cause. null when no exchange is
 * paused on this server.
 */
export async function exchangePauseWords(now: number): Promise<string | null> {
  try {
    const { pausesNow, keyHost, EXCHANGE_HOST } = await import("./bets-guard.ts");
    const hosts = new Map<string, { at: number; until: number }>();
    for (const [key, p] of Object.entries(pausesNow(now))) {
      const host = keyHost(key);
      if (!EXCHANGE_HOST.test(host)) continue;
      const was = hosts.get(host);
      if (!was || p.until > was.until) hosts.set(host, p);
    }
    if (!hosts.size) return null;
    return [...hosts].map(([host, p]) => `${/kalshi/i.test(host) ? "Kalshi" : "Polymarket"} paused after a refusal at ${hhmm(p.at)} UTC, until ${hhmm(p.until)} UTC`).join("; ");
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ server times

const pending = new Map<string, LatencyHist>();
let pendingCount = 0;
let lastFlush = 0;
/** Flush the counts at most this often per server instance, or sooner when this many answers are waiting. */
export const LATENCY_FLUSH_MS = 60_000;
export const LATENCY_FLUSH_COUNT = 200;

/** Counts one answer's server time; flushes to kv after the answer when the batch is due. */
export function noteLatency(fn: string, ms: number, sql?: Sql, defer: (p: Promise<unknown>) => void = hostDefer, now = Date.now()): void {
  const day = latencyDay(now);
  const key = `${day}:${fn}`;
  pending.set(key, addDuration(pending.get(key) ?? {}, ms));
  pendingCount++;
  if (!sql) return;
  if (now - lastFlush >= LATENCY_FLUSH_MS || pendingCount >= LATENCY_FLUSH_COUNT) {
    lastFlush = now;
    defer(flushLatency(sql));
  }
}

/** The merge the flush runs: adds this batch's counts to the stored ones, key by key. */
export const LATENCY_MERGE_SQL = `insert into kv (key, value, at) values ($1, $2::jsonb, now())
  on conflict (key) do update set value = (
    select coalesce(jsonb_object_agg(k, coalesce((kv.value->>k)::float8, 0) + coalesce((excluded.value->>k)::float8, 0)), '{}'::jsonb)
    from (select jsonb_object_keys(kv.value) as k union select jsonb_object_keys(excluded.value) as k) keys
  ), at = now()`;

/** Writes the waiting counts (one row per function and day). Counts that fail to write are dropped: it is a sample. */
export async function flushLatency(sql: Sql): Promise<number> {
  const batch = [...pending];
  pending.clear();
  pendingCount = 0;
  let written = 0;
  for (const [key, hist] of batch) {
    try {
      await sql.query(LATENCY_MERGE_SQL, [LATENCY_KEY_PREFIX + key, JSON.stringify(hist)]);
      written++;
    } catch {
      /* dropped */
    }
  }
  return written;
}

/** Stored counts of the given UTC days, one entry per function and day. */
export async function readLatency(sql: Sql, days: readonly string[]): Promise<Array<{ fn: string; day: string; hist: LatencyHist }>> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${LATENCY_KEY_PREFIX + "%"}`;
  const want = new Set(days);
  const out: Array<{ fn: string; day: string; hist: LatencyHist }> = [];
  for (const r of rows) {
    const rest = r.key.slice(LATENCY_KEY_PREFIX.length);
    const day = rest.slice(0, 10);
    if (!want.has(day) || rest[10] !== ":") continue;
    out.push({ fn: rest.slice(11), day, hist: asJson<LatencyHist>(r.value) ?? {} });
  }
  return out;
}

/** Drops counts older than a week (the collector's warm step calls it). */
export async function pruneLatency(sql: Sql): Promise<void> {
  await sql`delete from kv where key like ${LATENCY_KEY_PREFIX + "%"} and at < now() - interval '8 days'`.catch(() => undefined);
}

/** For tests: forget the waiting counts and the in-process reads. */
export function resetStoredAnswers(): void {
  pending.clear();
  pendingCount = 0;
  lastFlush = 0;
  inflight.clear();
}
