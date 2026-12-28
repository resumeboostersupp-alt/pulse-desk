// src21 (2026-12-28): the two replacement feeds, BEA from FRED (bea-fred.ts) and Canada's policy rate from the BIS
// (canada.ts), and the switch of the Federal Register items (fr-news.ts). Each is off until its dry read
// (/api/jobs?mode=src21-dry&feed=...&dry=1, stores nothing) is clean and mode=src21-on&feed=... is called.
//
//   feed:bea-fred     api.stlouisfed.org  12 requests every 12 hours, with the owner's existing FRED key
//   feed:bis-canada   stats.bis.org        1 request every 12 hours, no key
//
// Only the collector's warm step asks the hosts; pages and question readers read the kept copies here. A refusal pauses
// the feed for a day (feed-cache.server.ts); no other host is asked in its place. No key is logged, stored or returned.
import { FeedRefused, keyOffText, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView, type Getter } from "../feed-cache.server.ts";
import { readSecret } from "../outside/keyed-sources.ts";
import type { BankData } from "../outside/central-banks.ts";
import type { Sql } from "../db.ts";
import { BEA_FRED_KEY, BEA_FRED_SOURCE, beaMoments, readBeaFred, type BeaKept } from "./bea-fred.ts";
import { CANADA_KEY, CANADA_SOURCE, canadaBank, canadaUrl, parseCanada, type CanadaKept } from "./canada.ts";

const HOUR = 3600_000;
export const EVERY_MS = 12 * HOUR;
export const FEEDS = ["bea", "canada", "news"] as const;
export type Src21Feed = (typeof FEEDS)[number];
export const modeKey = (feed: Src21Feed) => `src21-${feed}-mode`;
const KEY: Record<"bea" | "canada", string> = { bea: BEA_FRED_KEY, canada: CANADA_KEY };
export const offText = (feed: Src21Feed) => `off until its dry read is clean and mode=src21-on&feed=${feed} is called`;

export type S21Deps = FeedDeps & { env?: Record<string, string | undefined> };
const sqlOf = async (deps: FeedDeps): Promise<Sql> => (deps.sql ?? (await (await import("../db.ts")).getSql())) as Sql;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};
async function kv(sql: Sql, key: string): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return obj(row?.value ?? null);
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export const isOn = async (sql: Sql, feed: Src21Feed): Promise<boolean> => (await kv(sql, modeKey(feed)))?.on === true;
export async function setSrc21(sql: Sql, feed: Src21Feed, on: boolean, now: number = Date.now()) {
  await put(sql, modeKey(feed), { on, at: new Date(now).toISOString() });
  return { ok: true, feed, on, key: modeKey(feed) };
}

// ------------------------------------------------------------------ the two reads

const fredKey = (deps: S21Deps) => readSecret("FRED_API_KEY", deps.env);
const askFred = (get: Getter, key: string) => (url: string) => get(`${url}&api_key=${encodeURIComponent(key)}`);

export async function loadBeaFred(deps: S21Deps = {}): Promise<FeedView<BeaKept>> {
  const key = fredKey(deps);
  return loadFeed<BeaKept>({
    key: "feed:bea-fred", source: BEA_FRED_SOURCE, refreshMs: EVERY_MS, budgetMs: 25_000,
    off: key ? null : keyOffText(["FRED_API_KEY"], "fredaccount.stlouisfed.org/apikeys"),
    read: async (get) => readBeaFred(askFred(get, key as string), day(deps.now ?? Date.now())),
  }, deps);
}

const canadaStart = (now: number) => day(now - 3 * 365 * 24 * HOUR);
export async function loadCanada(deps: S21Deps = {}): Promise<FeedView<CanadaKept>> {
  return loadFeed<CanadaKept>({
    key: "feed:bis-canada", source: CANADA_SOURCE, refreshMs: EVERY_MS, budgetMs: 15_000, timeoutMs: 12_000,
    read: async (get) => parseCanada(await get(canadaUrl(canadaStart(deps.now ?? Date.now())), { as: "text" })),
  }, deps);
}

/** Due: on, and the copy older than its refresh time. Off: only to renew the marker. */
export async function src21Due(sql: Sql, feed: "bea" | "canada", now: number): Promise<boolean> {
  const [store, on] = [await kv(sql, KEY[feed]), await isOn(sql, feed)];
  const at = Number(store?.at ?? NaN);
  if (!on) return store?.data == null && !(now - at < EVERY_MS);
  // A failed read waits two hours and a refused one a day, so a source that keeps failing is not asked every half hour.
  if (now - Number(store?.triedAt ?? NaN) < 2 * HOUR || now - Number(store?.pausedAt ?? NaN) < 24 * HOUR) return false;
  return store?.data == null || !(now - at < EVERY_MS - 10 * 60_000);
}

export async function warmSrc21(sql: Sql, feed: "bea" | "canada", deps: S21Deps = {}): Promise<unknown> {
  const now = deps.now ?? Date.now();
  if (!(await isOn(sql, feed))) {
    const store = await kv(sql, KEY[feed]);
    if (store?.data == null) await put(sql, KEY[feed], { at: now, data: null, off: offText(feed), every: EVERY_MS });
    return { note: `src21 ${feed}: ${offText(feed)}` };
  }
  // The "off" marker holds a read time but no figures; it is cleared so the first read after the switch is not put off.
  if ((await kv(sql, KEY[feed]))?.off) await put(sql, KEY[feed], {});
  const d = { ...deps, sql: sql as FeedDeps["sql"], now };
  return feed === "bea" ? safeFeed(loadBeaFred(d), BEA_FRED_SOURCE) : safeFeed(loadCanada(d), CANADA_SOURCE);
}

// ------------------------------------------------------------------ the dry reads: printed, nothing kept

export async function dryBea(deps: S21Deps = {}) {
  const now = deps.now ?? Date.now();
  const base = { feed: "bea", at: new Date(now).toISOString(), host: "api.stlouisfed.org", stored: "nothing (dry read)" };
  const key = fredKey(deps);
  if (!key) return { ok: false, ...base, note: "no FRED key set on this server" };
  try {
    const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 8000, Date.now() + 40_000);
    const kept = await readBeaFred(askFred(get, key), day(now));
    return { ok: !!kept && kept.left.length === 0, ...base, releases: kept?.days ?? null, moments: beaMoments(kept), figures: kept?.figures ?? null, left: kept?.left ?? ["nothing answered"] };
  } catch (e) {
    return refusedOr(e, base);
  }
}
export async function dryCanada(deps: S21Deps = {}) {
  const now = deps.now ?? Date.now();
  const base = { feed: "canada", at: new Date(now).toISOString(), host: "stats.bis.org", stored: "nothing (dry read)" };
  try {
    const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 15_000, Date.now() + 20_000);
    const kept = parseCanada(await get(canadaUrl(canadaStart(now)), { as: "text" }));
    return { ok: canadaBank(kept, day(now)) != null, ...base, last: kept?.last ?? null, steps: kept?.steps ?? null };
  } catch (e) {
    return refusedOr(e, base);
  }
}
/** The words of an error are never returned: a request's address holds the key. */
export function refusedOr<B extends object>(e: unknown, base: B) {
  if (e instanceof FeedRefused) return { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` };
  return { ok: false, ...base, note: `error: ${e instanceof Error ? e.name : "unknown"}` };
}

// ------------------------------------------------------------------ the kept copies, as pages and question readers use them

const MEMO_MS = 5 * 60_000;
const memo = new Map<string, { at: number; value: unknown }>();
export const resetSrc21ForTests = () => memo.clear();
async function keptOf<T>(feed: "bea" | "canada", deps: FeedDeps): Promise<{ data: T; readAt: string } | null> {
  const now = deps.now ?? Date.now();
  const hit = deps.sql ? undefined : memo.get(feed);
  if (hit && Math.abs(now - hit.at) < MEMO_MS) return hit.value as { data: T; readAt: string } | null;
  try {
    const store = await kv(await sqlOf(deps), KEY[feed]);
    const at = Number(store?.at ?? NaN);
    const value = store?.data != null && Number.isFinite(at) ? { data: store.data as T, readAt: new Date(at).toISOString() } : null;
    if (!deps.sql) memo.set(feed, { at: now, value });
    return value;
  } catch {
    return null;
  }
}
/** BEA's kept dates and figures. No outside request; null while the feed is off or was never read. */
export const keptBea = (deps: FeedDeps = {}) => keptOf<BeaKept>("bea", deps);
/** BEA's release moments by release name, or null. */
export const keptBeaMoments = async (deps: FeedDeps = {}): Promise<Record<string, string[]> | null> => beaMoments((await keptBea(deps))?.data);
/** Canada's policy rate as the central-bank readers take it, or null. */
export const keptCanada = async (now: number, deps: FeedDeps = {}): Promise<BankData | null> => canadaBank((await keptOf<CanadaKept>("canada", { ...deps, now }))?.data, day(now));
