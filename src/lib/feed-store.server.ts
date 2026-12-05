// The shared way the free context feeds (weather-live, hazards, rates-extra, activity-index) are read and kept.
//
//   1. Each feed is split into sections. The last good answer of a section is kept in kv under `<prefix>:<section>`
//      with the time it was read, so fresh server instances do not ask the source again.
//   2. A kept answer younger than the section's refresh time is shown as it is; the source is not contacted.
//   3. Otherwise the source is asked once, within a time budget, with a timeout on every request. A good answer
//      replaces the kept one. A failed or slow read shows the kept answer with its read time, and the section is not
//      asked again for a while (RETRY_MS, or its refresh time if shorter).
//   4. A host that answers 403, 418, 429 or 451 is not asked again for a day: `<prefix>:pause:<host>` holds when the
//      pause began. A section may only fetch from its own host: a refusing host is never worked around by asking a
//      different host or by changing how the request is made.
//
// Every figure from these feeds is context only: none is used in any score or pick on the site.

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

export const USER_AGENT = "PulseDesk/1.0 (personal research)";
export const REFUSAL_STATUSES: ReadonlySet<number> = new Set([403, 418, 429, 451]);
export const PAUSE_MS = 24 * 3600_000;
export const RETRY_MS = 30 * 60_000;
export const REQUEST_TIMEOUT_MS = 9000;
const STORE_VERSION = 1;

/** A host turned a request down (403, 418, 429 or 451). The feed stops asking it for a day. */
export class HostRefused extends Error {
  host: string;
  status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

/** The one way a section reads: only from its own host, with a timeout, a plain User-Agent and refusal detection. */
export type Getter = {
  text: (url: string, accept?: string) => Promise<string>;
  json: (url: string, accept?: string) => Promise<unknown>;
  bytes: (url: string, accept?: string) => Promise<Uint8Array>;
};

export function makeGetter(host: string, fetcher: FetchLike, timeoutMs = REQUEST_TIMEOUT_MS): Getter {
  const raw = async (url: string, accept: string): Promise<Response> => {
    if (new URL(url).host !== host) throw new Error(`a ${host} section may not read ${new URL(url).host}`);
    const res = await fetcher(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(timeoutMs) });
    if (REFUSAL_STATUSES.has(res.status)) throw new HostRefused(host, res.status);
    if (res.status !== 200) throw new Error(`${host} answered ${res.status}`);
    return res;
  };
  return {
    text: async (url, accept = "text/plain, text/csv, */*") => (await raw(url, accept)).text(),
    json: async (url, accept = "application/json") => (await raw(url, accept)).json(),
    bytes: async (url, accept = "*/*") => new Uint8Array(await (await raw(url, accept)).arrayBuffer()),
  };
}

export type Section<T> = {
  id: string;
  host: string;
  /** How old a kept answer may be before the source is asked again. */
  freshMs: number;
  /** One read of the section. Null (or a throw) is a failed read; a HostRefused pauses the host. */
  read: (get: Getter, now: number) => Promise<T | null>;
};

export type SectionState<T> = {
  data: T | null;
  /** When the data shown was read (ISO), or null when nothing was ever read. */
  readAt: string | null;
  /** A plain sentence when the data shown is not a fresh read, else null. */
  note: string | null;
};

type Kept = { v: number; at: number; data: unknown; triedAt?: number };

export type FeedDeps = { sql?: Sql; fetch?: FetchLike; budgetMs?: number; clock?: () => number; timeoutMs?: number };

const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const shortDate = (ms: number) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

/**
 * Every section of one feed: kept answers where fresh, new reads where due, all within the budget. Never throws
 * for a source's failure; a database failure is left to the caller (the server function turns it into null).
 */
export async function runSections<S extends Record<string, Section<unknown>>>(
  prefix: string,
  sections: S,
  now: number,
  deps: FeedDeps = {},
): Promise<{ [K in keyof S]: SectionState<S[K] extends Section<infer T> ? T : never> }> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const fetcher: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init));
  const clock = deps.clock ?? (() => Date.now());
  const budget = deps.budgetMs ?? 12_000;
  const started = clock();
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${prefix + ":%"}`;
  const store = new Map(rows.map((r) => [r.key, asJson(r.value)]));
  const writes: Array<[string, unknown]> = [];
  const pausedAt = (host: string): number | null => {
    const p = store.get(`${prefix}:pause:${host}`) as { at?: number } | null | undefined;
    return p && typeof p.at === "number" && now - p.at < PAUSE_MS ? p.at : null;
  };
  const newlyPaused = new Set<string>();
  const out: Record<string, SectionState<unknown>> = {};

  await Promise.all(
    Object.entries(sections).map(async ([name, s]) => {
      const key = `${prefix}:${s.id}`;
      const keptRaw = store.get(key) as Kept | null | undefined;
      const kept = keptRaw && keptRaw.v === STORE_VERSION && typeof keptRaw.at === "number" ? keptRaw : null;
      const show = (note: string | null): SectionState<unknown> => ({ data: kept ? kept.data : null, readAt: kept ? new Date(kept.at).toISOString() : null, note });
      const old = kept ? ` Showing the figures read ${shortDate(kept.at)}.` : "";
      if (kept && now - kept.at < s.freshMs) {
        out[name] = show(null);
        return;
      }
      if (pausedAt(s.host) != null || newlyPaused.has(s.host)) {
        out[name] = show(`${s.host} turned a request down, so it is not being asked again for a day.${old}`);
        return;
      }
      const retry = Math.min(RETRY_MS, s.freshMs);
      if (kept?.triedAt != null && now - kept.triedAt < retry) {
        out[name] = show(`The last try to read ${s.host} failed; it is tried again shortly.${old}`);
        return;
      }
      if (keptRaw && !kept && typeof keptRaw.triedAt === "number" && now - keptRaw.triedAt < retry) {
        out[name] = show(`The last try to read ${s.host} failed; it is tried again shortly.`);
        return;
      }
      const left = budget - (clock() - started);
      if (left <= 0) {
        out[name] = show(`Not read this time (out of time).${old}`);
        return;
      }
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        const data = await Promise.race([
          s.read(makeGetter(s.host, fetcher, deps.timeoutMs), now),
          new Promise<"slow">((resolve) => {
            timer = setTimeout(() => resolve("slow"), left);
          }),
        ]);
        if (data === "slow") {
          out[name] = show(`${s.host} was slow to answer.${old}`);
          return;
        }
        if (data == null) throw new Error("nothing readable");
        const value: Kept = { v: STORE_VERSION, at: now, data };
        writes.push([key, value]);
        out[name] = { data, readAt: new Date(now).toISOString(), note: null };
      } catch (e) {
        if (e instanceof HostRefused) {
          newlyPaused.add(e.host);
          writes.push([`${prefix}:pause:${e.host}`, { at: now, status: e.status }]);
          out[name] = show(`${e.host} turned a request down just now (${e.status}), so it is not being asked again for a day.${old}`);
        } else {
          writes.push([key, kept ? { ...kept, triedAt: now } : { v: 0, at: 0, data: null, triedAt: now }]);
          out[name] = show(`${s.host} could not be read just now.${old}`);
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }),
  );
  for (const [key, value] of writes) {
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  }
  return out as never;
}
