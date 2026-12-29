// One shared loader for the free outside feeds added on 2026-12-05 (crypto derivatives, the Bitcoin network, ETF
// flows, Polymarket history, AI attention, health signals and the free-key sources). Each feed is kept in the site's
// `kv` table under its own key, so a page view reads the store and asks the outside host only when the kept copy is
// older than the feed's refresh interval.
//
// Rules every feed keeps:
//  - every request carries the plain "PulseDesk/1.0 (personal research)" User-Agent and its own timeout, and the
//    whole read has a time budget; a read that runs over is treated as failed;
//  - a host that answers 403, 418, 429 or 451 is not asked again for a day (the pause is kept in kv). The site never
//    retries a refusing host, never switches client or host to get around it;
//  - every request goes through polite-fetch.ts (2026-12-08): one at a time per host, one retry after a network error
//    or a 5xx when the budget allows, never after a refusal or a challenge page; conditional where a feed says so;
//  - a failed read keeps the last figures read and says so, and is not tried again for 15 minutes;
//  - each kept copy records its refresh time ("every") and any failed or empty reads, for the feed check
//    (feed-cadence.ts: late = past twice the refresh time);
//  - a feed that is switched off (no key set, or a host known to refuse) makes no request and no database read.
// Nothing here is a forecast. Every feed is shown as context only and is not used in any score.

import { readEveryMs } from "./read-clock.ts";
import { expectedCadenceMs, ruleFor } from "./feed-classes.ts";
import { gateHolds, oldPauseLapsed, storedHold } from "./ingest/stored-pauses.ts";
import { olderParser, parserVersion } from "./parser-versions.ts";
import { rereadDue } from "./parser-reread.server.ts";
import { politeRequest, REFUSAL_STATUSES, type Validators } from "./polite-fetch.ts";
import { noteCache } from "./net-meter.ts";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * jobs1 (2026-12-20): how early the collector's warm step reads a key: a quarter of its refresh time, at most 10
 * minutes. The warm step runs once per collector run (every 30 minutes, a few minutes either way), so a key exactly
 * one refresh old was usually a few seconds short of stale and waited a whole run more (the half-hourly Fed path read
 * every 60 minutes). Both halves use it: dueJobs (feed-warm.server.ts) calls the key due, and loadFeed, inside
 * warmEarly(), treats the kept copy as stale that much sooner. A page view never reads early.
 */
export const warmEarlyMs = (everyMs: number): number => Math.min(everyMs / 4, 10 * 60_000);
const early = new AsyncLocalStorage<true>();
/** Runs a warm job with loadFeed's freshness margin (the warm step only; carried by AsyncLocalStorage, so no page view sees it). */
export const warmEarly = <R>(fn: () => R): R => early.run(true, fn);

/** The request tally's label for the kept feeds' hit rate (net-meter.ts): a page answered from kv is a hit. */
export const KEPT_FEEDS_LABEL = "(kept feeds, kv)";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FEED_UA = "PulseDesk/1.0 (personal research)";
export const REFUSED_STATUS: ReadonlySet<number> = REFUSAL_STATUSES;
const DAY = 86400_000;

/** A host turned a request down. The loader pauses the feed for a day. */
export class FeedRefused extends Error {
  status: number;
  host: string;
  /** The host's Retry-After in ms, when it sent one (feeds round 3). */
  retryAfterMs: number | null;
  constructor(status: number, host: string, retryAfterMs: number | null = null) {
    super(`refused ${status}`);
    this.status = status;
    this.host = host;
    this.retryAfterMs = retryAfterMs;
  }
}

export type GetInit = {
  method?: "GET" | "POST";
  body?: string;
  headers?: Record<string, string>;
  /** "json" (default) parses the answer; "text" returns it as a string; "bytes" as a Uint8Array (a zip file). */
  as?: "json" | "text" | "bytes";
  /** Per-request timeout in ms (default: the feed's). */
  timeoutMs?: number;
};
/** Fetches one URL: the parsed answer on 200, null on any other answer or error; throws FeedRefused on a refusal. */
export type Getter = (url: string, init?: GetInit) => Promise<unknown | null>;

export type FeedView<T> = {
  source: string;
  data: T | null;
  /** When the figures shown were read (ISO), null when nothing has been read yet. */
  readAt: string | null;
  /** A plain-English note about the read (a pause, a failure, the last figures being kept). */
  note: string | null;
  /** Set when the feed is switched off; says how to switch it on. No request was made. */
  off: string | null;
  /**
   * commodities4: while the source is refusing, when its run of refusals began (ISO): the first refusal kept since the
   * last good read (a copy paused before this field existed starts at its pause). Absent while it answers.
   */
  refusedSince?: string | null;
  /**
   * How often a reader should expect these figures to be re-read (ms): a collector-warmed feed's warmed cadence, else
   * the reader's own refresh time. The page's as-of line turns amber past one and red past three (fresh1).
   */
  everyMs?: number;
  /** e2e14: an older version of the parser made this copy and it may be read again now (a store-only read says so). */
  reread?: true;
};

export type FeedDeps = {
  sql?: Sql;
  fetch?: typeof fetch;
  now?: number;
  /** Read the kept copy only, never the source (a page view of a feed the collector keeps warm). */
  storeOnly?: boolean;
};

export type FeedSpec<T> = {
  key: string;
  source: string;
  refreshMs: number;
  budgetMs?: number;
  timeoutMs?: number;
  /** When set, the feed is switched off and this text says how to switch it on. */
  off?: string | null;
  /**
   * The read makes ONE GET whose answer decides the whole feed, and its host honours ETag or Last-Modified: the
   * request is made conditional on the kept copy, and a 304 keeps the copy as current without a download.
   */
  conditional?: boolean;
  read: (get: Getter) => Promise<T | null>;
};

/**
 * What a feed keeps in kv. `every` is its refresh time (its expected cadence, read by the feed check in
 * feed-cadence.ts); `triedAt`/`failures` mark reads that failed since the last good one; `emptyReads` counts good
 * reads in a row that held nothing; `validators` are kept only for conditional feeds.
 */
type Store<T> = { at?: number; data?: T | null; pausedAt?: number; /** weak47: the pause was made under today's rule (stored-pauses.ts oldPauseLapsed). */ own?: boolean; refusedSince?: number; status?: number; every?: number; triedAt?: number; failures?: number; emptyReads?: number; validators?: ValidatorBook; /** The version of the parser that made `data` (parser-versions.ts); none = 1. */ pv?: number };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** A conditional request found the kept copy still current (304). loadFeed keeps the copy and moves its read time. */
export class FeedNotModified extends Error {
  constructor() {
    super("not modified");
  }
}

/** The plain global fetch, one function for the whole server instance, so every feed shares its hosts' turns and holds. */
const GLOBAL_FETCH: typeof fetch = (...a: Parameters<typeof fetch>) => fetch(...a);

/** Kept per URL for conditional requests (spec.conditional). */
export type ValidatorBook = Record<string, Validators>;

/**
 * A Getter over a fetch function, with the house headers, a timeout and the refusal rule. Every request goes through
 * politeRequest (polite-fetch.ts): one at a time per host, one retry after a network error or a 5xx when time allows,
 * never a retry after a refusal or a challenge. With `book`, GETs are conditional on the validators kept for their URL.
 */
export function makeGetter(fetchImpl: typeof fetch, defaultTimeout: number, deadline: number, clock: () => number = Date.now, book?: ValidatorBook): Getter {
  return async (url, init = {}) => {
    if (deadline - clock() <= 0) return null;
    const method = init.method ?? "GET";
    const conditional = book && method === "GET";
    const out = await politeRequest(
      fetchImpl as never,
      url,
      {
        method,
        body: init.body,
        headers: { "User-Agent": FEED_UA, Accept: init.as === "text" ? "text/csv, text/plain, */*" : init.as === "bytes" ? "application/zip, */*" : "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
        timeoutMs: init.timeoutMs ?? defaultTimeout,
        deadline,
        validators: conditional ? book[url] ?? null : null,
      },
      async (res) => (init.as === "text" ? await res.text() : init.as === "bytes" ? new Uint8Array(await res.arrayBuffer()) : ((await res.json()) as unknown)),
      { clock, shareHolds: fetchImpl === GLOBAL_FETCH },
    );
    if (out.kind === "refused") throw new FeedRefused(out.status, out.host, out.retryAfterMs ?? null);
    if (out.kind === "not-modified") throw new FeedNotModified();
    if (out.kind !== "ok") return null;
    if (conditional && (out.validators.etag || out.validators.lastModified)) book[url] = { etag: out.validators.etag ?? null, lastModified: out.validators.lastModified ?? null };
    return out.value;
  };
}

/** After a failed read, the source is not asked again for this long (or its refresh time, if shorter). */
export const FAILED_RETRY_MS = 15 * 60_000;

/**
 * Whether a read came back with nothing in it: an empty list, or an object whose every field is null or an empty
 * list/object. Such a read is still stored (an empty alert list is a real answer), but counted, so a feed that keeps
 * answering with nothing is listed by the feed check (feed-cadence.ts) instead of looking healthy.
 */
export function isEmptyRead(data: unknown): boolean {
  if (data == null) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === "object") {
    const values = Object.values(data as Record<string, unknown>);
    return values.length === 0 || values.every((v) => v == null || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0));
  }
  return false;
}

/** The cadence a page should expect for a feed: the warmed cadence when the collector keeps it warm, else its own. */
export function expectedEveryMs(key: string, refreshMs: number): number {
  return expectedCadenceMs(key) ?? refreshMs;
}

/** Read one feed through the kv store: kept copy when fresh, a new read when stale, a day's pause after a refusal. */
export async function loadFeed<T>(spec: FeedSpec<T>, deps: FeedDeps = {}): Promise<FeedView<T>> {
  const base: FeedView<T> = { source: spec.source, data: null, readAt: null, note: null, off: null, everyMs: expectedEveryMs(spec.key, spec.refreshMs) };
  if (spec.off) return { ...base, off: spec.off };
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const fetchImpl = deps.fetch ?? GLOBAL_FETCH;
  let store: Store<T> = {};
  // fresh1 (2026-12-21): whether the kept copy was read. When the kv read itself failed, a failed or refused read must
  // not be saved over the row: the save would hold no data and no read time, so a kept copy (still in the store) would be
  // replaced by an empty one and its feed read "never read" (late) until the next good read.
  let storeRead = true;
  try {
    const [got] = await sql<{ value: unknown }>`select value from kv where key = ${spec.key}`;
    if (got) store = asJson<Store<T>>(got.value) ?? {};
  } catch {
    store = {};
    storeRead = false;
  }
  const refusedAt = () => store.refusedSince ?? store.pausedAt;
  const view = (note: string | null): FeedView<T> => {
    const since = refusedAt();
    return { ...base, data: store.data ?? null, readAt: store.at ? new Date(store.at).toISOString() : null, note, ...(since != null ? { refusedSince: new Date(since).toISOString() } : {}) };
  };
  const save = async () => {
    if (!storeRead && store.data == null) return;
    store.every = spec.refreshMs;
    await sql`insert into kv (key, value, at) values (${spec.key}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  };
  // weak47: for the short-wait hosts the one gate keeps the wait, for every reader alike; no day of this feed's own.
  if (!deps.fetch && store.pausedAt != null && oldPauseLapsed(ruleFor(spec.key)?.hosts ?? [], store)) {
    store.refusedSince = refusedAt();
    store.pausedAt = undefined;
  }
  if (store.pausedAt != null && now - store.pausedAt < DAY) {
    return view(`${spec.source} turned a request down (answer ${store.status ?? "refused"}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`);
  }
  // sources3: inside a release window or while its market trades, a feed is read sooner than its own refresh time
  // (read-clock.ts); the kept copy's "every" and the freshness judgement stay on its own refresh time.
  // jobs1 6a: inside warmEarly() (the collector's warm step) a kept copy also counts as stale warmEarlyMs sooner, so a key
  // dueJobs calls due is really read; page views never read early.
  const readMs = readEveryMs(spec.key, spec.refreshMs, now);
  // e2e14: a copy an older version of its parser made is due early (parser-reread.server.ts says when).
  const reread = store.data != null && rereadDue(spec.key, store, now);
  const fresh = !reread && store.at != null && store.data != null && now - store.at < readMs - (early.getStore() && !deps.storeOnly ? warmEarlyMs(readMs) : 0);
  // A page view of a collector-warmed feed reads the store only (FINRA's weekly reader, 2026-12-08): no request.
  if (deps.storeOnly) {
    if (store.data == null) return view(`${spec.source}'s figures have not been read yet; the site's collector reads them on its own schedule.`);
    if (!fresh && store.at != null && now - store.at > 2 * spec.refreshMs) return view(`${spec.source} was last read ${new Date(store.at).toISOString().slice(0, 16).replace("T", " ")} UTC, later than planned; the figures below are those.`);
    return reread ? { ...view(null), reread } : view(null);
  }
  noteCache(KEPT_FEEDS_LABEL, fresh);
  if (fresh) return view(null);
  // A read that failed a moment ago is not tried again on every page view.
  const retryMs = Math.min(FAILED_RETRY_MS, readMs);
  if (store.triedAt != null && now - store.triedAt < retryMs) {
    return view(store.data ? `${spec.source} could not be read a moment ago; the figures below are the last ones read.` : `${spec.source} could not be read a moment ago; it is tried again shortly.`);
  }
  // weak47: every host of the feed is in a stored pause: say so, ask nothing, and do not count it as a failed read.
  const hosts = deps.fetch ? [] : (ruleFor(spec.key)?.hosts ?? []);
  const held = hosts.map((h) => storedHold(h));
  if (hosts.length && held.every((h) => h != null)) return view(`Not asked: ${hosts.join(", ")} paused after a refusal (${held[0]}).${store.data ? " The figures below are the last ones read." : ""}`);
  const budget = spec.budgetMs ?? 9000;
  const started = Date.now();
  // e2e14: "not modified" would keep what an older parser read, for as long as the source does not change: ask in full.
  const book: ValidatorBook | undefined = spec.conditional && store.data != null && !olderParser(spec.key, store) ? { ...(store.validators ?? {}) } : spec.conditional ? {} : undefined;
  const get = makeGetter(fetchImpl, spec.timeoutMs ?? 8000, started + budget, Date.now, book);
  let data: T | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const overrun = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), budget + 250);
    });
    data = await Promise.race([spec.read(get), overrun]);
  } catch (e) {
    if (e instanceof FeedRefused) {
      // The run of refusals keeps its first time (a good read replaces the whole store, which ends the run).
      store.refusedSince = Math.min(refusedAt() ?? now, now);
      store.status = e.status;
      if (!deps.fetch && gateHolds(e.host, e.status)) {
        await save();
        return view(`${spec.source} turned a request down just now (answer ${e.status}); it is asked again after a short wait.${store.data ? " The figures below are the last ones read." : ""}`);
      }
      store.pausedAt = now;
      store.own = true;
      await save();
      return view(`${spec.source} turned a request down just now (answer ${e.status}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`);
    }
    if (e instanceof FeedNotModified && store.data != null) {
      // The host says nothing changed since the kept copy: it is current as of now.
      store.at = now;
      store.triedAt = undefined;
      store.failures = 0;
      await save();
      return view(null);
    }
    data = null;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (data == null) {
    store.triedAt = now;
    store.failures = (store.failures ?? 0) + 1;
    await save();
    return view(store.data ? `${spec.source} could not be read just now; the figures below are the last ones read.` : `${spec.source} could not be read just now.`);
  }
  store = { at: now, pv: parserVersion(spec.key), data, emptyReads: isEmptyRead(data) ? (store.emptyReads ?? 0) + 1 : 0, ...(book && Object.keys(book).length ? { validators: book } : {}) };
  await save();
  return view(null);
}

/** The text a switched-off free-key feed shows. */
export const keyOffText = (vars: string[], signup: string) => `Set ${vars.join(" and ")} in Vercel to switch this on (free sign-up at ${signup}).`;

/** A feed promise that never throws: a failure becomes an empty view with a note. */
export const safeFeed = <T,>(p: Promise<FeedView<T>>, source: string): Promise<FeedView<T>> =>
  p.catch(() => ({ source, data: null, readAt: null, note: `${source} could not be read just now.`, off: null }));
