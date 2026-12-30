// src22 (2026-12-30): two new stored inputs, each off until its dry read (/api/jobs?mode=src22-dry&feed=...&dry=1, stores
// nothing) is clean and mode=src22-on&feed=... is called.
//
//   feed:src22-dwd-stations   opendata.dwd.de           6 small files every 6 hours, two seconds apart, no key
//   feed:src22-cftc-history   publicreporting.cftc.gov  1 request every 12 hours, no key (one page each half hour while the
//                                                       history since 2006 is being filled: about five pages, once)
//
// Terms, read before the first request: research/src22/audit.md. Only the collector's warm step asks. A refusal pauses
// the feed for a day and no other host or client is tried. No chance, rule, test or word reads either store.
import { FeedRefused, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView } from "../feed-cache.server.ts";
import { ruleFor } from "../feed-classes.ts";
import { oldPauseLapsed } from "../ingest/stored-pauses.ts";
import { unzipFirst } from "../outside/zip-first.ts";
import { politeRequest } from "../polite-fetch.ts";
import type { Sql } from "../db.ts";
import { badStationDays, MOSMIX_HOST, MOSMIX_KEY, MOSMIX_SOURCE, MOSMIX_STATIONS, mosmixUrl, parseMosmix, stationDays, type StationDay } from "./mosmix.ts";
import { badCot, coinsOpen, COT_FIGURES, COT_HOST, COT_KEY, COT_MARKETS, COT_PAGE, COT_SOURCE, COT_START, cotUrl, parseCot, type CotWeek } from "./positions.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const FEEDS = ["stations", "positions"] as const;
export type Src22Feed = (typeof FEEDS)[number];
const KEY: Record<Src22Feed, string> = { stations: MOSMIX_KEY, positions: COT_KEY };
export const EVERY_MS: Record<Src22Feed, number> = { stations: 6 * HOUR, positions: 12 * HOUR };
export const modeKey = (feed: Src22Feed) => `src22-${feed}-mode`;
export const offText = (feed: Src22Feed) => `off until its dry read is clean and mode=src22-on&feed=${feed} is called`;
const UA = "PulseDesk/1.0 (+https://pulse-desk-kappa-two.vercel.app)";
const GAP_MS = 2000;

export type S22Deps = FeedDeps & { sleep?: (ms: number) => Promise<void> };
const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};
async function kv(sql: Sql, key: string): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return obj(row?.value ?? null);
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
export const isOn = async (sql: Sql, feed: Src22Feed): Promise<boolean> => (await kv(sql, modeKey(feed)))?.on === true;
export async function setSrc22(sql: Sql, feed: Src22Feed, on: boolean, now: number = Date.now()) {
  await put(sql, modeKey(feed), { on, at: new Date(now).toISOString() });
  return { ok: true, feed, on, key: modeKey(feed) };
}

// ------------------------------------------------------------------ the two reads

export type StationsKept = { rows: StationDay[]; missing: string[] };
/** Six files, one at a time. A station whose file fails or has no publication time is named, not guessed. */
export async function readStations(deps: S22Deps, now: number, budgetMs = 45_000): Promise<StationsKept | null> {
  const fetcher = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = Date.now() + budgetMs;
  const out: StationsKept = { rows: [], missing: [] };
  for (const [i, s] of MOSMIX_STATIONS.entries()) {
    if (i) await sleep(GAP_MS);
    const r = await politeRequest(fetcher as never, mosmixUrl(s), { headers: { "User-Agent": UA }, timeoutMs: 8000, deadline }, async (res) => new Uint8Array(await res.arrayBuffer()));
    if (r.kind === "refused") throw new FeedRefused(r.status, r.host);
    const kml = r.kind === "ok" ? unzipFirst(r.value) : null;
    const run = kml ? parseMosmix(kml, s.file) : null;
    const publishedAt = r.kind === "ok" ? Date.parse(r.validators.lastModified ?? "") : NaN;
    const rows = run && Number.isFinite(publishedAt) ? stationDays(run, s, publishedAt, now) : [];
    if (rows.length) out.rows.push(...rows); else out.missing.push(s.id);
  }
  return out.rows.length ? out : null;
}
/** Written once, never changed. Returns the rows added. */
export async function storeStations(sql: Sql, rows: readonly StationDay[]): Promise<number> {
  const got = await sql`insert into station_forecasts (station, run_at, day, high_f, low_f, high_miss_f, low_miss_f, published_at, read_at)
    select * from unnest(${rows.map((r) => r.station)}::text[], ${rows.map((r) => r.runAt)}::timestamptz[], ${rows.map((r) => r.day)}::date[], ${rows.map((r) => r.highF)}::real[], ${rows.map((r) => r.lowF)}::real[], ${rows.map((r) => r.highMissF)}::real[], ${rows.map((r) => r.lowMissF)}::real[], ${rows.map((r) => r.publishedAt)}::timestamptz[], ${rows.map((r) => r.readAt)}::timestamptz[])
    on conflict do nothing returning station`;
  return got.length;
}

export type PositionsKept = { through: string; filled: boolean; read: number; added: number; left: number };
const back = (now: number, days: number) => new Date(now - days * DAY).toISOString().slice(0, 10);
/** A week is added when it is new or a figure of it changed; the older reading stays beside it. */
export async function storePositions(sql: Sql, rows: readonly CotWeek[], readAt: string): Promise<number> {
  const n = (k: (typeof COT_FIGURES)[number]) => rows.map((r) => r[k]);
  const got = await sql`insert into futures_positions (code, day, read_at, published_at, open_interest, dealer_long, dealer_short, manager_long, manager_short, fund_long, fund_short)
    select t.c, t.d, ${readAt}::timestamptz, t.p, t.oi, t.dl, t.ds, t.ml, t.ms, t.fl, t.fs
    from unnest(${rows.map((r) => r.code)}::text[], ${rows.map((r) => r.day)}::date[], ${rows.map((r) => r.publishedAt)}::timestamptz[], ${n("openInterest")}::int[], ${n("dealerLong")}::int[], ${n("dealerShort")}::int[], ${n("managerLong")}::int[], ${n("managerShort")}::int[], ${n("fundLong")}::int[], ${n("fundShort")}::int[]) as t(c, d, p, oi, dl, ds, ml, ms, fl, fs)
    left join lateral (select * from futures_positions f where f.code = t.c and f.day = t.d order by f.read_at desc limit 1) l on true
    where l.code is null or (l.open_interest, l.dealer_long, l.dealer_short, l.manager_long, l.manager_short, l.fund_long, l.fund_short) is distinct from (t.oi, t.dl, t.ds, t.ml, t.ms, t.fl, t.fs)
    on conflict do nothing returning code`;
  return got.length;
}

export async function loadStations(sql: Sql, deps: S22Deps = {}): Promise<FeedView<StationsKept>> {
  const now = deps.now ?? Date.now();
  return loadFeed<StationsKept>({
    key: "feed:src22-dwd-stations", source: MOSMIX_SOURCE, refreshMs: EVERY_MS.stations, budgetMs: 50_000,
    read: async () => {
      const got = await readStations(deps, now);
      const bad = got ? badStationDays(got.rows) : null;
      if (bad) throw new Error(bad);
      if (got) await storeStations(sql, got.rows);
      return got;
    },
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}
export async function loadPositions(sql: Sql, deps: S22Deps = {}): Promise<FeedView<PositionsKept>> {
  const now = deps.now ?? Date.now();
  const kept = obj((await kv(sql, COT_KEY))?.data) as PositionsKept | null;
  return loadFeed<PositionsKept>({
    key: "feed:src22-cftc-history", source: COT_SOURCE, refreshMs: kept && !kept.filled ? 20 * MIN : EVERY_MS.positions, budgetMs: 25_000, timeoutMs: 22_000,
    read: async (get) => {
      const page = parseCot(await get(cotUrl(kept?.filled ? back(now, 75) : kept?.through ?? COT_START)));
      if (!page) return null;
      const bad = badCot(page.rows);
      if (bad) throw new Error(bad);
      const added = await storePositions(sql, page.rows, new Date(now).toISOString());
      // The page starts again at its last week, so a week split between two pages is read whole.
      return { through: page.rows.at(-1)!.day, filled: kept?.filled === true || page.rows.length + page.left < COT_PAGE, read: page.rows.length, added, left: page.left };
    },
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}

/** Due: on, and the copy older than its refresh time. Off: only to renew the marker. */
export async function src22Due(sql: Sql, feed: Src22Feed, now: number): Promise<boolean> {
  const [store, on] = [await kv(sql, KEY[feed]), await isOn(sql, feed)];
  const at = Number(store?.at ?? NaN), every = EVERY_MS[feed];
  if (!on) return store?.data == null && !(now - at < every);
  // A failed read waits two hours and a refused one a day, so a source that keeps failing is not asked every half hour.
  if (now - Number(store?.triedAt ?? NaN) < 2 * HOUR || (now - Number(store?.pausedAt ?? NaN) < DAY && !oldPauseLapsed(ruleFor(KEY[feed])?.hosts ?? [], store))) return false;
  if (feed === "positions" && obj(store?.data)?.filled === false) return true;
  return store?.data == null || !(now - at < every - 10 * MIN);
}
export async function warmSrc22(sql: Sql, feed: Src22Feed, deps: S22Deps = {}): Promise<unknown> {
  const now = deps.now ?? Date.now();
  const store = await kv(sql, KEY[feed]);
  if (!(await isOn(sql, feed))) {
    if (store?.data == null) await put(sql, KEY[feed], { at: now, data: null, off: offText(feed), every: EVERY_MS[feed] });
    return { note: `src22 ${feed}: ${offText(feed)}` };
  }
  // The "off" marker holds a read time but no figures; it is cleared so the first read after the switch is not put off.
  if (store?.off) await put(sql, KEY[feed], {});
  return feed === "stations" ? safeFeed(loadStations(sql, { ...deps, now }), MOSMIX_SOURCE) : safeFeed(loadPositions(sql, { ...deps, now }), COT_SOURCE);
}

// ------------------------------------------------------------------ the dry reads: printed, nothing kept

const refusedOr = <B extends object>(e: unknown, base: B) =>
  e instanceof FeedRefused ? { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` } : { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };

/** The six files, and beside them the highs the site already holds for the same airports and days (NOAA's blend). */
export async function dryStations(sql: Sql, deps: S22Deps = {}) {
  const now = deps.now ?? Date.now();
  const base = { feed: "stations", at: new Date(now).toISOString(), host: MOSMIX_HOST, stored: "nothing (dry read)" };
  try {
    const got = await readStations(deps, now);
    if (!got) return { ok: false, ...base, note: "no station's file could be read" };
    const bad = badStationDays(got.rows);
    const kept = obj((await kv(sql, "feed:bp5-nbm"))?.data)?.rows as Array<{ id?: string; temps?: Array<{ kind?: string; date?: string; p50?: number | null }> }> | undefined;
    const beside = got.rows.flatMap((r) => { const p = kept?.find((x) => x.id === r.station)?.temps?.find((t) => t.kind === "high" && t.date === r.day)?.p50; return typeof p === "number" ? [{ station: r.station, day: r.day, dwd: r.highF, noaaBlend: p }] : []; });
    return { ok: !bad && !got.missing.length, ...base, bad, missing: got.missing, rows: got.rows, minutesToPublish: got.rows.map((r) => Math.round((Date.parse(r.publishedAt) - Date.parse(r.runAt)) / MIN)).filter((x, i, a) => a.indexOf(x) === i), beside };
  } catch (e) {
    return refusedOr(e, base);
  }
}
/** The newest ten weeks, and beside them the newest week the site's own positioning card holds. */
export async function dryPositions(sql: Sql, deps: S22Deps = {}) {
  const now = deps.now ?? Date.now();
  const base = { feed: "positions", at: new Date(now).toISOString(), host: COT_HOST, stored: "nothing (dry read)" };
  try {
    const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 22_000, Date.now() + 25_000);
    const page = parseCot(await get(cotUrl(back(now, 75))));
    if (!page?.rows.length) return { ok: false, ...base, note: "no week could be read" };
    const bad = badCot(page.rows), newest = page.rows.at(-1)!.day;
    const held = (obj((await kv(sql, "feed:sweep2-tff"))?.data)?.rows ?? []) as Array<{ code: string; date: string; openInterest: number; levNet: number }>;
    const pairs = held.flatMap((h) => { const r = page.rows.find((x) => x.code === h.code && x.day === h.date); return r ? [r.openInterest === h.openInterest && r.fundLong - r.fundShort === h.levNet] : []; });
    const weeks = [...new Set(page.rows.map((r) => r.day))].map((day) => ({ day, markets: page.rows.filter((r) => r.day === day).length, published: page.rows.find((r) => r.day === day)!.publishedAt }));
    return { ok: !bad && page.left === 0 && pairs.every(Boolean), ...base, bad, leftOut: page.left, markets: COT_MARKETS.length, weeks, heldSame: pairs.filter(Boolean).length, heldCompared: pairs.length, coinsOpen: Object.fromEntries(["BTC", "ETH", "SOL", "XRP"].map((c) => [c, coinsOpen(page.rows, c, newest)])) };
  } catch (e) {
    return refusedOr(e, base);
  }
}

/** Counts only, from the store: what each feed holds and whether its times are in order. */
export async function checkSrc22(sql: Sql, now: number = Date.now()) {
  const [s] = await sql<Record<string, unknown>>`select count(*)::int as rows, count(distinct station)::int as stations, count(distinct run_at)::int as runs, max(run_at) as newest_run, count(*) filter (where published_at < run_at or read_at < published_at - interval '5 minutes')::int as times_out_of_order from station_forecasts`;
  const [p] = await sql<Record<string, unknown>>`select count(*)::int as rows, count(distinct code)::int as markets, min(day)::text as first, max(day)::text as last, count(*) filter (where published_at is null)::int as moment_not_known, count(*) - count(distinct (code, day)) as changed_later, count(*) filter (where published_at < day)::int as times_out_of_order from futures_positions`;
  const feeds = await Promise.all(FEEDS.map(async (f) => { const k = await kv(sql, KEY[f]); return { feed: f, on: await isOn(sql, f), readAt: k?.data != null && Number.isFinite(Number(k.at)) ? new Date(Number(k.at)).toISOString() : null, off: k?.off ?? null, paused: k?.pausedAt != null }; }));
  return { ok: true, at: new Date(now).toISOString(), feeds, stations: s, positions: p };
}
