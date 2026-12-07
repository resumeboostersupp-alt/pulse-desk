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
//  - a failed read keeps the last figures read and says so;
//  - a feed that is switched off (no key set, or a host known to refuse) makes no request and no database read.
// Nothing here is a forecast. Every feed is shown as context only and is not used in any score.

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FEED_UA = "PulseDesk/1.0 (personal research)";
export const REFUSED_STATUS = new Set([403, 418, 429, 451]);
const DAY = 86400_000;

/** A host turned a request down. The loader pauses the feed for a day. */
export class FeedRefused extends Error {
  status: number;
  host: string;
  constructor(status: number, host: string) {
    super(`refused ${status}`);
    this.status = status;
    this.host = host;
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
};

export type FeedDeps = {
  sql?: Sql;
  fetch?: typeof fetch;
  now?: number;
};

export type FeedSpec<T> = {
  key: string;
  source: string;
  refreshMs: number;
  budgetMs?: number;
  timeoutMs?: number;
  /** When set, the feed is switched off and this text says how to switch it on. */
  off?: string | null;
  read: (get: Getter) => Promise<T | null>;
};

type Store<T> = { at?: number; data?: T | null; pausedAt?: number; status?: number };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** A Getter over a fetch function, with the house headers, a timeout and the refusal rule. */
export function makeGetter(fetchImpl: typeof fetch, defaultTimeout: number, deadline: number, clock: () => number = Date.now): Getter {
  return async (url, init = {}) => {
    const left = deadline - clock();
    if (left <= 0) return null;
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: init.method ?? "GET",
        body: init.body,
        headers: { "User-Agent": FEED_UA, Accept: init.as === "text" ? "text/csv, text/plain, */*" : init.as === "bytes" ? "application/zip, */*" : "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(Math.max(500, Math.min(init.timeoutMs ?? defaultTimeout, left))),
      });
    } catch {
      return null;
    }
    if (REFUSED_STATUS.has(res.status)) {
      let host = "";
      try {
        host = new URL(url).host;
      } catch {
        /* keep empty */
      }
      throw new FeedRefused(res.status, host);
    }
    if (res.status !== 200) return null;
    try {
      return init.as === "text" ? await res.text() : init.as === "bytes" ? new Uint8Array(await res.arrayBuffer()) : ((await res.json()) as unknown);
    } catch {
      return null;
    }
  };
}

/** Read one feed through the kv store: kept copy when fresh, a new read when stale, a day's pause after a refusal. */
export async function loadFeed<T>(spec: FeedSpec<T>, deps: FeedDeps = {}): Promise<FeedView<T>> {
  const base: FeedView<T> = { source: spec.source, data: null, readAt: null, note: null, off: null };
  if (spec.off) return { ...base, off: spec.off };
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let store: Store<T> = {};
  try {
    const [got] = await sql<{ value: unknown }>`select value from kv where key = ${spec.key}`;
    if (got) store = asJson<Store<T>>(got.value) ?? {};
  } catch {
    store = {};
  }
  const view = (note: string | null): FeedView<T> => ({ ...base, data: store.data ?? null, readAt: store.at ? new Date(store.at).toISOString() : null, note });
  const save = async () => {
    await sql`insert into kv (key, value, at) values (${spec.key}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  };
  if (store.pausedAt != null && now - store.pausedAt < DAY) {
    return view(`${spec.source} turned a request down (answer ${store.status ?? "refused"}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`);
  }
  if (store.at != null && store.data != null && now - store.at < spec.refreshMs) return view(null);
  const budget = spec.budgetMs ?? 9000;
  const started = Date.now();
  const get = makeGetter(fetchImpl, spec.timeoutMs ?? 8000, started + budget);
  let data: T | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const overrun = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), budget + 250);
    });
    data = await Promise.race([spec.read(get), overrun]);
  } catch (e) {
    if (e instanceof FeedRefused) {
      store.pausedAt = now;
      store.status = e.status;
      await save();
      return view(`${spec.source} turned a request down just now (answer ${e.status}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`);
    }
    data = null;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (data == null) return view(store.data ? `${spec.source} could not be read just now; the figures below are the last ones read.` : `${spec.source} could not be read just now.`);
  store = { at: now, data };
  await save();
  return view(null);
}

/** The text a switched-off free-key feed shows. */
export const keyOffText = (vars: string[], signup: string) => `Set ${vars.join(" and ")} in Vercel to switch this on (free sign-up at ${signup}).`;

/** A feed promise that never throws: a failure becomes an empty view with a note. */
export const safeFeed = <T,>(p: Promise<FeedView<T>>, source: string): Promise<FeedView<T>> =>
  p.catch(() => ({ source, data: null, readAt: null, note: `${source} could not be read just now.`, off: null }));
