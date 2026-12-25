// The reader behind "Big and unusual calls today" (and puts) since Nasdaq refused the server (options2, owner
// 2026-12-14: "Yes look for another free source"). Pure parts: src/lib/options-big.ts. Survey: research/options2-sources.md.
//
// HOSTS: data.alpaca.markets (stock prices on IEX, option chain snapshots on the indicative feed, daily option bars)
// and paper-api.alpaca.markets (the contracts list: previous day's open interest), with the owner's existing key,
// server-side only. It runs inside the collector's "options flow" step while Nasdaq refuses that step's own reader.
//
// BUDGET: the most-traded underlyings first (readOrder: each one's total option volume at its last read, then the
// fixed liquid list, OCC's busiest names and ALERT_SYMBOLS), at most BIG_PER_PASS a pass inside the step's time,
// each re-read at most every 2 hours in market hours and once more after the close for final volumes. About 1 + 3 to
// 6 requests an underlying; the free plan allows 200 a minute. The stored table says how many were read of how many.
//
// REFUSALS: a 401/403/429 from the chain snapshots pauses every Alpaca chain read (kv "options-alpaca-pause", shared
// with the chain view and the options step) and ends the pass. A refusal from the contracts host pauses only open
// interest ("options-alpaca-oi-pause"). A 403 on the bars pauses only the averages ("options-big-bars-pause", 24 h),
// so a plan gap there never stops the chains; a 401 or 429 there pauses everything. No retry, no other host or client.
//
// STORAGE (DB-light): kv "options-big-today" (the table: one read per page load), kv "options-big-rank" (each
// underlying's last total option volume, for the order). Display only; no estimates rows, no test.
import type { Sql } from "./db.ts";
import { isMarketOpen, newYorkNow } from "./nyse-calendar.ts";
import { AlpacaRefused, alpacaKeys, fetchStockSnapshots, type AlpacaKeys } from "./outside/alpaca.ts";
import { fetchChainPages, parseContractsPage, withOpenInterest, type LiveContract } from "./outside/alpaca-options.ts";
import { volumeDay } from "./options-flow.ts";
import { addDays, averageOf, barsUrl, BIG_RULE, BIG_SOURCE_LABEL, BIG_VERSION, bigRows, candidateIds, contractsRangeUrl, parseBarsPage, priorSessions, readOrder, type BigRow, type DayVolume } from "./options-big.ts";

export const BIG_KEY = "options-big-today";
export const RANK_KEY = "options-big-rank";
export const PAUSE_KEY = "options-alpaca-pause";
export const OI_PAUSE_KEY = "options-alpaca-oi-pause";
export const BARS_PAUSE_KEY = "options-big-bars-pause";
export const BIG_PER_PASS = 8;
export const BIG_PASS_MS = 25_000;
const EVERY_OPEN_MS = 2 * 3600_000;
/** The fixed liquid list (the same names the Nasdaq reader's register entry fixed). */
export const BIG_SEED = ["SPY", "QQQ", "IWM", "AAPL", "NVDA", "TSLA", "AMZN", "MSFT", "META", "AMD", "PLTR", "SOFI", "GOOGL", "AVGO", "NFLX"];

type Pause = { status: number; at: string; until: string };
const pauseMs = (status: number) => (status === 429 ? 3600_000 : 6 * 3600_000);
const BARS_PAUSE_MS = 24 * 3600_000;

export type BigEntry = {
  symbol: string;
  readAt: string;
  /** The session whose volumes these are. */
  day: string;
  /** Read after that session's close settled: volumes final. */
  final: boolean;
  spot: number;
  spotAt: number | null;
  contracts: number;
  truncated: boolean;
  callVolume: number;
  putVolume: number;
  callPremium: number;
  putPremium: number;
  oi: "read" | "paused" | "not answered";
  avg: "read" | "paused" | "not answered" | "none traded";
  rows: BigRow[];
};
export type BigToday = { builtAt: string; version: string; source: string; ranked: number; read: number; symbols: Record<string, BigEntry>; lastPass: string | null };
export type BigDeps = { fetch?: typeof fetch; keys?: AlpacaKeys | null; seed?: string[]; perPass?: number };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const active = (p: Pause | null, nowMs: number) => (p && Date.parse(p.until) > nowMs ? p : null);
const pauseOf = (status: number, now: Date, ms: number): Pause => ({ status, at: now.toISOString(), until: new Date(now.getTime() + ms).toISOString() });

async function getJson(url: string, keys: AlpacaKeys, fetchImpl: typeof fetch): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: { Accept: "application/json", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, signal: AbortSignal.timeout(12_000) });
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new AlpacaRefused(res.status);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res.json();
}

/** The seed list: the fixed liquid list, OCC's busiest stocks (when stored) and ALERT_SYMBOLS. */
async function seedList(sql: Sql, extra: string[]): Promise<string[]> {
  const board = await kvGet<{ active?: Array<{ symbol: string; stock?: boolean }> }>(sql, "options-board").catch(() => null);
  const busiest = (board?.active ?? []).filter((r) => r.stock !== false).slice(0, 10).map((r) => r.symbol);
  return [...BIG_SEED, ...busiest, ...extra];
}

/** Whether an underlying is due: not read for this session, older than 2 hours in market hours, or read before the close settled. */
function due(e: BigEntry | undefined, vDay: string, open: boolean, nowMs: number): boolean {
  if (!e || e.day !== vDay) return true;
  if (open) return nowMs - Date.parse(e.readAt) >= EVERY_OPEN_MS;
  return !e.final;
}

/** Final volumes: the market is shut and, on a session day, at least 20 minutes after the 16:00 close (trades are 15 minutes late). */
function finalAt(nowMs: number, vDay: string): boolean {
  if (isMarketOpen(nowMs)) return false;
  const ny = newYorkNow(nowMs);
  return !(ny.day === vDay && ny.minute < 16 * 60 + 20);
}

/** One pass. Returns a plain note for the Record tab. */
export async function collectBigOptions(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: BigDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const deps = opts.deps ?? {};
  const keys = deps.keys === undefined ? alpacaKeys() : deps.keys;
  if (!keys) return "options big: no Alpaca keys on this server; nothing read";
  const paused = active(await kvGet<Pause>(sql, PAUSE_KEY), nowMs);
  if (paused) return `options big: Alpaca paused until ${paused.until.slice(0, 16)}Z after a ${paused.status}`;
  const fetchImpl = deps.fetch ?? fetch;
  const until = Date.now() + Math.max(0, Math.min(opts.budgetMs ?? BIG_PASS_MS, BIG_PASS_MS));
  const extra = typeof process !== "undefined" ? (process.env.ALERT_SYMBOLS ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [];
  const rank = (await kvGet<{ totals: Record<string, number> }>(sql, RANK_KEY)) ?? { totals: {} };
  const order = readOrder(rank.totals, deps.seed ?? (await seedList(sql, extra)));
  const today = (await kvGet<BigToday>(sql, BIG_KEY)) ?? { builtAt: now.toISOString(), version: BIG_VERSION, source: BIG_SOURCE_LABEL, ranked: 0, read: 0, symbols: {}, lastPass: null };
  const vDay = volumeDay(nowMs);
  const nyToday = newYorkNow(nowMs).day;
  const open = isMarketOpen(nowMs);
  const todo = order.filter((s) => due(today.symbols[s], vDay, open, nowMs)).slice(0, deps.perPass ?? BIG_PER_PASS);
  const readNow = (): number => Object.values(today.symbols).filter((e) => e.day === vDay).length;
  if (!todo.length) return `options big: all ${order.length} ranked underlyings up to date (${readNow()} read for ${vDay})`;

  let oiPause = active(await kvGet<Pause>(sql, OI_PAUSE_KEY), nowMs);
  let barsPause = active(await kvGet<Pause>(sql, BARS_PAUSE_KEY), nowMs);
  const sessions = priorSessions(vDay, BIG_RULE.avgSessions);
  const readAt = now.toISOString();
  const final = finalAt(nowMs, vDay);
  let read = 0;
  let odd = 0;
  let stopped = "";
  try {
    const quotes = new Map((await fetchStockSnapshots(todo, keys, fetchImpl)).map((q) => [q.id, q]));
    for (const symbol of todo) {
      if (Date.now() >= until) break;
      const q = quotes.get(symbol);
      if (!q || !(q.price > 0)) {
        odd++;
        continue;
      }
      const spot = q.price;
      const got = await fetchChainPages({ symbol, spot, from: nyToday, until: addDays(nyToday, BIG_RULE.chainDays), band: BIG_RULE.band }, keys, BIG_RULE.chainPages, fetchImpl, 12_000, vDay);
      let contracts: LiveContract[] = got.contracts;
      if (!contracts.length) {
        odd++;
        continue;
      }
      // Open interest (previous day's), unless that host is paused.
      let oi: BigEntry["oi"] = oiPause ? "paused" : "not answered";
      if (!oiPause) {
        try {
          const map = new Map<string, { oi: number; date: string | null }>();
          let token: string | null = null;
          let pages = 0;
          let answered = false;
          do {
            const body = await getJson(contractsRangeUrl(symbol, nyToday, addDays(nyToday, BIG_RULE.chainDays), spot, BIG_RULE.band, token), keys, fetchImpl);
            if (body == null) break;
            answered = true;
            const page = parseContractsPage(body);
            for (const [k, v] of page.oi) map.set(k, v);
            token = page.next;
            pages++;
          } while (token && pages < BIG_RULE.oiPages);
          if (answered) {
            contracts = withOpenInterest(contracts, map);
            oi = "read";
          }
        } catch (e) {
          if (!(e instanceof AlpacaRefused)) throw e;
          oiPause = pauseOf(e.status, now, pauseMs(e.status));
          await kvSet(sql, OI_PAUSE_KEY, oiPause);
          oi = "paused";
        }
      }
      // The candidates' own averages from daily bars, unless the bars are paused.
      const ids = candidateIds(contracts, nyToday);
      let avg: BigEntry["avg"] = !ids.length ? "none traded" : barsPause ? "paused" : "not answered";
      let avgMap: Map<string, { mean: number; days: number }> | null = null;
      if (ids.length && !barsPause) {
        try {
          const bars = new Map<string, DayVolume[]>();
          let token: string | null = null;
          let pages = 0;
          let answered = false;
          do {
            const body = await getJson(barsUrl(ids, sessions[sessions.length - 1], sessions[0], token), keys, fetchImpl);
            if (body == null) break;
            answered = true;
            const page = parseBarsPage(body);
            for (const [k, v] of page.bars) bars.set(k, [...(bars.get(k) ?? []), ...v]);
            token = page.next;
            pages++;
          } while (token && pages < BIG_RULE.barsPages);
          if (answered && !token) {
            avgMap = new Map(ids.map((id) => [id, averageOf(bars.get(id) ?? [], sessions)]));
            avg = "read";
          }
        } catch (e) {
          if (!(e instanceof AlpacaRefused)) throw e;
          if (e.status !== 403) throw e; // 401/429: the key or the rate, which pauses everything below
          barsPause = pauseOf(e.status, now, BARS_PAUSE_MS);
          await kvSet(sql, BARS_PAUSE_KEY, barsPause);
          avg = "paused";
        }
      }
      const rows = bigRows(symbol, contracts, spot, nyToday, readAt, avgMap);
      const sum = (t: "C" | "P", f: (c: LiveContract) => number) => contracts.filter((c) => c.type === t).reduce((a, c) => a + f(c), 0);
      const prem = (c: LiveContract) => {
        const m = c.bid != null && c.ask != null && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : c.last;
        return m != null && m > 0 ? c.volume * m * 100 : 0;
      };
      today.symbols[symbol] = {
        symbol,
        readAt,
        day: vDay,
        final,
        spot,
        spotAt: q.asOf,
        contracts: contracts.length,
        truncated: got.truncated,
        callVolume: sum("C", (c) => c.volume),
        putVolume: sum("P", (c) => c.volume),
        callPremium: Math.round(sum("C", prem)),
        putPremium: Math.round(sum("P", prem)),
        oi,
        avg,
        rows,
      };
      rank.totals[symbol] = today.symbols[symbol].callVolume + today.symbols[symbol].putVolume;
      read++;
    }
  } catch (e) {
    if (!(e instanceof AlpacaRefused)) throw e;
    const p = pauseOf(e.status, now, pauseMs(e.status));
    await kvSet(sql, PAUSE_KEY, p);
    stopped = `, then paused: ${e.message}`;
  }
  const cutoff = nowMs - 3 * 86400_000;
  today.symbols = Object.fromEntries(Object.entries(today.symbols).filter(([, e]) => Date.parse(e.readAt) >= cutoff));
  today.builtAt = readAt;
  today.version = BIG_VERSION;
  today.source = BIG_SOURCE_LABEL;
  today.ranked = order.length;
  today.read = readNow();
  today.lastPass = `${read} read${odd ? `, ${odd} without a price or chain` : ""}${stopped}`;
  await kvSet(sql, BIG_KEY, today);
  await kvSet(sql, RANK_KEY, rank);
  return `options big: read ${today.read} of ${order.length} ranked underlyings for ${vDay} (${read} this pass${odd ? `, ${odd} without a price or chain` : ""}; Alpaca indicative feed)${stopped}`;
}

export type BigView = { today: BigToday | null; paused: string | null; oiPaused: string | null; barsPaused: string | null };

const pauseText = (p: Pause | null) => (p ? `Alpaca answered ${p.status} on ${p.at.slice(0, 16).replace("T", " ")} UTC; not asked again until ${p.until.slice(0, 16).replace("T", " ")} UTC` : null);

/** The page's view: the stored table and any pause, in one read each. */
export async function loadBigView(sql: Sql, nowMs: number = Date.now()): Promise<BigView> {
  const [today, p, oi, bars] = await Promise.all([kvGet<BigToday>(sql, BIG_KEY), kvGet<Pause>(sql, PAUSE_KEY), kvGet<Pause>(sql, OI_PAUSE_KEY), kvGet<Pause>(sql, BARS_PAUSE_KEY)]);
  return { today, paused: pauseText(active(p, nowMs)), oiPaused: pauseText(active(oi, nowMs)), barsPaused: pauseText(active(bars, nowMs)) };
}
