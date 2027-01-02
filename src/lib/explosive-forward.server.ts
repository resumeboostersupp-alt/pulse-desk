// The forward records of the owner's "Explosive Moves" program: the collector step and the loader. The arithmetic
// is in explosive-forward.ts and explosive-rules.ts. Register entries 2026-12-06-explosive-h2/-h3/-h4/-h5 (five
// minute)/-h8 forward.
//
// WHO IS READ, AND WHEN. Never on a page view: the panel reads the store only.
//  - query1.finance.yahoo.com: for each stock on the session's watch list, one five-minute chart (range 1mo) and one
//    daily chart (range 6mo), one request at a time with a 1.5 s pause, between 21:30 UTC on session D and 13:00 UTC
//    on the next session, never while the breakout or exploder forward steps are reading that host. A 403, 418, 429,
//    451 or a web page is a refusal: kv "explosive-forward-refusal", no read of this host by this step for 24 hours.
//  - api.nasdaq.com: the earnings calendar for D and the session before, once each when D's stage is made, only while
//    no refusal of that host is on record (this step's own, kv "explosive-forward-nasdaq-refusal", or the site's
//    other Nasdaq readers' records "analyst-insider-refusal" and "cheap-growth-refusal").
//  - data.alpaca.markets: only when the two Alpaca keys are set, through src/lib/outside/alpaca.ts fetchChain, for the
//    40 highest on the watch list, between 21:30 and 23:59 UTC on D, honouring and writing the shared pause
//    (kv "options-alpaca-pause"; an hour after a 429, six hours after a 401 or 403, as the options collector does).
//  - futures.kraken.com and www.deribit.com: once per UTC day after 00:30 UTC, two requests each (Bitcoin, Ether),
//    a refusal pauses both for 24 hours (kv "explosive-forward-crypto-refusal").
// No retry after a refusal, no other host, no other client.
//
// STORED (kv only): "explosive-forward-stage" (the session being read), "explosive-day:<D>" (the written session:
// every watch stock's reading and outcome), "explosive-days" (the list of written sessions), "explosive-h3" (each
// stock's stored out-of-the-money call volumes and the H3 rows awaiting a grade), "explosive-h8" (each UTC day's
// crowded flag, onset, flush label and price, and the grades).
import type { Sql } from "@/lib/db";
import { lastClosedSession, nextSession, previousSession } from "./nyse-calendar.ts";
import {
  FIRST_CRYPTO_DAY,
  FIRST_SESSION,
  FORWARD_IDS,
  H2_RVOL,
  H3,
  H5,
  H8_NET,
  WATCH,
  abnormal,
  calendarSymbols,
  crowdedOn,
  dealerCallShare,
  deribitRows,
  explodeAfter,
  flushOn,
  krakenOi,
  otmCallVolume,
  stockSession,
  tallyOf,
  watchList,
  type ChainLike,
  type CoinDay,
  type ShortRow,
  type StockSession,
  type Tally,
} from "./explosive-forward.ts";

const YAHOO = "query1.finance.yahoo.com";
const NASDAQ = "api.nasdaq.com";
const KRAKEN = "futures.kraken.com";
const DERIBIT = "www.deribit.com";
const YAHOO_HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const PLAIN_HEADERS = { Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" };
export const STAGE_KEY = "explosive-forward-stage";
export const DAYS_KEY = "explosive-days";
export const DAY_PREFIX = "explosive-day:";
export const H3_KEY = "explosive-h3";
export const H8_KEY = "explosive-h8";
export const REFUSAL_KEY = "explosive-forward-refusal";
export const NASDAQ_REFUSAL_KEY = "explosive-forward-nasdaq-refusal";
export const CRYPTO_REFUSAL_KEY = "explosive-forward-crypto-refusal";
/** Other files' keys, read only (not imported: those files open the database or other hosts on import). */
const OTHER_NASDAQ_REFUSALS = ["analyst-insider-refusal", "cheap-growth-refusal"];
const ALPACA_PAUSE_KEY = "options-alpaca-pause";
const BREAKOUT_STAGE_KEY = "breakout-forward-stage";
const EXPLODER_STAGE_KEY = "exploder-forward-stage";
const SI_INDEX_KEY = "short-interest-index";
const siDateKey = (d: string) => `short-interest:${d}`;
const OPENS_UTC_MINUTE = 21 * 60 + 30;
const SHUTS_UTC_MINUTE = 13 * 60;
const CHAIN_SHUTS_UTC_MINUTE = 23 * 60 + 59;
const COOL_OFF_MS = 24 * 3600_000;
const PAUSE_MS = 1500;
const MAX_TRIES = 3;
const REFUSED = new Set([403, 418, 429, 451]);
const DECIDE_BY = "2027-12-31";

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; method?: string; body?: string }) => Promise<Response>;
export type ExplosiveDeps = {
  fetch?: Fetcher;
  pauseMs?: number;
  /** The site's stocks, normalised (dash for a class). Tests pass a small set. */
  keep?: ReadonlySet<string>;
  /** Option chains (H3, H4); null when Alpaca is not connected. Tests pass a fake. */
  chain?: ((symbol: string, day: string) => Promise<ChainLike | null>) | null;
};

type Stage = {
  day: string;
  shutsAt: string;
  list: Array<{ symbol: string; dtc: number }>;
  siDate: string | null;
  catalysts: string[] | null;
  catalystNote: string | null;
  /** Symbols read for grading only (H3 rows waiting, no longer on the list). */
  gradeOnly: string[];
  cursor: number;
  rows: Record<string, StockSession>;
  chainCursor: number;
  chains: Record<string, { otm: number; dealer: number | null; hasOi: boolean }>;
  tries: Record<string, number>;
  failed: string[];
};
export type DayRecord = { day: string; writtenAt: string; siDate: string | null; catalystNote: string | null; rows: StockSession[]; chains: Stage["chains"]; failed: string[]; skipped: string | null };
type H3Store = { values: Record<string, Array<[string, number]>>; rows: Array<{ s: string; day: string; firing: boolean; hit: boolean | null }> };
type H8Store = { days: Record<string, Record<string, CoinDay & { writtenAt: string }>>; grades: Record<string, Record<string, { hit: boolean; ret: number | null }>> };
type Refusal = { status: number; at: string; host: string };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function kvDel(sql: Sql, key: string): Promise<void> {
  await sql`delete from kv where key = ${key}`;
}

class Refused extends Error {
  readonly status: number;
  readonly host: string;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.status = status;
    this.host = host;
  }
}

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** One GET: parsed JSON on 200, null on 404/odd answers, Refused on a refusal, Error on other failures. */
async function getJson(fetcher: Fetcher, host: string, url: string, headers: Record<string, string>): Promise<unknown | null> {
  const res = await fetcher(url, { headers, signal: AbortSignal.timeout(12_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`status ${res.status}`);
  }
  return res.json();
}

const fiveUrl = (s: string) => `https://${YAHOO}/v8/finance/chart/${encodeURIComponent(s)}?interval=5m&range=1mo`;
const dailyUrl = (s: string) => `https://${YAHOO}/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=6mo`;
const calendarUrl = (d: string) => `https://${NASDAQ}/api/calendar/earnings?date=${d}`;
export const krakenOiUrl = (symbol: string, nowMs: number) => `https://${KRAKEN}/api/charts/v1/analytics/${symbol}/open-interest?since=${Math.floor(nowMs / 1000) - 400 * 86400}&interval=86400`;
export const deribitFundingUrl = (inst: string, nowMs: number) => `https://${DERIBIT}/api/v2/public/get_funding_rate_history?instrument_name=${inst}&start_timestamp=${nowMs - 9 * 86400_000}&end_timestamp=${nowMs}`;

/** The session being read and its window, or null outside every window. */
export function windowAt(nowMs: number): { day: string; opensAt: number; shutsAt: number } | null {
  const day = lastClosedSession(nowMs);
  const opensAt = Date.parse(`${day}T00:00:00Z`) + OPENS_UTC_MINUTE * 60_000;
  const shutsAt = Date.parse(`${nextSession(day)}T00:00:00Z`) + SHUTS_UTC_MINUTE * 60_000;
  return nowMs >= opensAt && nowMs < shutsAt ? { day, opensAt, shutsAt } : null;
}

async function refusedNow(sql: Sql, key: string, nowMs: number): Promise<Refusal | null> {
  const r = await kvGet<Refusal>(sql, key);
  return r && nowMs - Date.parse(r.at) < COOL_OFF_MS ? r : null;
}

/** True while another forward step is reading Yahoo for the same session. */
async function otherYahooReader(sql: Sql, nowMs: number): Promise<string | null> {
  const ex = await kvGet<{ phase?: string; shutsAt?: string }>(sql, EXPLODER_STAGE_KEY);
  if (ex && (ex.phase === "market" || ex.phase === "stocks") && ex.shutsAt && nowMs < Date.parse(ex.shutsAt)) return "the exploder forward test";
  const br = await kvGet<{ day?: string; shutsAt?: string }>(sql, BREAKOUT_STAGE_KEY);
  if (br?.day && br.shutsAt && nowMs < Date.parse(br.shutsAt)) {
    const [written] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'breakout-day' and slot = ${br.day}`.catch(() => [{ n: 1 }]);
    if (!written || written.n === 0) return "the breakout forward test";
  }
  return null;
}

let keepMemo: Promise<Set<string>> | null = null;
function siteStocks(): Promise<Set<string>> {
  keepMemo ??= Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]).then(([{ universe }, { cheapUniverse }]) => new Set([...universe.markets, ...cheapUniverse.markets].map((m) => m.s.trim().toUpperCase().replace(/[./ ]/g, "-"))));
  return keepMemo;
}

/** The watch list from the newest fully read FINRA report first seen before 14:30 UTC on D. */
async function buildList(sql: Sql, day: string, keep: ReadonlySet<string>): Promise<{ list: Stage["list"]; siDate: string | null }> {
  const index = await kvGet<{ dates?: Array<{ date: string; firstSeen: string; complete: boolean }> }>(sql, SI_INDEX_KEY);
  const cutoff = Date.parse(`${day}T14:30:00Z`);
  const usable = (index?.dates ?? []).filter((d) => d.complete && Date.parse(d.firstSeen) < cutoff).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (!usable) return { list: [], siDate: null };
  const rows = (await kvGet<Record<string, [number, number | null, number | null, number | null, number, string]>>(sql, siDateKey(usable.date))) ?? {};
  const short: ShortRow[] = Object.entries(rows).map(([symbol, r]) => ({ symbol, daysToCover: r[3], adv: r[2] }));
  return { list: watchList(short, keep), siDate: usable.date };
}

async function nasdaqRefused(sql: Sql, nowMs: number): Promise<boolean> {
  if (await refusedNow(sql, NASDAQ_REFUSAL_KEY, nowMs)) return true;
  for (const k of OTHER_NASDAQ_REFUSALS) {
    const v = await kvGet<Record<string, unknown>>(sql, k);
    if (!v) continue;
    if (v.host === NASDAQ && typeof v.at === "string" && nowMs - Date.parse(v.at) < COOL_OFF_MS) return true;
    const shared = v[NASDAQ] as { at?: string } | undefined;
    if (shared?.at && nowMs - Date.parse(shared.at) < COOL_OFF_MS) return true;
  }
  return false;
}

async function readCatalysts(sql: Sql, fetcher: Fetcher, day: string, nowMs: number): Promise<{ catalysts: string[] | null; note: string | null }> {
  if (await nasdaqRefused(sql, nowMs)) return { catalysts: null, note: `${NASDAQ} has a refusal on record; no catalyst read` };
  const out = new Set<string>();
  for (const d of [day, previousSession(day)]) {
    try {
      const syms = calendarSymbols(await getJson(fetcher, NASDAQ, calendarUrl(d), { ...YAHOO_HEADERS }));
      if (syms == null) return { catalysts: null, note: `the earnings calendar for ${d} did not read` };
      for (const s of syms) out.add(s);
    } catch (e) {
      if (e instanceof Refused) await kvSet(sql, NASDAQ_REFUSAL_KEY, { host: NASDAQ, status: e.status, at: new Date(nowMs).toISOString() });
      return { catalysts: null, note: e instanceof Error ? e.message : "calendar failed" };
    }
  }
  return { catalysts: [...out], note: null };
}

async function writeDay(sql: Sql, rec: DayRecord): Promise<void> {
  await kvSet(sql, DAY_PREFIX + rec.day, rec);
  const days = (await kvGet<string[]>(sql, DAYS_KEY)) ?? [];
  if (!days.includes(rec.day)) await kvSet(sql, DAYS_KEY, [...days, rec.day].sort());
}

// ------------------------------------------------------------------ stocks (H2, H3, H4, H5)

async function collectStocks(sql: Sql, nowMs: number, until: number, deps: ExplosiveDeps): Promise<string> {
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const win = windowAt(nowMs);
  if (!win) return "stocks wait for the close";
  if (win.day < FIRST_SESSION) return `stocks start with the session of ${FIRST_SESSION}`;
  const days = (await kvGet<string[]>(sql, DAYS_KEY)) ?? [];
  if (days.includes(win.day)) return `stocks: ${win.day} already written`;
  const refusal = await refusedNow(sql, REFUSAL_KEY, nowMs);
  if (refusal) return `stocks paused for a day: ${refusal.host} refused (${refusal.status}) at ${refusal.at}`;
  // Another reader of the prices' host holds up the prices only: the chains come from another one.
  const other = await otherYahooReader(sql, nowMs);

  let stage = await kvGet<Stage>(sql, STAGE_KEY);
  if (!stage || stage.day !== win.day) {
    if (stage && !days.includes(stage.day) && stage.day < win.day) {
      await writeDay(sql, { day: stage.day, writtenAt: new Date(nowMs).toISOString(), siDate: stage.siDate, catalystNote: stage.catalystNote, rows: [], chains: {}, failed: [], skipped: "not finished before the next session opened" });
    }
    const keep = deps.keep ?? (await siteStocks());
    const { list, siDate } = await buildList(sql, win.day, keep);
    const cat = list.length ? await readCatalysts(sql, fetcher, win.day, nowMs) : { catalysts: null, note: "no watch list" };
    const h3 = (await kvGet<H3Store>(sql, H3_KEY)) ?? { values: {}, rows: [] };
    const onList = new Set(list.map((x) => x.symbol));
    const gradeOnly = [...new Set(h3.rows.filter((r) => r.hit == null && !onList.has(r.s)).map((r) => r.s))];
    stage = { day: win.day, shutsAt: new Date(win.shutsAt).toISOString(), list, siDate, catalysts: cat.catalysts, catalystNote: cat.note, gradeOnly, cursor: 0, rows: {}, chainCursor: 0, chains: {}, tries: {}, failed: [] };
    await kvSet(sql, STAGE_KEY, stage);
    if (!list.length) {
      await writeDay(sql, { day: win.day, writtenAt: new Date(nowMs).toISOString(), siDate, catalystNote: cat.note, rows: [], chains: {}, failed: [], skipped: "no stored FINRA report gave a watch list" });
      await kvDel(sql, STAGE_KEY);
      return `stocks: ${win.day} skipped (no watch list)`;
    }
  }

  // Chains (H3, H4) for the 40 highest, on D's evening only, and BEFORE the price reads (proof41). They came after them until
  // 2027-01-02, and no stored session has a chain. The chains' window shuts at 23:59 UTC; the prices have until 13:00 UTC of the
  // next session, so the reads with the short window go first. Whether the order was the only cause shows in this step's note.
  let chainNote = "";
  const chainShuts = Date.parse(`${stage.day}T00:00:00Z`) + CHAIN_SHUTS_UTC_MINUTE * 60_000;
  const chainFn = deps.chain === undefined ? await alpacaChain(sql, nowMs) : deps.chain;
  const chainList = stage.list.slice(0, WATCH.chainSize).map((x) => x.symbol);
  if (chainFn && nowMs < chainShuts) {
    while (stage.chainCursor < chainList.length && Date.now() < until) {
      const s = chainList[stage.chainCursor];
      try {
        const chain = await chainFn(s, stage.day);
        if (chain) {
          stage.chains[s] = { otm: otmCallVolume(chain, stage.day), dealer: dealerCallShare(chain, null, stage.day), hasOi: chain.contracts.some((c) => c.type === "C" && c.openInterest != null) };
        }
      } catch (e) {
        chainNote = `; chains stopped: ${e instanceof Error ? e.message : "failed"}`;
        stage.chainCursor = chainList.length;
        break;
      }
      stage.chainCursor++;
    }
  } else chainNote = chainFn ? "; chains: past their window" : "; chains: Alpaca not connected (H3 and H4 not collecting)";

  if (other) {
    await kvSet(sql, STAGE_KEY, stage);
    return `stocks wait: ${other} is reading the same host; chains ${stage.chainCursor} of ${chainList.length}${chainNote}`;
  }

  const h3 = (await kvGet<H3Store>(sql, H3_KEY)) ?? { values: {}, rows: [] };
  const catalysts = stage.catalysts ? new Set(stage.catalysts) : null;
  const order = [...stage.list.map((x) => x.symbol), ...stage.gradeOnly];
  let read = 0;
  let refusedBy: Refused | null = null;
  while (stage.cursor < order.length && Date.now() < until) {
    const s = order[stage.cursor];
    const dtc = stage.list.find((x) => x.symbol === s)?.dtc ?? null;
    try {
      const daily = await getJson(fetcher, YAHOO, dailyUrl(s), YAHOO_HEADERS);
      await sleep(deps.pauseMs ?? PAUSE_MS);
      if (dtc != null) {
        const five = await getJson(fetcher, YAHOO, fiveUrl(s), YAHOO_HEADERS);
        stage.rows[s] = stockSession(s, dtc, catalysts ? catalysts.has(s) : null, five, daily, stage.day);
        await sleep(deps.pauseMs ?? PAUSE_MS);
      }
      // Grade this stock's H3 rows whose 21 later sessions are in.
      for (const r of h3.rows) if (r.s === s && r.hit == null) r.hit = explodeAfter(daily, r.day, H3.horizon, stage.day);
      stage.cursor++;
      read++;
    } catch (e) {
      if (e instanceof Refused) {
        refusedBy = e;
        break;
      }
      stage.tries[s] = (stage.tries[s] ?? 0) + 1;
      if (stage.tries[s] >= MAX_TRIES) {
        stage.failed.push(s);
        stage.cursor++;
      } else break;
    }
  }
  await kvSet(sql, H3_KEY, h3);
  if (refusedBy) {
    await kvSet(sql, REFUSAL_KEY, { status: refusedBy.status, at: new Date(nowMs).toISOString(), host: refusedBy.host });
    await kvSet(sql, STAGE_KEY, stage);
    return `stocks stopped: ${refusedBy.message}; no reads of ${refusedBy.host} for a day`;
  }

  const pricesDone = stage.cursor >= order.length;
  const chainsDone = !chainFn || nowMs >= chainShuts || stage.chainCursor >= chainList.length;
  if (!(pricesDone && chainsDone)) {
    await kvSet(sql, STAGE_KEY, stage);
    return `stocks: ${stage.day} read ${read} this run, ${stage.cursor} of ${order.length}${chainFn ? `, chains ${stage.chainCursor} of ${chainList.length}` : ""}${chainNote}`;
  }
  // H3 rows for this session from the chains read, with each stock's own earlier values.
  for (const [s, c] of Object.entries(stage.chains)) {
    const earlier = (h3.values[s] ?? []).filter(([d]) => d < stage.day).map(([, v]) => v);
    const ab = abnormal(c.otm, earlier);
    if (ab != null) h3.rows.push({ s, day: stage.day, firing: ab, hit: null });
    h3.values[s] = [...(h3.values[s] ?? []).filter(([d]) => d !== stage.day), [stage.day, c.otm] as [string, number]].slice(-H3.history - 5);
  }
  await kvSet(sql, H3_KEY, h3);
  await writeDay(sql, { day: stage.day, writtenAt: new Date(nowMs).toISOString(), siDate: stage.siDate, catalystNote: stage.catalystNote, rows: Object.values(stage.rows), chains: stage.chains, failed: stage.failed, skipped: null });
  await kvDel(sql, STAGE_KEY);
  return `stocks: ${stage.day} written, ${Object.keys(stage.rows).length} stocks, ${Object.keys(stage.chains).length} chains${chainNote}`;
}

/** The Alpaca chain reader behind the shared pause, or null when the keys are not set. */
async function alpacaChain(sql: Sql, nowMs: number): Promise<((symbol: string, day: string) => Promise<ChainLike | null>) | null> {
  const { alpacaKeys, fetchChain, AlpacaRefused } = await import("./outside/alpaca.ts");
  const keys = alpacaKeys();
  if (!keys) return null;
  const pause = await kvGet<{ until: string }>(sql, ALPACA_PAUSE_KEY);
  if (pause && Date.parse(pause.until) > nowMs) return null;
  return async (symbol, day) => {
    try {
      const got = await fetchChain(symbol, keys, day);
      return got ? got.chain : null;
    } catch (e) {
      if (e instanceof AlpacaRefused) {
        const ms = e.status === 429 ? 3600_000 : 6 * 3600_000;
        await kvSet(sql, ALPACA_PAUSE_KEY, { status: e.status, at: new Date(nowMs).toISOString(), until: new Date(nowMs + ms).toISOString() });
      }
      throw e;
    }
  };
}

// ------------------------------------------------------------------ crypto (H8)

const COINS: Array<[string, string, string]> = [["BTC", "PF_XBTUSD", "BTC-PERPETUAL"], ["ETH", "PF_ETHUSD", "ETH-PERPETUAL"]];
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoDay(Date.parse(`${d}T00:00:00Z`) + n * 86400_000);

async function collectCrypto(sql: Sql, nowMs: number, deps: ExplosiveDeps): Promise<string> {
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const minute = new Date(nowMs).getUTCHours() * 60 + new Date(nowMs).getUTCMinutes();
  if (minute < 30) return "coins wait until 00:30 UTC";
  const day = addDays(isoDay(nowMs), -1);
  if (day < FIRST_CRYPTO_DAY) return `coins start with the UTC day ${FIRST_CRYPTO_DAY}`;
  const store = (await kvGet<H8Store>(sql, H8_KEY)) ?? { days: {}, grades: {} };
  if (store.days[day]) return `coins: ${day} already written`;
  const refusal = await refusedNow(sql, CRYPTO_REFUSAL_KEY, nowMs);
  if (refusal) return `coins paused for a day: ${refusal.host} refused (${refusal.status})`;
  const written: Record<string, CoinDay & { writtenAt: string }> = {};
  const series: Record<string, Map<string, number>> = {};
  try {
    for (const [coin, kr, inst] of COINS) {
      const oi = krakenOi(await getJson(fetcher, KRAKEN, krakenOiUrl(kr, nowMs), PLAIN_HEADERS));
      await sleep(deps.pauseMs ?? PAUSE_MS);
      const hours = deribitRows(await getJson(fetcher, DERIBIT, deribitFundingUrl(inst, nowMs), PLAIN_HEADERS));
      await sleep(deps.pauseMs ?? PAUSE_MS);
      series[coin] = oi;
      const crowded = crowdedOn(hours, day);
      const before = crowdedOn(hours, addDays(day, -1));
      const end = Date.parse(`${day}T00:00:00Z`) + 86400_000;
      const px = hours.find(([t]) => t >= end && t - end <= 2 * 3600_000)?.[2] ?? null;
      written[coin] = { crowded, onset: crowded == null || before == null ? null : crowded && !before, flush: flushOn(oi, day), price: Number.isFinite(px) ? px : null, writtenAt: new Date(nowMs).toISOString() };
    }
  } catch (e) {
    if (e instanceof Refused) {
      await kvSet(sql, CRYPTO_REFUSAL_KEY, { status: e.status, at: new Date(nowMs).toISOString(), host: e.host });
      return `coins stopped: ${e.message}; no reads for a day`;
    }
    return `coins: a read failed (${e instanceof Error ? e.message : "unknown"}), tried again next run`;
  }
  store.days[day] = written;
  // Grade each earlier day whose 7 following days are labelled: a flush on d+1..d+7, price d -> d+7.
  let graded = 0;
  for (const d of Object.keys(store.days)) {
    if (store.grades[d] || addDays(d, 7) > day) continue;
    const g: Record<string, { hit: boolean; ret: number | null }> = {};
    for (const [coin] of COINS) {
      const oi = series[coin];
      let hit = false;
      for (let k = 1; k <= 7; k++) if (flushOn(oi, addDays(d, k)) === true) hit = true;
      const p0 = store.days[d]?.[coin]?.price ?? null;
      const p7 = store.days[addDays(d, 7)]?.[coin]?.price ?? null;
      g[coin] = { hit, ret: p0 && p7 ? p7 / p0 - 1 : null };
    }
    store.grades[d] = g;
    graded++;
  }
  await kvSet(sql, H8_KEY, store);
  return `coins: ${day} written${graded ? `, ${graded} day(s) graded` : ""}`;
}

// ------------------------------------------------------------------ the step

/** One collector run: the coins once a UTC day, then the stocks' session reads. Returns a plain note. */
export async function collectExplosiveForward(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: ExplosiveDeps } = {}): Promise<string> {
  const nowMs = (opts.now ?? new Date()).getTime();
  const until = Date.now() + (opts.budgetMs ?? 20_000);
  const deps = opts.deps ?? {};
  const a = await collectCrypto(sql, nowMs, deps).catch((e) => `coins failed: ${e instanceof Error ? e.message : "unknown"}`);
  const b = await collectStocks(sql, nowMs, until, deps);
  return `explosive forward: ${a}; ${b}`;
}

// ------------------------------------------------------------------ loader

export type ExplosiveForwardView = {
  sessions: number;
  skipped: number;
  latest: string | null;
  watchSize: number | null;
  cryptoDays: number;
  tallies: Tally[];
  notes: string[];
};

export function tallies(dayRecs: readonly DayRecord[], h3: H3Store, h8: H8Store, todayIso: string): Tally[] {
  const rows = dayRecs.flatMap((d) => d.rows);
  const late = todayIso >= DECIDE_BY;
  const decide = (n: number) => (late ? 0 : n);
  const h2Rows = rows.filter((r) => r.ex != null);
  const fire2 = h2Rows.filter((r) => r.catalyst === true && r.rvol5 != null && r.rvol5 > H2_RVOL);
  const rest2 = h2Rows.filter((r) => !fire2.includes(r));
  const gaps = rows.filter((r) => r.gap != null && r.gap >= H5.gap && r.rvol5 != null && r.ret935 != null);
  const hi = gaps.filter((r) => (r.rvol5 as number) >= H5.high);
  const lo = gaps.filter((r) => (r.rvol5 as number) < H5.low);
  const g3 = h3.rows.filter((r) => r.hit != null);
  const chainsRead = dayRecs.reduce((a, d) => a + Object.keys(d.chains ?? {}).length, 0);
  const oiRead = dayRecs.reduce((a, d) => a + Object.values(d.chains ?? {}).filter((c) => c.hasOi).length, 0);
  const h8Rows: Array<{ onset: boolean; hit: boolean; ret: number | null }> = [];
  for (const [d, g] of Object.entries(h8.grades)) for (const [coin, x] of Object.entries(g)) {
    const onset = h8.days[d]?.[coin]?.onset;
    if (onset == null) continue;
    h8Rows.push({ onset, hit: x.hit, ret: x.ret });
  }
  return [
    tallyOf(FORWARD_IDS.h2, "H2: heavily shorted + earnings day + first 5 minutes on 2x volume -> EXPLODE_1D that day", fire2.map((r) => ({ hit: r.ex === true, net: r.ret935 != null && r.cost != null ? r.ret935 - r.cost : null })), rest2.map((r) => ({ hit: r.ex === true })), decide(100), "Decided at 100 firings or 2027-12-31. After-cost figure: 09:35 to the close, long."),
    tallyOf(FORWARD_IDS.h3, "H3: abnormal short-dated out-of-the-money call volume -> EXPLODE_1D within 21 sessions", g3.filter((r) => r.firing).map((r) => ({ hit: r.hit === true, net: null })), g3.filter((r) => !r.firing).map((r) => ({ hit: r.hit === true })), decide(60), `Decided at 60 firings or 2027-12-31. ${chainsRead} chains stored so far.`, chainsRead > 0),
    tallyOf(FORWARD_IDS.h4, "H4: dealer call delta above 7.5% of shares -> beats the average over 22 sessions", [], [], decide(30), oiRead ? `${oiRead} chains with open interest stored; shares outstanding are not yet joined, so the share is not computed.` : "Not measurable with the site's free feeds: the Alpaca chain carries no open interest and Cboe refuses this machine.", false),
    tallyOf(FORWARD_IDS.h5, "H5 (five-minute): gap-ups of 4%+ whose first 5 minutes ran 3x+ volume -> rise 09:35 to close", hi.map((r) => ({ hit: (r.ret935 as number) > 0, net: r.cost != null ? (r.ret935 as number) - r.cost : null })), lo.map((r) => ({ hit: (r.ret935 as number) > 0 })), decide(60), `Compared with ${lo.length} low-volume gap-ups (under 1.5x). Decided at 60 in each group or 2027-12-31; the registered decision is a Welch t test of the difference.`),
    tallyOf(FORWARD_IDS.h8, "H8: crowded-long onset -> CRYPTO_FLUSH within 7 days (Bitcoin, Ether)", h8Rows.filter((r) => r.onset).map((r) => ({ hit: r.hit, net: H8_NET(r.ret) })), h8Rows.filter((r) => !r.onset).map((r) => ({ hit: r.hit })), todayIso >= "2028-06-30" ? 0 : 30, "Decided at 30 onsets or 2028-06-30. After-cost figure: the implied 7-day short."),
  ];
}

export async function loadExplosiveForward(sqlIn?: Sql, now: Date = new Date()): Promise<ExplosiveForwardView> {
  const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
  // Two reads in all (speed round 2026-12-07; it was one read per stored day, one after another): the day list, then
  // every day record, both stores and the three pause records together.
  const days = (await kvGet<string[]>(sql, DAYS_KEY)) ?? [];
  const pauses = [[REFUSAL_KEY, "Yahoo"], [NASDAQ_REFUSAL_KEY, "Nasdaq"], [CRYPTO_REFUSAL_KEY, "Kraken/Deribit"]] as const;
  const keys = [...days.map((d) => DAY_PREFIX + d), H3_KEY, H8_KEY, ...pauses.map(([k]) => k)];
  const got = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  const by = new Map(got.map((r) => [r.key, r.value]));
  const read = <T,>(k: string): T | null => (by.has(k) ? asJson<T>(by.get(k)) : null);
  const recs: DayRecord[] = [];
  for (const d of days) {
    const r = read<DayRecord>(DAY_PREFIX + d);
    if (r) recs.push(r);
  }
  const h3 = read<H3Store>(H3_KEY) ?? { values: {}, rows: [] };
  const h8 = read<H8Store>(H8_KEY) ?? { days: {}, grades: {} };
  const notes: string[] = [];
  for (const [k, label] of pauses) {
    const r = read<Refusal>(k);
    if (r && now.getTime() - Date.parse(r.at) < COOL_OFF_MS) notes.push(`${label} reads paused after a ${r.status} at ${r.at.slice(0, 16)}Z.`);
  }
  const written = recs.filter((r) => !r.skipped);
  return {
    sessions: written.length,
    skipped: recs.length - written.length,
    latest: written.length ? written[written.length - 1].day : null,
    watchSize: written.length ? written[written.length - 1].rows.length : null,
    cryptoDays: Object.keys(h8.days).length,
    tallies: tallies(recs, h3, h8, now.toISOString().slice(0, 10)),
    notes,
  };
}

