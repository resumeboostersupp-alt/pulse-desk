// The daily data-quality report (data-quality.ts says what is checked and why). Collector step "data quality": at most
// once every 20 hours it reads, in one short pass:
//   - Coinbase daily candles for BTC, ETH and SOL (api.exchange.coinbase.com) and Yahoo's daily chart for the same coins;
//   - the ECB's reference rates for USD, GBP, JPY and CHF (data-api.ecb.europa.eu, one request) and Yahoo's daily
//     chart for EURUSD=X, EURGBP=X, EURJPY=X and EURCHF=X;
//   - Alpaca's IEX snapshots for SPY, QQQ, AAPL, MSFT and NVDA (data.alpaca.markets, one request, only when the two
//     Alpaca keys are set and its shared pause "options-alpaca-pause" is not on) and Yahoo's daily chart for the same;
//   - Yahoo's daily chart for each stock whose announced split (kv "catalysts-macro", the catalysts reader's Nasdaq split
//     calendar) fell in the last 30 days, at most SPLITS_PER_PASS a pass;
// then counts stale financials from the stored figures (financials-fresh.server.ts) and writes kv "data-quality".
//
// HOSTS. Yahoo is asked one request at a time with a 400 ms pause, and not at all while another Yahoo reader's day
// pause is on ("cheap-refusal", "picks-refusal", "price-target-refusal"). A 403, 418, 429, 451 or a web page from any host
// is written to kv "data-quality-refusals" ({ host: { status, at } }) and that host is left alone for a day (the source
// watch lists the record). No other host is tried in its place.
import type { Sql } from "./db.ts";
import { agree, alpacaDays, coinbaseDays, ecbByCurrency, splitCheck, yahooDays, type AgreeRow, type QualityReport, type SplitRow } from "./data-quality.ts";
import { parseYahooDaily } from "./price-quality.ts";
import { staleFinancials } from "./financials-fresh.server.ts";

export const REPORT_KEY = "data-quality";
export const REFUSAL_KEY = "data-quality-refusals";
const TURN_KEY = "data-quality-turn";
const EVERY_MS = 20 * 3600_000;
const DAY_MS = 86400_000;
export const SPLITS_PER_PASS = 12;
const YAHOO = "query1.finance.yahoo.com";
const COINBASE = "api.exchange.coinbase.com";
const ECB = "data-api.ecb.europa.eu";
const ALPACA = "data.alpaca.markets";
const YAHOO_PAUSES = ["cheap-refusal", "picks-refusal", "price-target-refusal"];
const REFUSED = new Set([403, 418, 429, 451]);
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

export const COINS = ["BTC", "ETH", "SOL"];
export const FX: Array<[string, string]> = [["USD", "EURUSD=X"], ["GBP", "EURGBP=X"], ["JPY", "EURJPY=X"], ["CHF", "EURCHF=X"]];
export const STOCKS = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA"];

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
type Refusals = Record<string, { status: number; at: string }>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

class HostRefused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

export type QualityDeps = { fetch?: Fetcher; gapMs?: number; alpaca?: { id: string; secret: string } | null; force?: boolean };

/** One pass. Returns a plain note for the collector's log. */
export async function collectDataQuality(sql: Sql, opts: { now?: number; deps?: QualityDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const deps = opts.deps ?? {};
  if (!deps.force) {
    const turn = await sql.query(`insert into kv (key, value, at) values ('${TURN_KEY}', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '${EVERY_MS / 3600_000} hours' returning key`);
    if (!turn.length) return "data quality waits its turn (once a day)";
  }
  const f: Fetcher = deps.fetch ?? ((u, i) => fetch(u, i));
  const gap = deps.gapMs ?? 400;
  const refusals: Refusals = (await kvGet<Refusals>(sql, REFUSAL_KEY)) ?? {};
  const held = (host: string) => { const r = refusals[host]; return !!r && now - Date.parse(r.at) < DAY_MS; };
  let yahooHeld = held(YAHOO);
  for (const k of YAHOO_PAUSES) {
    const v = await kvGet<{ at?: string; until?: string }>(sql, k).catch(() => null);
    const at = v?.at ? Date.parse(v.at) : NaN;
    if ((Number.isFinite(at) && now - at < DAY_MS) || (v?.until && Date.parse(v.until) > now)) yahooHeld = true;
  }
  const notes: string[] = [];
  const get = async (host: string, url: string, headers: Record<string, string> = {}): Promise<unknown | null> => {
    if (held(host)) return null;
    try {
      const res = await f(url, { headers: { Accept: "application/json", "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(host === ECB ? 25_000 : 12_000) }); // the ECB takes about 12 s on a slow day (round 5)
      const type = res.headers.get("content-type") ?? "";
      if (REFUSED.has(res.status) || (res.ok && /text\/html/i.test(type))) {
        await res.body?.cancel().catch(() => undefined);
        throw new HostRefused(host, res.status);
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      return await res.json();
    } catch (e) {
      if (e instanceof HostRefused) {
        refusals[host] = { status: e.status, at: new Date(now).toISOString() };
        await kvSet(sql, REFUSAL_KEY, refusals);
        notes.push(`${host} refused (${e.status}); left alone for a day`);
        return null;
      }
      return null;
    }
  };
  const yahoo = async (symbol: string, range = "1mo"): Promise<unknown | null> => {
    if (yahooHeld) return null;
    const out = await get(YAHOO, `https://${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}&events=div%2Csplit`);
    if (held(YAHOO)) yahooHeld = true;
    await sleep(gap);
    return out;
  };
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  const todayNy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  const rows: AgreeRow[] = [];
  if (yahooHeld) notes.push("Yahoo is paused by one of its readers today, so nothing was compared against it");

  // Coins: Coinbase against Yahoo, the last full UTC day.
  for (const c of COINS) {
    const cb = await get(COINBASE, `https://${COINBASE}/products/${c}-USD/candles?granularity=86400`);
    await sleep(gap);
    const y = await yahoo(`${c}-USD`, "5d");
    const r = agree({ id: `coin-${c}`, label: `${c} (dollars)`, kind: "coin", a: { source: "Coinbase", days: coinbaseDays(cb) }, b: { source: "Yahoo", days: yahooDays(y) }, before: todayUtc });
    if (r) rows.push(r);
  }
  // Currencies: the ECB's fixing against Yahoo's day range.
  const ecb = ecbByCurrency(await get(ECB, `https://${ECB}/service/data/EXR/D.${FX.map(([c]) => c).join("+")}.EUR.SP00.A?lastNObservations=5&format=jsondata&detail=dataonly`));
  for (const [cur, sym] of FX) {
    const days = ecb.get(cur) ?? [];
    if (!days.length) continue;
    const r = agree({ id: `fx-${cur}`, label: `EUR/${cur}`, kind: "fx", a: { source: "ECB reference rate", days }, b: { source: "Yahoo", days: yahooDays(await yahoo(sym, "5d")) }, before: todayUtc });
    if (r) rows.push(r);
  }
  // Stocks: Alpaca's IEX daily bars against Yahoo, only with keys and no Alpaca pause.
  const keys = deps.alpaca !== undefined ? deps.alpaca : await import("./outside/alpaca.ts").then((m) => m.alpacaKeys()).catch(() => null);
  const alpacaPause = await kvGet<{ until?: string }>(sql, "options-alpaca-pause").catch(() => null);
  if (!keys) notes.push("Alpaca keys are not set, so stock closes were not compared");
  else if (alpacaPause?.until && Date.parse(alpacaPause.until) > now) notes.push("Alpaca is paused after a refusal, so stock closes were not compared");
  else {
    const snap = alpacaDays(await get(ALPACA, `https://${ALPACA}/v2/stocks/snapshots?symbols=${STOCKS.join(",")}&feed=iex`, { "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }));
    for (const s of STOCKS) {
      const days = snap.get(s);
      if (!days?.length) continue;
      const r = agree({ id: `stock-${s}`, label: s, kind: "stock", a: { source: "Alpaca (IEX)", days }, b: { source: "Yahoo", days: yahooDays(await yahoo(s, "5d")) }, before: todayNy });
      if (r) rows.push(r);
    }
  }

  // Splits announced by the catalysts reader: those passed in the last 30 days are checked, the rest are listed as waiting.
  const macro = await kvGet<{ splits?: Record<string, { date: string; ratio: string }> }>(sql, "catalysts-macro").catch(() => null);
  const kept = await kvGet<QualityReport>(sql, REPORT_KEY).catch(() => null);
  const keptSplits = new Map((kept?.splits?.rows ?? []).filter((r) => r.state === "adjusted").map((r) => [`${r.symbol}|${r.date}`, r]));
  const splitRows: SplitRow[] = [];
  let splitReads = 0;
  const from = new Date(now - 30 * DAY_MS).toISOString().slice(0, 10);
  for (const [symbol, sp] of Object.entries(macro?.splits ?? {}).sort((a, b) => (a[1].date < b[1].date ? -1 : 1))) {
    if (!sp?.date || sp.date < from) continue;
    if (sp.date > todayNy) {
      splitRows.push(splitCheck(symbol, sp, [], todayNy));
      continue;
    }
    const done = keptSplits.get(`${symbol}|${sp.date}`);
    if (done) {
      splitRows.push(done);
      continue;
    }
    if (splitReads >= SPLITS_PER_PASS || yahooHeld) {
      splitRows.push({ symbol, date: sp.date, ratio: sp.ratio, state: "waiting", jump: null, text: `${symbol}: the ${sp.ratio} split on ${sp.date} is checked on a later pass.` });
      continue;
    }
    splitReads++;
    const parsed = parseYahooDaily(await yahoo(symbol, "3mo"));
    splitRows.push(splitCheck(symbol, sp, parsed?.bars ?? [], todayNy));
  }
  if (!macro?.splits) notes.push("no split calendar is stored yet");

  let stale: QualityReport["staleFinancials"] = null;
  try {
    stale = await staleFinancials(sql, todayNy);
  } catch {
    notes.push("the stored company figures could not be read for the stale count");
  }
  const report: QualityReport = { at: new Date(now).toISOString(), agreement: { rows, notes }, splits: { rows: splitRows, notes: [] }, staleFinancials: stale };
  await kvSet(sql, REPORT_KEY, report);
  const flagged = rows.filter((r) => r.flagged).length;
  return `data quality: ${rows.length} cross-checks (${flagged} over 0.5%), ${splitRows.filter((r) => r.state !== "waiting").length} splits checked, ${stale ? `${stale.stale} stale financials of ${stale.checked}` : "stale count not read"}${notes.length ? `; ${notes.join("; ")}` : ""}`;
}

/** The last stored report, or null. */
export async function loadQualityReport(sql: Sql): Promise<QualityReport | null> {
  try {
    return await kvGet<QualityReport>(sql, REPORT_KEY);
  } catch {
    return null;
  }
}
