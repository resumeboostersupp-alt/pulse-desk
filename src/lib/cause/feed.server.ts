// cause1: the one way this program asks the news feed (data.alpaca.markets/v1beta1/news) for past stories, for the dry probe
// and the back-fill. One request at a time, 2 seconds apart (30 a minute; the plan's page says 200 for the whole key), and a
// run ends when the feed says that less than half of the minute's allowance is left, so the site's live readers on the same
// key always have room. A 401, 403 or 429 stops both for six hours, is written down, and the live readers' own pauses are
// set too, by their own rule; no other address, client or key is tried. The key is never logged, stored or returned.
import type { Sql } from "../db.ts";
import { SEARCH_HOLD_KEY } from "../bet-media/search.server.ts";
import { ALPACA_HOST, alpacaKeys, type AlpacaKeys } from "../outside/alpaca.ts";
import { ensureEnvAliases } from "../outside/env-alias.ts";

export const PACE_MS = 2_000, STOP_MS = 6 * 3_600_000, LEAST_LEFT = 100, PAGE = 50;
export const HOLD_KEY = "cause-news-hold", OPTIONS_PAUSE_KEY = "options-alpaca-pause";
export type Deps = { fetch?: typeof fetch; keys?: AlpacaKeys | null; now?: () => number; wait?: (ms: number) => Promise<void> };
export type Ask = { start: string; end: string; symbols?: readonly string[]; token?: string | null; sort?: "asc" | "desc" };
export type Answer = { status: number | null; body: unknown; left: number | null; limit: number | null; bytes: number };
type Hold = { status: number; at: string; until: string };

const kv = async <T>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return (typeof r?.value === "string" ? JSON.parse(r.value) : (r?.value ?? null)) as T | null;
};
const put = (sql: Sql, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
export { kv as readKv, put as writeKv };

export const keysOf = (deps: Deps): AlpacaKeys | null => { if (deps.keys !== undefined) return deps.keys; ensureEnvAliases(); return alpacaKeys(); };

/** Why nothing may be asked now, or null. The live readers' pauses count here too: it is one key. */
export async function heldNow(sql: Sql, now: number): Promise<string | null> {
  const own = await kv<Hold>(sql, HOLD_KEY), live = (await kv<Record<string, { until?: string; status?: number | null }>>(sql, SEARCH_HOLD_KEY))?.alpaca, opt = await kv<Hold>(sql, OPTIONS_PAUSE_KEY);
  for (const [who, h] of [["this reader", own], ["the live news reader", live], ["the option reader", opt]] as const) if (h?.until && Date.parse(h.until) > now) return `${who} was refused (${h.status ?? "?"}); nothing is asked until ${h.until.slice(0, 16)}Z`;
  return null;
}
/** A refusal, written down before anything else happens. The live readers wait too: an hour after a 429, six after a 401 or 403 (their own rule). */
export async function noteRefusal(sql: Sql, status: number, now: number): Promise<void> {
  const at = new Date(now).toISOString(), theirs = new Date(now + (status === 429 ? 1 : 6) * 3_600_000).toISOString();
  await put(sql, HOLD_KEY, { status, at, until: new Date(now + STOP_MS).toISOString() } satisfies Hold);
  const live = (await kv<Record<string, Record<string, unknown>>>(sql, SEARCH_HOLD_KEY))?.alpaca ?? {};
  // that row holds other readers' pauses too: only this one is laid over it
  await sql`insert into kv (key, value, at) values (${SEARCH_HOLD_KEY}, ${JSON.stringify({ alpaca: { ...live, status, until: theirs } })}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
  // a 403 is about the news alone; a 401 or 429 is about the key
  if (status !== 403) await put(sql, OPTIONS_PAUSE_KEY, { status, at, until: theirs } satisfies Hold);
}
export const refused = (s: number | null): s is 401 | 403 | 429 => s === 401 || s === 403 || s === 429;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Asks one page at a time, never two within PACE_MS. */
export function asker(keys: AlpacaKeys, deps: Deps) {
  const now = deps.now ?? Date.now, wait = deps.wait ?? sleep;
  let last = -Infinity, asked = 0;
  return {
    count: () => asked,
    /** One page of stories, oldest change first. */
    ask(q: Ask): Promise<Answer> {
      const p = new URLSearchParams({ start: q.start, end: q.end, sort: q.sort ?? "asc", limit: String(PAGE), include_content: "false" });
      if (q.symbols?.length) p.set("symbols", q.symbols.join(","));
      if (q.token) p.set("page_token", q.token);
      return this.get(`/v1beta1/news?${p}`);
    },
    async get(path: string): Promise<Answer> {
      const w = last + PACE_MS - now();
      if (w > 0) await wait(w);
      last = now(); asked++;
      try {
        const res = await (deps.fetch ?? fetch)(`https://${ALPACA_HOST}${path}`, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
        const head = (n: string) => { const v = res.headers.get(n), x = Number(v); return v != null && v !== "" && Number.isFinite(x) ? x : null; }, limits = { left: head("x-ratelimit-remaining"), limit: head("x-ratelimit-limit") };
        if (res.status !== 200) { await res.body?.cancel().catch(() => undefined); return { status: res.status, body: null, bytes: 0, ...limits }; }
        const text = await res.text();
        let body: unknown = null; try { body = JSON.parse(text); } catch { /* not the documented answer */ }
        return { status: 200, body, bytes: text.length, ...limits };
      } catch { return { status: null, body: null, left: null, limit: null, bytes: 0 }; }
    },
  };
}

const LEASE_KEY = "cause-news-lease", LEASE_MS = 5 * 60_000;
/** One reader at a time: null when another run holds the turn. A run that died gives its turn up after five minutes. */
export async function withLease<T>(sql: Sql, now: number, work: () => Promise<T>): Promise<T | null> {
  const v = JSON.stringify({ until: now + LEASE_MS });
  const got = await sql`insert into kv (key, value, at) values (${LEASE_KEY}, ${v}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at where coalesce((kv.value->>'until')::float8, 0) < ${now} returning key`;
  if (!got.length) return null;
  try { return await work(); } finally { await put(sql, LEASE_KEY, { until: 0 }).catch(() => undefined); }
}
