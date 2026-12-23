// Every stock, server side (marketstack3 stage b; rules and sources in universe-wide.ts). Behind /api/jobs
// (CRON_SECRET): /api/jobs?universe=run (one pass), ?universe=status, and ?mode=universe-on|universe-off.
//
// ONE PASS, in order, each bounded:
//   build    once a UTC day, no outside request: Marketstack's stored directory (marketstack_tickers) and the site's
//            own US directory into universe_names. Prices already stored are kept, and a listing whose details did not change is not
//            written again (a daily rewrite of every row left half the table as dead rows for the database to clean).
//   scan     no outside request: the nightly Yahoo scans' closes (kv "day-quotes") onto their rows.
//   yahoo    query1.finance.yahoo.com/v7/finance/spark, 20 symbols a request (range 5d, interval 1d), ONE request at a
//            time with a gap, at most YAHOO_DAILY_MAX requests a UTC day, each listing asked at most once a session.
//            A 403, 418, 429, 451, a redirect or a web page in place of JSON stops the reader for the New York day
//            (kv "universe-wide-state" pausedDay), and the nightly wider scan's own Yahoo pause is honoured too: no
//            retry, no other client, no other host.
//   rotate   no outside request: Marketstack's newest stored close onto rows no free source prices, and
//            marketstack_queue.free_daily set, so Marketstack's catch-up rotation asks only for those.
import { guardDayChange, type PriceChecks } from "./pipeline13/price-checks.ts";
import { readPriceChecks } from "./pipeline13/price-checks.server.ts";
import type { Sql } from "./db.ts";
import { lastClosedSession, newYorkNow, sessionCloseMs, sessionsBetween } from "./nyse-calendar.ts";
import { LONG_RANGE, SHORT_RANGE } from "./screener-every.ts";
import { prevNoteText, type PrevNote } from "./prev-close.ts";
import { settleRows } from "./prev-close.server.ts";
import { DEEP_RANGE } from "./screener-scan.ts";
import { readPacks, storeSparkPacks, wantsLong, type StoredPack } from "./screener-every.server.ts";
import {
  PLACEHOLDER_CLOSE, PLACEHOLDER_NOTE, YAHOO_BATCH, YAHOO_DAILY_MAX, YAHOO_TRIES, buildUniverse, cleanWideQuery, freshnessText, isPlaceholderClose, parseSparkDaily, sessionsOld, venueCounts,
  type DailyClose, type DirTickerRow, type PriceSource, type Venue, type WideQuery,
} from "./universe-wide.ts";

export const STATE_KEY = "universe-wide-state";
const WIDE_SCAN_KEY = "screen-wide";
const YAHOO_HOST = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);
const GAP_MS = 500;
const FLOOR_MS = 12_000;
/**
 * Yahoo's spark feed answers 404 with a JSON "No data found" when it knows NONE of a batch's symbols (a batch with
 * some known symbols answers 200 with those). Such a batch is 20 misses and the read goes on (stocks6: the reader used
 * to stop the pass on it without marking the 20, so every pass asked the same 20 and stopped: 193 of 4,000 requests on
 * 12-14). This many such batches in a row, with nothing priced in the pass, end the pass (not the day), so a broken feed
 * cannot use up every listing's tries; once the pass has priced something, a run of an uncarried exchange's listings does not.
 */
export const NOT_FOUND_RUN = 25;

export type UniverseState = {
  on: boolean;
  builtDay: string | null;
  counts: { listed: number; otc: number; foreign: number; yahooAskable: number; total: number } | null;
  pausedDay: string | null;
  pauseWhy: string | null;
  today: { day: string; requests: number; priced: number; missed: number };
  note: string | null;
  updatedAt: string | null;
  /** A pass in progress holds the step until this time (its own deadline), so two passes never ask Yahoo for the same listings. */
  runningUntil?: string | null;
  /** screener2 stage B: the catch-up lane's place for the last closed session (see CATCHUP_AFTER_HOURS). */
  catchup?: Catchup | null;
};
export const newUniverseState = (): UniverseState => ({ on: true, builtDay: null, counts: null, pausedDay: null, pauseWhy: null, today: { day: "", requests: 0, priced: 0, missed: 0 }, note: null, updatedAt: null, runningUntil: null });

type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type UniverseDeps = { fetch?: Fetcher; now?: () => number; gapMs?: number; listed?: () => Promise<Array<{ symbol: string; name: string }>>; /** The $1B+ scan's symbols (default: the built-in list); the seed lane leaves them out. */ mainScan?: ReadonlySet<string> };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function readUniverseState(sql: Sql): Promise<UniverseState> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`.catch(() => []);
  const kept = row ? asJson<Partial<UniverseState>>(row.value) : {};
  const d = newUniverseState();
  return { ...d, ...kept, today: { ...d.today, ...(kept.today ?? {}) } };
}
async function saveState(sql: Sql, s: UniverseState, now: number): Promise<void> {
  s.updatedAt = new Date(now).toISOString();
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
export async function setUniverseMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<UniverseState> {
  const s = await readUniverseState(sql);
  s.on = on;
  await saveState(sql, s, now);
  return s;
}

async function listedRows(sql: Sql, deps: UniverseDeps): Promise<Array<{ symbol: string; name: string }>> {
  if (deps.listed) return deps.listed();
  const [{ readDirectory }, { pageSymbol }] = await Promise.all([import("./symbol-master.server.ts"), import("./listed-directory.ts")]);
  const dir = await readDirectory(sql);
  return dir.rows.map((t) => ({ symbol: pageSymbol(t[0]), name: t[1] }));
}

/** The universe rows, rebuilt from the two stored directories. No outside request. */
export async function buildUniverseStore(sql: Sql, s: UniverseState, deps: UniverseDeps = {}): Promise<string> {
  const now = (deps.now ?? Date.now)();
  const dir = await sql<{ symbol: string; mic: string; name: string; country_code: string | null; us: boolean; has_eod: boolean | null }>`select symbol, mic, name, country_code, us, has_eod from marketstack_tickers`;
  const rows = buildUniverse(await listedRows(sql, deps), dir.map((r): DirTickerRow => ({ symbol: r.symbol, mic: r.mic, name: r.name, countryCode: r.country_code, us: r.us, hasEod: r.has_eod })));
  for (let i = 0; i < rows.length; i += 2000) {
    await sql`
      insert into universe_names (symbol, ms_symbol, name, mic, country, venue, yahoo)
      select r.symbol, r."msSymbol", r.name, r.mic, r.country, r.venue, r.yahoo from jsonb_to_recordset(${JSON.stringify(rows.slice(i, i + 2000))}::jsonb) as r(symbol text, "msSymbol" text, name text, mic text, country text, venue text, yahoo text)
      on conflict (symbol) do update set ms_symbol = excluded.ms_symbol, name = excluded.name, mic = excluded.mic, country = excluded.country, venue = excluded.venue,
        yahoo_tries = case when universe_names.yahoo is distinct from excluded.yahoo then 0 else universe_names.yahoo_tries end, yahoo = excluded.yahoo
      where (universe_names.ms_symbol, universe_names.name, universe_names.mic, universe_names.country, universe_names.venue, universe_names.yahoo)
        is distinct from (excluded.ms_symbol, excluded.name, excluded.mic, excluded.country, excluded.venue, excluded.yahoo)`;
  }
  s.builtDay = dayOf(now);
  s.counts = venueCounts(rows);
  return `universe built: ${rows.length.toLocaleString("en-US")} listings (${s.counts.listed.toLocaleString("en-US")} on US exchanges, ${s.counts.otc.toLocaleString("en-US")} on US OTC markets, ${s.counts.foreign.toLocaleString("en-US")} outside the US; ${s.counts.yahooAskable.toLocaleString("en-US")} in a spelling Yahoo carries)`;
}

/** The nightly scans' closes onto their rows (kv "day-quotes"). No outside request. */
export async function copyScanCloses(sql: Sql): Promise<number> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'day-quotes'`.catch(() => []);
  if (!row) return 0;
  const v = asJson<{ day?: string; rows?: Record<string, [number, number | null, number | null, PrevNote?]> }>(row.value);
  if (!v?.day || !v.rows) return 0;
  const sent = Object.entries(v.rows).filter(([, q]) => Array.isArray(q) && q[0] != null).map(([symbol, q]) => ({ symbol, close: q[0], prev: q[1], note: q[3] ?? null, day: v.day }));
  // pipeline2: the door (ingest/door.ts LISTING_CLOSE); a close at or below zero is quarantined, not dropped unseen.
  const { LISTING_CLOSE, sortAtDoor } = await import("./ingest/door.ts");
  const door = sortAtDoor(LISTING_CLOSE, sent, { now: Date.now() });
  if (door.bad.length) await (await import("./ingest/door.server.ts")).quarantine(sql, LISTING_CLOSE.dataset, "yahoo-scan", door.bad);
  const list = door.good.map(({ symbol, close, prev, note }) => ({ symbol, close, prev, note }));
  let n = 0;
  for (let i = 0; i < list.length; i += 2000) {
    const got = await sql<{ symbol: string }>`
      update universe_names u set price = r.close, prev_close = r.prev, prev_note = r.note, price_day = ${v.day}::date, price_source = 'yahoo-scan', read_at = now(), yahoo_tries = 0
      from jsonb_to_recordset(${JSON.stringify(list.slice(i, i + 2000))}::jsonb) as r(symbol text, close float8, prev float8, note text)
      where u.symbol = r.symbol and (u.price_day is null or u.price_day <= ${v.day}::date)
        and ((u.price, u.prev_close, u.prev_note, u.price_day, u.price_source) is distinct from (r.close, r.prev, r.note, ${v.day}::date, 'yahoo-scan') or u.yahoo_tries <> 0) returning u.symbol`;
    n += got.length;
  }
  return n;
}

/**
 * The price-step guard on a batch's answers (universe-wide-step.ts): the stored closes and stored splits of those
 * listings and the held closes (kv universe-wide-held), read now; held-back rows go to ingest_quarantine. A store that
 * cannot be read lets the batch through as before (the door has already checked each close's shape).
 */
async function stepGuard<T extends { symbol: string; close: number; prev: number | null; day: string }>(sql: Sql, hits: T[], at: number): Promise<{ good: T[]; bad: Array<{ row: T; reason: string }> }> {
  if (!hits.length) return { good: hits, bad: [] };
  try {
    const { HELD_KEY, splitsFromFactors, stepSort } = await import("./universe-wide-step.ts");
    const symbols = hits.map((h) => h.symbol);
    const [keptRows, splitRows, heldRow] = await Promise.all([
      sql<{ symbol: string; price: number | null; price_day: string | null }>`select symbol, price, price_day::text as price_day from universe_names where symbol = any(${symbols}::text[])`,
      sql<{ symbol: string; effective: string; factor: number }>`select symbol, effective::text as effective, factor from price_adjustments where symbol = any(${symbols}::text[]) and kind = 'split'`,
      sql<{ value: unknown }>`select value from kv where key = ${HELD_KEY}`,
    ]);
    const kept = new Map(keptRows.map((r) => [r.symbol, { price: r.price == null ? null : Number(r.price), day: r.price_day ? String(r.price_day).slice(0, 10) : null }]));
    const splits = new Map<string, ReturnType<typeof splitsFromFactors>>();
    for (const r of splitRows) splits.set(r.symbol, [...(splits.get(r.symbol) ?? []), ...splitsFromFactors([{ effective: String(r.effective), factor: Number(r.factor) }])]);
    const held = (heldRow[0] ? asJson<Record<string, { close: number; day: string }>>(heldRow[0].value) : null) ?? {};
    const sorted = stepSort(hits, kept, held, splits, at);
    if (JSON.stringify(sorted.held) !== JSON.stringify(held)) await sql`insert into kv (key, value, at) values (${HELD_KEY}, ${JSON.stringify(sorted.held)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    if (sorted.bad.length) await (await import("./ingest/door.server.ts")).quarantine(sql, "universe_names", "yahoo-wide", sorted.bad, at);
    return { good: sorted.good, bad: sorted.bad };
  } catch {
    return { good: hits, bad: [] };
  }
}

/** The packs of a batch, or null when the store cannot be read (the price read goes on as before, asking 5 days). */
async function readPacksSafe(sql: Sql, symbols: readonly string[]): Promise<Map<string, StoredPack> | null> {
  if (!symbols.length) return new Map();
  return readPacks(sql, symbols).catch(() => null);
}
const wantsLongOf = (packs: Map<string, StoredPack> | null, symbol: string) => packs != null && wantsLong(packs.get(symbol));
/** A listing a long read found nothing for is not asked the long range again (it may simply be new to Yahoo). */
async function markLongRead(sql: Sql, symbols: readonly string[], target: string): Promise<void> {
  if (!symbols.length) return;
  await sql`update universe_bars set long_read = ${target}::date, reseed = false where symbol = any(${[...symbols]}::text[])`;
}

type AskRow = { symbol: string; yahoo: string; tries: number; venue: Venue };

/**
 * screener2 stage B, the catch-up lane (owner 2026-12-20: the census found 9,284 OTC and 1,488 listed names read within
 * three hours of the close that got the previous session's bar: Yahoo had not posted the session yet). Once each of
 * these many hours after the session's close, the US listings already asked this session whose stored close is still
 * older than it (and that traded in the ten days before, so a dormant name is not asked again) are asked once more,
 * in the same request shape, host and daily ceiling. Their misses do not count against Yahoo's three tries.
 */
export const CATCHUP_AFTER_HOURS = [5, 14] as const;
/** A catch-up round's place: the session it is for, how many rounds are done, and the last symbol asked in this round. */
export type Catchup = { target: string; done: number; after: string; asked: number; priced: number };

/** How many catch-up rounds are due for `target` at `now` (0 before the first). */
export function catchupRoundsDue(target: string, now: number): number {
  const close = sessionCloseMs(target);
  if (close == null) return 0;
  return CATCHUP_AFTER_HOURS.filter((h) => now >= close + h * 3600_000).length;
}

/** Up to `limit` listings for the catch-up round, in symbol order after the round's place. */
async function catchupList(sql: Sql, target: string, after: string, limit: number): Promise<AskRow[]> {
  return sql<AskRow>`
    select symbol, yahoo, yahoo_tries as tries, venue from universe_names
    where venue in ('listed', 'otc') and yahoo is not null and yahoo_tries < ${YAHOO_TRIES} and yahoo_asked >= ${target}::date
      and price_day < ${target}::date and price_day >= ${target}::date - 10 and symbol > ${after}
    order by symbol limit ${limit}`;
}

/** The seed lane's list of listings Yahoo found nothing for this session (kv), so a pass does not ask them again. */
export const SEED_MISS_KEY = "universe-seed-misses";
async function readSeedMisses(sql: Sql, target: string): Promise<Set<string>> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SEED_MISS_KEY}`.catch(() => []);
  const v = row ? asJson<{ target?: string; symbols?: string[] }>(row.value) : null;
  return new Set(v?.target === target && Array.isArray(v.symbols) ? v.symbols : []);
}
async function saveSeedMisses(sql: Sql, target: string, misses: Set<string>): Promise<void> {
  await sql`insert into kv (key, value, at) values (${SEED_MISS_KEY}, ${JSON.stringify({ target, symbols: [...misses].slice(0, 30_000) })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/**
 * The seed lane's next listings: US listings with a Yahoo spelling and a stored price that have no year of closes
 * stored (no pack, a pack waiting for a re-seed after a split, or no long read on record), freshest close first,
 * US exchanges before OTC. The $1B+ scan's own stocks are left out: their year of closes is in closes_daily.
 * Stage B: this no longer waits for the listing to be unasked this session (stage A's guard kept every listing the
 * daily read had already asked out of the lane, so only 856 were seeded on the first night); a miss is kept in the
 * session's miss list instead, so it is asked once a session.
 */
async function seedList(sql: Sql, deps: UniverseDeps, misses: Set<string>, limit: number): Promise<AskRow[]> {
  const scan = deps.mainScan ? [...deps.mainScan] : (await import("./universe-data.ts")).universe.markets.map((m) => m.s);
  const skip = [...scan, ...misses];
  return sql<AskRow>`
    select u.symbol, u.yahoo, u.yahoo_tries as tries, u.venue from universe_names u left join universe_bars b on b.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < ${YAHOO_TRIES} and u.price is not null
      and (b.symbol is null or b.reseed or b.long_read is null)
      and u.symbol <> all(${skip}::text[])
    order by case u.venue when 'listed' then 0 else 1 end, u.price_day desc nulls last, u.symbol limit ${limit}`;
}
/** Listings fetched at once for the catch-up and seed lanes (one query, then 20 a request). */
const LANE_FETCH = 2000;

/**
 * How many US listings still wait for their first year of closes (the seed lane's whole list), and how many listings
 * the daily read asks a session: the page's "the rest fill over the next K days" works from these.
 */
export async function seedBacklog(sql: Sql, deps: UniverseDeps = {}): Promise<{ waiting: number; dailyAsk: number }> {
  const scan = deps.mainScan ? [...deps.mainScan] : (await import("./universe-data.ts")).universe.markets.map((m) => m.s);
  const [w] = await sql<{ n: number }>`
    select count(*)::int as n from universe_names u left join universe_bars b on b.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < ${YAHOO_TRIES} and u.price is not null
      and (b.symbol is null or b.reseed or b.long_read is null) and u.symbol <> all(${scan}::text[])`;
  const [a] = await sql<{ n: number }>`select count(*)::int as n from universe_names where yahoo is not null and yahoo_tries < ${YAHOO_TRIES}`;
  return { waiting: Number(w?.n ?? 0), dailyAsk: Number(a?.n ?? 0) };
}

/**
 * Days until the seed lane has asked every listing waiting for its year: the requests left in a day after the daily
 * read (once a session) and its catch-up rounds (assumed to re-ask up to half of it, each), 20 listings a request.
 */
export function seedDays(waiting: number, dailyAsk: number): number {
  if (waiting <= 0) return 0;
  const daily = Math.ceil(dailyAsk / YAHOO_BATCH);
  const spare = Math.max(200, YAHOO_DAILY_MAX - daily - CATCHUP_AFTER_HOURS.length * Math.ceil(daily / 2));
  return Math.max(1, Math.ceil(waiting / (spare * YAHOO_BATCH)));
}

/** Yahoo's batched daily read for every listing it carries, oldest-priced first, within the day's request ceiling. */
export async function readYahooWide(sql: Sql, s: UniverseState, until: number, deps: UniverseDeps = {}): Promise<string | null> {
  const now = deps.now ?? Date.now;
  const nyDay = newYorkNow(now()).day;
  if (s.pausedDay === nyDay) return `Yahoo read paused today: ${s.pauseWhy ?? "refused"}`;
  const [wide] = await sql<{ paused: string | null }>`select value->>'pausedDay' as paused from kv where key = ${WIDE_SCAN_KEY}`.catch(() => []);
  if (wide?.paused === nyDay) return "Yahoo read waits: the nightly wider scan has a Yahoo refusal on record today";
  const today = dayOf(now());
  if (s.today.day !== today) s.today = { day: today, requests: 0, priced: 0, missed: 0 };
  // Asked once a session: an hour after the US close the session's bars are in (a foreign listing's are long since).
  const target = lastClosedSession(now(), 60);
  if (!s.catchup || s.catchup.target !== target) s.catchup = { target, done: 0, after: "", asked: 0, priced: 0 };
  const cu = s.catchup;
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  let asked = 0;
  let priced = 0;
  let missed = 0;
  let stop: string | null = null;
  let lastAt = 0;
  let notFoundRun = 0;
  let heldBack = 0;
  // The lanes in order: every listing due this session, then a catch-up round when one is due, then the seed lane.
  type Lane = "due" | "catchup" | "seed" | "deep";
  let lane = "due" as Lane;
  let queue: AskRow[] = [];
  let caught = 0;
  let catchAsked = 0;
  let seeded = 0;
  let longAsked = 0;
  let packsWritten = 0;
  let misses: Set<string> | null = null;
  // screener4 S2: listings whose stored year holds under 210 closes, asked once for two years (kv universe-deep-done).
  let deepDone: Set<string> | null = null;
  let deepAsked = 0;
  let deepGot = 0;
  const nextBatch = async (): Promise<AskRow[]> => {
    for (;;) {
      if (lane === "due") {
        const b = await sql<AskRow>`
          select symbol, yahoo, yahoo_tries as tries, venue from universe_names
          where yahoo is not null and yahoo_tries < ${YAHOO_TRIES} and (price_day is null or price_day < ${target}::date) and (yahoo_asked is null or yahoo_asked < ${target}::date)
          order by case venue when 'listed' then 0 when 'otc' then 1 else 2 end, yahoo_asked nulls first, symbol limit ${YAHOO_BATCH}`;
        if (b.length) return b;
        lane = "catchup";
        continue;
      }
      if (lane === "catchup") {
        const due = catchupRoundsDue(target, now());
        if (cu.done >= due) {
          lane = "seed";
          continue;
        }
        if (!queue.length) queue = await catchupList(sql, target, cu.after, LANE_FETCH).catch(() => []);
        if (!queue.length) {
          // The round is done: every round due by now counts as done (a late pass does not ask twice).
          cu.done = due;
          cu.after = "";
          lane = "seed";
          continue;
        }
        return queue.splice(0, YAHOO_BATCH);
      }
      if (lane === "seed") {
        if (!misses) misses = await readSeedMisses(sql, target).catch(() => new Set<string>());
        if (!queue.length) queue = await seedList(sql, deps, misses, LANE_FETCH).catch(() => []);
        if (queue.length) return queue.splice(0, YAHOO_BATCH);
        lane = "deep";
        continue;
      }
      const d = await import("./screener-scan.server.ts");
      if (!deepDone) deepDone = await d.readDeepDone(sql).catch(() => new Set<string>());
      if (!queue.length) {
        const scan = deps.mainScan ? [...deps.mainScan] : (await import("./universe-data.ts")).universe.markets.map((m) => m.s);
        queue = await d.deepList(sql, target, [...scan, ...deepDone], LANE_FETCH).catch(() => []);
      }
      return queue.splice(0, YAHOO_BATCH);
    }
  };
  while (until - now() >= FLOOR_MS && s.today.requests < YAHOO_DAILY_MAX) {
    const batch = await nextBatch();
    if (!batch.length) break;
    const gap = deps.gapMs ?? GAP_MS;
    if (lastAt && gap > 0) await sleep(lastAt + gap - Date.now());
    lastAt = Date.now();
    s.today.requests++;
    asked += batch.length;
    // screener2: the US listings' stored closes (universe_bars). A batch holding one with no year of closes yet asks
    // range=1y instead of 5d: the same one request for 20 listings, a longer answer.
    const us = batch.filter((b) => b.venue !== "foreign");
    const packs = await readPacksSafe(sql, us.map((b) => b.symbol));
    const long = lane === "seed" || lane === "deep" || us.some((b) => wantsLongOf(packs, b.symbol));
    if (long) longAsked++;
    let res: Response;
    try {
      res = await fetcher(`https://${YAHOO_HOST}/v7/finance/spark?symbols=${batch.map((b) => encodeURIComponent(b.yahoo)).join(",")}&range=${lane === "deep" ? DEEP_RANGE : long ? LONG_RANGE : SHORT_RANGE}&interval=1d`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
    } catch {
      stop = "Yahoo did not answer";
      break;
    }
    const type = res.headers.get("content-type") ?? "";
    const challenge = (res.headers.get("cf-mitigated") ?? "").toLowerCase() === "challenge";
    if (REFUSED.has(res.status) || challenge || (res.status >= 300 && res.status < 400) || (res.status === 200 && /text\/html/i.test(type))) {
      await res.body?.cancel().catch(() => undefined);
      s.pausedDay = nyDay;
      s.pauseWhy = `${YAHOO_HOST} answered ${res.status}${challenge ? " (a challenge)" : /text\/html/i.test(type) ? " (a web page)" : ""}`;
      stop = `stopped for today: ${s.pauseWhy}`;
      break;
    }
    let got: Map<string, DailyClose>;
    const written = new Set<string>();
    if (res.status === 404 && /json/i.test(type)) {
      // "No data found for spark symbols": Yahoo knows none of the batch. Each is a miss; the read goes on.
      await res.body?.cancel().catch(() => undefined);
      got = new Map();
      notFoundRun++;
    } else if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      stop = `Yahoo answered ${res.status}`;
      break;
    } else {
      const json = await res.json().catch(() => null);
      got = parseSparkDaily(json, now());
      notFoundRun = 0;
      if (us.length && packs) packsWritten += await storeSparkPacks(sql, us, json, packs, long, target, written);
    }
    if (lane === "deep") {
      // Deep lane: prices and tries are left as they are; every listing asked is marked done (never asked two years again).
      for (const b of batch) deepDone!.add(b.symbol);
      await (await import("./screener-scan.server.ts")).saveDeepDone(sql, deepDone!, now()).catch(() => undefined);
      deepAsked += batch.length;
      deepGot += written.size;
      continue;
    }
    if (lane === "seed") {
      // Seed lane: prices and tries are left as they are; a listing with no year stored after the answer is a miss
      // for this session (asked again next session).
      const miss = batch.filter((b) => !written.has(b.symbol)).map((b) => b.symbol);
      for (const m of miss) misses!.add(m);
      if (miss.length) await saveSeedMisses(sql, target, misses!).catch(() => undefined);
      if (packs) await markLongRead(sql, miss, target).catch(() => undefined);
      seeded += written.size;
      continue;
    }
    // pipeline9: a US listing whose answer had no close for the session before takes the stored one, named, or none.
    const answered = await settleRows(sql, batch.flatMap((b) => {
      const g = got.get(b.yahoo.toUpperCase());
      return g ? [{ symbol: b.symbol, close: g.close, prev: g.prev, day: g.day, note: g.note ?? null }] : [];
    }), { symbol: (r) => r.symbol, note: (r) => r.note, put: (r, prev, note) => ({ ...r, prev, note }) });
    // pipeline2: universe_names' declared shape (ingest/door.ts) before the write; an answer that breaks it (a zero or
    // impossible close, a day after today) is quarantined with its reason and the listing counts as not priced.
    const { LISTING_CLOSE, sortAtDoor } = await import("./ingest/door.ts");
    const door = sortAtDoor(LISTING_CLOSE, answered, { now: now() });
    if (door.bad.length) await (await import("./ingest/door.server.ts")).quarantine(sql, LISTING_CLOSE.dataset, "yahoo-wide", door.bad, now());
    // lists1 (pipeline4's guard): a close more than 3x either way from the stored one, with no stored split to explain
    // it, is held back (quarantined as "guard price-step") until a later session's bar confirms it; it is marked asked.
    const step = await stepGuard(sql, door.good, now());
    const hits = step.good;
    heldBack += step.bad.length;
    if (step.bad.length) await sql`update universe_names set yahoo_asked = ${target}::date where symbol = any(${step.bad.map((b) => b.row.symbol)}::text[]) and yahoo_asked is distinct from ${target}::date`;
    const misses1 = [...batch.filter((b) => !got.has(b.yahoo.toUpperCase())).map((b) => b.symbol), ...door.bad.map((b) => b.row.symbol)];
    let fresher = 0;
    if (hits.length) {
      const up = await sql<{ symbol: string }>`
        update universe_names u set price = r.close, prev_close = r.prev, prev_note = r.note, price_day = r.day::date, price_source = 'yahoo-wide', read_at = now(), yahoo_tries = 0, yahoo_asked = ${target}::date
        from jsonb_to_recordset(${JSON.stringify(hits)}::jsonb) as r(symbol text, close float8, prev float8, day text, note text)
        where u.symbol = r.symbol and (u.price_day is null or u.price_day <= r.day::date)
          and ((u.price, u.prev_close, u.prev_note, u.price_day, u.price_source, u.yahoo_asked) is distinct from (r.close, r.prev, r.note, r.day::date, 'yahoo-wide', ${target}::date) or u.yahoo_tries <> 0)
        returning u.symbol`;
      fresher = hits.filter((h) => h.day >= target && up.some((x) => x.symbol === h.symbol)).length;
      // A listing whose newest bar is older than its stored one is still marked asked this session.
      // dataaudit8 H4: only rows the update above did not already mark (each rewrite leaves a dead row behind).
      await sql`update universe_names set yahoo_asked = ${target}::date where symbol = any(${hits.map((h) => h.symbol)}::text[]) and yahoo_asked is distinct from ${target}::date`;
    }
    if (lane === "catchup") {
      // A catch-up miss was answered before: it does not count against the three tries.
      cu.after = batch[batch.length - 1].symbol;
      cu.asked += batch.length;
      cu.priced += fresher;
      catchAsked += batch.length;
      caught += fresher;
      priced += hits.length;
      continue;
    }
    if (misses1.length) await sql`update universe_names set yahoo_tries = yahoo_tries + 1, yahoo_asked = ${target}::date where symbol = any(${misses1}::text[])`;
    priced += hits.length;
    missed += misses1.length;
    if (notFoundRun >= NOT_FOUND_RUN && !priced) {
      stop = `Yahoo knew none of ${NOT_FOUND_RUN} batches in a row; this pass stops (the next pass goes on)`;
      break;
    }
  }
  s.today.priced += priced;
  s.today.missed += missed;
  if (!asked && !stop) return null;
  const history = packsWritten || longAsked ? `; daily history: ${packsWritten.toLocaleString("en-US")} US listings' closes stored, ${longAsked.toLocaleString("en-US")} requests asked a year${seeded ? `, ${seeded.toLocaleString("en-US")} listings given their first year` : ""}` : "";
  const deep = deepAsked ? `; two-year read for listings trading on fewer sessions: ${deepAsked.toLocaleString("en-US")} asked, ${deepGot.toLocaleString("en-US")} stored` : "";
  const catchup = catchAsked ? `; catch-up for ${target}: ${catchAsked.toLocaleString("en-US")} listings asked again, ${caught.toLocaleString("en-US")} now priced at that close` : "";
  return `Yahoo daily read: ${asked.toLocaleString("en-US")} listings asked, ${priced.toLocaleString("en-US")} priced, ${missed.toLocaleString("en-US")} with no answer (${s.today.requests.toLocaleString("en-US")} of ${YAHOO_DAILY_MAX.toLocaleString("en-US")} requests today)${catchup}${history}${deep}${heldBack ? `; ${heldBack.toLocaleString("en-US")} closes held back (more than 3x from the stored close, no split stored)` : ""}${stop ? `; ${stop}` : ""}`;
}

/**
 * Marketstack's stored closes onto every row that has no price or an older one, and the rotation told which listings to
 * skip. No outside request. (Owner 2026-12-14, "all of those tickers aren't showing": the copy used to skip any row Yahoo
 * might still price, and Yahoo reaches about 200 batches a day, so 14,000 listed stocks and every OTC listing stayed
 * unpriced while Marketstack held a close for 4,108 of them.)
 */
export async function syncRotation(sql: Sql, now: number): Promise<string> {
  const target = lastClosedSession(now, 60);
  const msPriced = await sql<{ symbol: string }>`
    update universe_names u set price = e.close, prev_close = null, prev_note = null, price_day = e.day, price_source = 'marketstack', read_at = now()
    from (select distinct on (symbol) symbol, day, close from marketstack_eod where day >= current_date - 40 order by symbol, day desc) e
    where e.symbol = replace(u.symbol, '-', '.') and (u.price_day is null or e.day > u.price_day)
    returning u.symbol`.catch(() => [] as Array<{ symbol: string }>);
  // Free daily: Yahoo carries it or is still finding out (it has a Yahoo spelling and fewer than three empty answers),
  // unless Yahoo's own close has gone more than ten days stale. A listing waiting for its first Yahoo read is not put
  // in Marketstack's rotation (stocks6: the rotation's budget goes only to listings Yahoo cannot price). Two joins.
  const freeWhere = `u.yahoo is not null and u.yahoo_tries < ${YAHOO_TRIES} and not (coalesce(u.price_source, '') like 'yahoo%' and u.price_day < '${target}'::date - 10)`;
  await sql.query(`update marketstack_queue set free_daily = false where free_daily and symbol not in (select replace(u.symbol, '-', '.') from universe_names u where ${freeWhere})`, []).catch(() => undefined);
  await sql.query(`update marketstack_queue q set free_daily = true from universe_names u where replace(u.symbol, '-', '.') = q.symbol and not q.free_daily and ${freeWhere}`, []).catch(() => undefined);
  const free = await sql<{ n: number }>`select count(*) filter (where free_daily)::int as n from marketstack_queue`.catch(() => [{ n: 0 }]);
  return `rotation: ${Number(free[0]?.n ?? 0).toLocaleString("en-US")} listings priced daily by a free source (Marketstack's rotation skips them); ${msPriced.length.toLocaleString("en-US")} rows took Marketstack's close`;
}

export type UniverseRun = { note: string; state: UniverseState };
export async function runUniverse(sql: Sql, opts: { until: number; deps?: UniverseDeps }): Promise<UniverseRun> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const s = await readUniverseState(sql);
  if (!s.on) return { note: "universe off (switch on with /api/jobs?mode=universe-on)", state: s };
  if (s.runningUntil && Date.parse(s.runningUntil) > now()) return { note: `universe: waits, another pass is running until ${s.runningUntil}`, state: s };
  s.runningUntil = new Date(opts.until).toISOString();
  await saveState(sql, s, now());
  const notes: string[] = [];
  try {
    if (s.builtDay !== dayOf(now())) notes.push(await buildUniverseStore(sql, s, deps));
    const scan = await copyScanCloses(sql);
    if (scan) notes.push(`${scan.toLocaleString("en-US")} closes from the nightly scans`);
    const y = await readYahooWide(sql, s, opts.until, deps);
    if (y) notes.push(y);
    notes.push(await syncRotation(sql, now()));
    s.note = null;
  } catch (e) {
    s.note = e instanceof Error ? e.message.slice(0, 200) : "unknown";
    notes.push(`failed: ${s.note}`);
  }
  s.runningUntil = null;
  await saveState(sql, s, now());
  return { note: `universe: ${notes.join("; ")}`, state: s };
}

// ------------------------------------------------------------------ what pages read (no outside request)
export type WideRow = { symbol: string; name: string; venue: Venue; mic: string; country: string | null; price: number | null; change: number | null; /** Where the previous close came from, or why there is no day change. */ changeNote?: string | null; day: string | null; source: PriceSource | null; fresh: string; noFree: boolean };
export type WidePage = { rows: WideRow[]; total: number; page: number; pages: number; pageSize: number; counts: Record<string, number>; countries: Array<{ country: string; n: number }>; lastSession: string; everySessions: number | null };

async function displayGate(sql: Sql): Promise<{ shown: boolean; checked?: boolean; every: number | null }> {
  try {
    const m = await import("./marketstack.server.ts");
    const [s, acc] = await Promise.all([m.readState(sql), m.readAccuracy(sql)]);
    const { gate, planBudget } = await import("./marketstack.ts");
    const g = gate("close", s?.display ?? "on", acc);
    return { shown: g.shown, checked: Boolean(g.checked), every: s ? planBudget(s.plan, s.cost, s.queue).catchupEverySessions : null };
  } catch {
    return { shown: false, every: null };
  }
}

type StoredRow = { symbol: string; name: string; venue: Venue; mic: string; country: string | null; price: number | null; prev_close: number | null; prev_note?: string | null; price_day: string | null; price_source: PriceSource | null; yahoo: string | null; yahoo_tries: number };
const ROW_COLUMNS = "symbol, name, venue, mic, country, price, prev_close, prev_note, price_day::text as price_day, price_source, yahoo, yahoo_tries";
function wideRowOf(r: StoredRow, g: { shown: boolean; checked?: boolean; every: number | null }, last: string, checks: PriceChecks | null = null): WideRow {
  const noFree = !r.yahoo || Number(r.yahoo_tries) >= YAHOO_TRIES;
  const day = r.price_day ? String(r.price_day).slice(0, 10) : null;
  const hidden = r.price_source === "marketstack" && !g.shown;
  // audit15: a placeholder-level close (universe-impossible, 2,207 rows) is left out like a hidden one, with why.
  const placeholder = !hidden && isPlaceholderClose(r.price == null ? null : Number(r.price));
  const price = hidden || placeholder || r.price == null ? null : Number(r.price);
  // pipeline13: a move of more than 3x from the previous close that is not shown to be a real move (an unlisted reverse
  // split: CDT 0.019 to 1.35 on 2026-12-21), or two copies of the day that disagree, leaves no day change, with why.
  // audit15: nor is a placeholder-level previous close a base for a day change (it read as thousands of percent).
  const prev = r.prev_close == null || isPlaceholderClose(Number(r.prev_close)) ? null : Number(r.prev_close);
  const guard = guardDayChange(r.symbol, price, prev, day, checks);
  const changeNote = placeholder ? PLACEHOLDER_NOTE : price == null ? guard.note : (guard.note ?? prevNoteText(r.prev_note));
  return {
    symbol: r.symbol, name: r.name, venue: r.venue, mic: r.mic, country: r.country, price,
    change: guard.change,
    changeNote,
    day: hidden ? null : day, source: hidden ? null : r.price_source, noFree,
    fresh: [freshnessText({ day, source: r.price_source, sessionsOld: day ? sessionsOld(day, last, sessionsBetween) : null, noFree, shown: g.shown, checked: g.checked ?? true, everySessions: g.every }), changeNote].filter(Boolean).join(" "),
  };
}

/**
 * One listing by its symbol, for its market page when no daily chart can be drawn (stocks6): the stored close with its
 * day and source, or the plain line saying why there is none. The site's spelling ("BRK-B") and Marketstack's ("BRK.B",
 * "SHEL.XLON") both find it. Null when the listing is not in the universe. No outside request.
 */
export async function listingRow(sql: Sql, id: string, now: number = Date.now()): Promise<WideRow | null> {
  const up = String(id ?? "").trim().toUpperCase().slice(0, 24);
  if (!up) return null;
  const rows = await sql.query<StoredRow>(`select ${ROW_COLUMNS} from universe_names where symbol = $1 or symbol = $2 or ms_symbol = $1 order by (symbol = $1) desc limit 1`, [up, up.replace(/\./g, "-")]);
  if (!rows[0]) return null;
  return wideRowOf(rows[0], await displayGate(sql), lastClosedSession(now, 15), await readPriceChecks(sql));
}

let countriesMemo: { at: number; rows: Array<{ country: string; n: number }>; counts: Record<string, number> } | null = null;

/** One page of every listing, filtered by text, venue, country and price; each row with its price's source and age. */
export async function wideDirectory(sql: Sql, input: Partial<Record<keyof WideQuery, unknown>> | null | undefined, now: number = Date.now()): Promise<WidePage> {
  const q = cleanWideQuery(input);
  const g = await displayGate(sql);
  const checks = await readPriceChecks(sql);
  const last = lastClosedSession(now, 15);
  if (!countriesMemo || now - countriesMemo.at > 30 * 60_000) {
    const [rows, counts] = await Promise.all([
      sql<{ country: string; n: number }>`select coalesce(country, '') as country, count(*)::int as n from universe_names group by 1 order by 2 desc`,
      sql<{ venue: string; n: number }>`select venue, count(*)::int as n from universe_names group by 1`,
    ]);
    countriesMemo = { at: now, rows: rows.filter((r) => r.country).map((r) => ({ country: r.country, n: Number(r.n) })), counts: Object.fromEntries(counts.map((c) => [c.venue, Number(c.n)])) };
  }
  const text = q.q.toLowerCase();
  const upper = q.q.toUpperCase();
  // The price filter reads only prices a page may show (a Marketstack close only once it has passed its comparison).
  // audit15: a placeholder-level close (PLACEHOLDER_CLOSE) is never a price a filter reads.
  const shownPrice = g.shown ? `case when price <= ${PLACEHOLDER_CLOSE} then null else price end` : `case when price_source = 'marketstack' or price <= ${PLACEHOLDER_CLOSE} then null else price end`;
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (q.venue) where.push(`venue = ${p(q.venue)}`);
  if (q.country) where.push(`country = ${p(q.country)}`);
  if (q.minPrice != null) where.push(`${shownPrice} >= ${p(q.minPrice)}`);
  if (q.maxPrice != null) where.push(`${shownPrice} <= ${p(q.maxPrice)}`);
  let order = "symbol";
  if (text) {
    const t = p(text);
    const u = p(upper);
    where.push(`(symbol = ${u} or symbol like ${u} || '%' or lower(name) like ${t} || '%'${text.length >= 3 ? ` or lower(name) like '%' || ${t} || '%'` : ""})`);
    order = `case when symbol = ${u} then 0 when symbol like ${u} || '%' then 1 when lower(name) like ${t} || '%' then 2 else 3 end, symbol`;
  }
  const filter = where.length ? `where ${where.join(" and ")}` : "";
  const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from universe_names ${filter}`, params);
  const total = Number(n);
  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, pages);
  const rows = await sql.query<StoredRow>(
    `select ${ROW_COLUMNS} from universe_names ${filter} order by ${order} limit ${q.pageSize} offset ${(page - 1) * q.pageSize}`,
    params,
  );
  return {
    rows: rows.map((r) => wideRowOf(r, g, last, checks)),
    total, page, pages, pageSize: q.pageSize, counts: countriesMemo.counts, countries: countriesMemo.rows, lastSession: last, everySessions: g.every,
  };
}

/** Search hits from every listing, for the search box when the site's own lists run short. */
export async function searchWide(sql: Sql, text: string, limit = 15): Promise<Array<{ symbol: string; name: string; venue: Venue; country: string | null }>> {
  const t = String(text ?? "").trim().slice(0, 40);
  if (!t) return [];
  const page = await wideDirectory(sql, { q: t, pageSize: Math.min(100, Math.max(10, limit)) }).catch(() => null);
  return (page?.rows ?? []).slice(0, limit).map((r) => ({ symbol: r.symbol, name: r.name, venue: r.venue, country: r.country }));
}

/** Counts for the health page and the hand-back: listings by venue, how many carry a price and how fresh. */
/** How long the every-stock venue counts are reused (prices move once a universe pass, about every half hour). */
export const UNIVERSE_COUNTS_TTL_MS = 15 * 60_000;

export async function universeHealth(sql: Sql, now: number = Date.now()): Promise<Record<string, unknown>> {
  try {
    const s = await readUniverseState(sql);
    const last = lastClosedSession(now, 15);
    // One pass over the 87,000 listings, worked out at most every 15 minutes for the whole site (pipeline2: the
    // header's health read asked it on every page load; store/cached-read.server.ts keeps it with its as-of time).
    const { cachedRead } = await import("./store/cached-read.server.ts");
    const { value: rows, asOf: countedAt } = await cachedRead(sql, `universe-venue-counts:${last}`, UNIVERSE_COUNTS_TTL_MS, () => sql<{ venue: string; n: number; priced: number; current: number; week: number; yahoo: number; ms: number; nofree: number }>`
      select venue, count(*)::int as n, count(price)::int as priced, count(*) filter (where price_day >= ${last}::date)::int as current,
             count(*) filter (where price_day >= ${last}::date - 7)::int as week, count(*) filter (where price_source like 'yahoo%')::int as yahoo,
             count(*) filter (where price_source = 'marketstack')::int as ms, count(*) filter (where yahoo is null or yahoo_tries >= ${YAHOO_TRIES})::int as nofree
      from universe_names group by venue order by venue`, now);
    const by = Object.fromEntries(rows.map((r) => [r.venue, { listings: Number(r.n), priced: Number(r.priced), lastSession: Number(r.current), lastWeek: Number(r.week), fromYahoo: Number(r.yahoo), fromMarketstack: Number(r.ms), noFreeSource: Number(r.nofree) }]));
    const n = (x: number) => x.toLocaleString("en-US");
    const total = rows.reduce((a, r) => a + Number(r.n), 0);
    const priced = rows.reduce((a, r) => a + Number(r.priced), 0);
    return { countedAt, on: s.on, builtDay: s.builtDay, pausedDay: s.pausedDay, pauseWhy: s.pauseWhy, today: s.today, byVenue: by, text: `Every stock: ${n(total)} listings, ${n(priced)} with a stored close (last session ${last}); Yahoo requests today ${n(s.today.requests)} of ${n(YAHOO_DAILY_MAX)}.`, note: s.note };
  } catch {
    return { text: "Every stock: the store is not set up yet (migration 0107_universe_names)." };
  }
}
