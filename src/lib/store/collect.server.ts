// The collector's "feature store" step (feeds lane; research/models4-design.md §2). Two parts, each safe to re-run:
//
// 1. Dual-write: copies what the site's readers already keep in kv into the point-in-time store, beside the kv copy
//    (nothing is removed or changed there): the OFR stress index trail (market-wide:ofr-fsi), BIS policy rates
//    (market-wide:bis-cbpol), CFTC disaggregated positions (feed:commod-cftc) and CoinGecko 24-hour coin volumes
//    (feed:coin-supply). No outside request.
// 2. Its own small reads, at most once per UTC day each, through politeFetch (one request at a time per host): Yahoo
//    spark daily closes for the sector, country and FX series and SPY (3 requests of 20 symbols), for the 40 largest
//    coins by CoinGecko volume (2 requests), and Deribit's BTC and ETH perpetual funding for the last 3 days (2 requests).
//    A refusal (403/418/429/451 or a challenge) pauses that host for this step for 24 hours and is never worked around.
//
// Then the day's features (features.ts) are computed from the store as known now and written to features_daily.
// History comes from scripts/jobs-backfill-store.mjs (GitHub Actions runner), not from this step.
import type { Sql } from "../db.ts";
import { dayIn } from "../data-quality.ts";
import { politeFetch } from "../polite-fetch.ts";
import { FEED_UA } from "../feed-cache.server.ts";
import { monthEnds, type Reading } from "./pit.ts";
import { ensureSeries, readSeriesKnown, recordReadings, writeFeatures, type FeatureRow } from "./pit.server.ts";
import {
  cftcSeries, coinCloseSeries, coinMomentum, coinVolumeSeries, countryValueMomentum, COUNTRY_FUNDS, dailyFunding, fxCarry, FX_CURRENCIES,
  hedgingPressure, monthlyRetRv, NOT_COINS, SECTOR_FUNDS, STORE_SERIES, topByMomentum, trailingPercentile, trailingZ, volManagedWeight,
} from "./features.ts";

const DAY = 86_400_000;
const YAHOO = "query1.finance.yahoo.com";
const DERIBIT = "www.deribit.com";
const KV_STATE = "store:collect";
const REFUSED = new Set([403, 418, 429, 451]);

type State = { day?: Record<string, string>; pause?: Record<string, number> };
export type CollectDeps = { now?: number; fetch?: typeof fetch; budgetMs?: number };

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** A kept feed copy: loadFeed's { at, data } or feed-store's { v, at, data }. */
type Kept<T> = { at?: number; data?: T | null };
const keptAt = (k: Kept<unknown> | null): string | null => (k && typeof k.at === "number" && k.at > 0 ? new Date(k.at).toISOString() : null);

/** CFTC releases Tuesday's positions on Friday at 15:30 ET: the report date plus 3 days, 20:30 UTC (the later, EST, hour). */
export const cftcReleasedAt = (reportDate: string) => new Date(Date.parse(`${reportDate}T20:30:00Z`) + 3 * DAY).toISOString();

// ------------------------------------------------------------------ part 1: dual-write from kept copies

export async function dualWrite(sql: Sql): Promise<{ written: number; notes: string[] }> {
  const notes: string[] = [];
  let written = 0;
  const fsi = await kvGet<Kept<{ trail?: Array<{ date: string; value: number }> }>>(sql, "market-wide:ofr-fsi");
  const fsiAt = keptAt(fsi);
  if (fsiAt && fsi?.data?.trail?.length) written += await recordReadings(sql, { seriesId: "ofr:fsi:level-1d", readerId: "market-wide/ofr-fsi" }, fsi.data.trail.map((p) => ({ periodStart: p.date, value: p.value })), fsiAt);
  else notes.push("OFR stress index not kept yet");
  const bis = await kvGet<Kept<Array<{ area: string; rate: number; asOf: string }>>>(sql, "market-wide:bis-cbpol");
  const bisAt = keptAt(bis);
  const areas = new Set<string>([...FX_CURRENCIES.map((c) => c.bis), "US"]);
  if (bisAt && Array.isArray(bis?.data)) {
    for (const r of bis.data) if (areas.has(r.area)) written += await recordReadings(sql, { seriesId: `bis:${r.area}:policy-rate-1d`, readerId: "market-wide/bis-cbpol" }, [{ periodStart: r.asOf.slice(0, 10), value: r.rate }], bisAt);
  } else notes.push("BIS policy rates not kept yet");
  const cot = await kvGet<Kept<Array<{ code: string; date: string; openInterest: number | null; prodNet: number | null }>>>(sql, "feed:commod-cftc");
  const cotAt = keptAt(cot);
  if (cotAt && Array.isArray(cot?.data)) {
    for (const r of cot.data) {
      const rel = cftcReleasedAt(r.date.slice(0, 10));
      written += await recordReadings(sql, { seriesId: cftcSeries(r.code, "prod-net"), readerId: "commodities/cftc" }, [{ periodStart: r.date.slice(0, 10), value: r.prodNet, releasedAt: rel }], cotAt);
      written += await recordReadings(sql, { seriesId: cftcSeries(r.code, "open-interest"), readerId: "commodities/cftc" }, [{ periodStart: r.date.slice(0, 10), value: r.openInterest, releasedAt: rel }], cotAt);
    }
  } else notes.push("CFTC positions not kept yet");
  const supply = await kvGet<Kept<Record<string, { volumeUsd: number | null; updated: string | null }>>>(sql, "feed:coin-supply");
  const supplyAt = keptAt(supply);
  if (supplyAt && supply?.data && typeof supply.data === "object") {
    for (const [sym, row] of Object.entries(supply.data).slice(0, 120)) {
      if (NOT_COINS.has(sym) || row?.volumeUsd == null) continue;
      const d = (row.updated ?? supplyAt).slice(0, 10);
      written += await recordReadings(sql, { seriesId: coinVolumeSeries(sym), readerId: "coin-desk/coingecko" }, [{ periodStart: d, value: row.volumeUsd, releasedAt: row.updated }], supplyAt);
    }
  } else notes.push("CoinGecko volumes not kept yet (needs the Demo key)");
  return { written, notes };
}

// ------------------------------------------------------------------ part 2: own reads

class HostRefusedError extends Error {
  host: string;
  status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

async function getJson(url: string, deps: CollectDeps, timeoutMs = 12_000): Promise<unknown> {
  const res = await politeFetch(url, { headers: { "User-Agent": FEED_UA, Accept: "application/json" }, timeoutMs }, deps.fetch ? { fetchFn: deps.fetch as never } : {});
  const host = new URL(url).host;
  if (REFUSED.has(res.status) || res.headers.get("cf-mitigated") === "challenge") throw new HostRefusedError(host, res.status);
  if (!res.ok) throw new Error(`${host} ${res.status}`);
  return res.json();
}

/**
 * Yahoo spark answer to symbol -> [[day, close]]. The day is the one in the answer's own zone: a currency's day starts at
 * midnight in London, which from March to October is 23:00 UTC of the day before (read1).
 */
export function parseSparkDaily(json: unknown): Map<string, Array<[string, number]>> {
  const out = new Map<string, Array<[string, number]>>();
  const res = (json as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: { exchangeTimezoneName?: string }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }>; adjclose?: Array<{ adjclose?: Array<number | null> }> } }> }> } })?.spark?.result ?? [];
  for (const row of res) {
    const r = row.response?.[0];
    const ts = r?.timestamp ?? [];
    const cl = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close ?? [];
    const rows: Array<[string, number]> = [];
    ts.forEach((t, i) => {
      const c = cl[i];
      if (c == null || !Number.isFinite(c) || !(c > 0)) return;
      const d = dayIn(t * 1000, r?.meta?.exchangeTimezoneName ?? "UTC");
      if (rows.length && rows[rows.length - 1][0] === d) rows[rows.length - 1][1] = c;
      else rows.push([d, c]);
    });
    if (row.symbol && rows.length) out.set(row.symbol, rows);
  }
  return out;
}

/** Rows before today (UTC) only: today's bar is not final. */
const finalRows = (rows: Array<[string, number]>, today: string) => rows.filter(([d]) => d < today);

async function readYahoo(sql: Sql, symbols: string[], seriesOf: (s: string) => string, today: string, fetchedAt: string, deps: CollectDeps): Promise<number> {
  let written = 0;
  for (let i = 0; i < symbols.length; i += 20) {
    const chunk = symbols.slice(i, i + 20);
    const url = `https://${YAHOO}/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=1mo&interval=1d`;
    const got = parseSparkDaily(await getJson(url, deps));
    for (const s of chunk) {
      const rows = finalRows(got.get(s) ?? [], today);
      if (rows.length) written += await recordReadings(sql, { seriesId: seriesOf(s), readerId: "feature-store/yahoo" }, rows.map(([d, c]): Reading => ({ periodStart: d, value: c })), fetchedAt);
    }
  }
  return written;
}

async function readDeribit(sql: Sql, now: number, fetchedAt: string, deps: CollectDeps): Promise<number> {
  let written = 0;
  const today = new Date(now).toISOString().slice(0, 10);
  for (const coin of ["BTC", "ETH"]) {
    const j = (await getJson(`https://${DERIBIT}/api/v2/public/get_funding_rate_history?instrument_name=${coin}-PERPETUAL&start_timestamp=${now - 3 * DAY}&end_timestamp=${now}`, deps)) as { result?: Array<{ timestamp?: unknown; interest_8h?: unknown }> };
    const rows = (j?.result ?? []).filter((r) => typeof r?.timestamp === "number" && typeof r?.interest_8h === "number").map((r) => [r.timestamp as number, r.interest_8h as number] as const);
    const days = dailyFunding(rows).filter(([d]) => d < today);
    written += await recordReadings(sql, { seriesId: `deribit:${coin}-PERPETUAL:funding-8h-1d`, readerId: "feature-store/deribit" }, days.map(([d, v]) => ({ periodStart: d, value: v, releasedAt: new Date(Date.parse(`${d}T00:00:00Z`) + DAY).toISOString() })), fetchedAt);
  }
  return written;
}

// ------------------------------------------------------------------ part 3: today's features

/** Month-end close lists aligned on a common month axis (the months of `ref`), for each symbol. */
function alignMonthly(by: Record<string, Array<[string, number]>>): { months: string[]; closes: Record<string, Array<number | null>> } {
  const months = [...new Set(Object.values(by).flatMap((rows) => monthEnds(rows).map(([d]) => d.slice(0, 7))))].sort();
  const ix = new Map(months.map((m, i) => [m, i]));
  const closes: Record<string, Array<number | null>> = {};
  for (const [s, rows] of Object.entries(by)) {
    const c = new Array<number | null>(months.length).fill(null);
    for (const [d, v] of monthEnds(rows)) c[ix.get(d.slice(0, 7))!] = v;
    closes[s] = c;
  }
  return { months, closes };
}

/** The last complete month before `today` (YYYY-MM). */
const lastCompleteMonth = (today: string) => {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

export async function computeFeatures(sql: Sql, now: number): Promise<FeatureRow[]> {
  const at = new Date(now).toISOString();
  const today = at.slice(0, 10);
  const out: FeatureRow[] = [];
  // known_at (datafound stage B, D8): every row used to get the compute time, so the look-ahead check could never fire.
  // Each feature group now resets `inputsKnown`, every series it reads raises it to that series' newest known-at, and
  // its rows carry it: the time the inputs were known, never later than the compute time.
  let inputsKnown: string | null = null;
  const group = () => (inputsKnown = null);
  const readSeries = async (_sql: Sql, id: string, opts: { at?: string; from?: string }) => {
    const r = await readSeriesKnown(sql, id, opts);
    if (r.knownAt && (inputsKnown == null || Date.parse(r.knownAt) > Date.parse(inputsKnown))) inputsKnown = r.knownAt;
    return r.points;
  };
  const push = (entity: string, feature: string, value: number | null) => out.push({ entity, day: today, feature, value, knownAt: inputsKnown ?? at });
  const month = lastCompleteMonth(today);
  // sig-02 and sig-25: month-end closes known now.
  const load = async (syms: readonly string[]) => Object.fromEntries(await Promise.all(syms.map(async (s) => [s, await readSeries(sql, `yahoo:${s}:close-1d`, { at })] as const)));
  for (const [list, kind] of [[SECTOR_FUNDS, "sector"], [COUNTRY_FUNDS, "country"]] as const) {
    group();
    const { months, closes } = alignMonthly(await load(list));
    const t = months.indexOf(month);
    if (t < 0) continue;
    if (kind === "sector") {
      const top = topByMomentum(closes, t, 3);
      for (const [s, v] of Object.entries(top)) {
        push(s, "sector-mom-12-1", v.mom);
        push(s, "sector-top3", v.top ? 1 : 0);
      }
    } else {
      const vm = countryValueMomentum(closes, t, 5);
      for (const [s, v] of Object.entries(vm)) {
        push(s, "country-valmom", v.score);
        push(s, "country-top5", v.top ? 1 : 0);
      }
    }
  }
  // sig-15: SPY's weight for the month that starts after the last complete month.
  group();
  const spy = (await readSeries(sql, "yahoo:SPY:close-1d", { at })).filter(([d]) => d.slice(0, 7) <= month);
  const months = monthlyRetRv(spy);
  if (months.length && months[months.length - 1].month === month) {
    const w = volManagedWeight(months);
    if (w) {
      push("SPY", "volman-rv", w.rv);
      push("SPY", "volman-weight", w.weight);
    }
  }
  // sig-17: rates at the month-end.
  const monthEnd = `${month}-31`;
  const rateAt = async (area: string) => {
    const rows = await readSeries(sql, `bis:${area}:policy-rate-1d`, { at });
    const last = rows.filter(([d]) => d <= monthEnd).pop();
    return last ? last[1] : null;
  };
  group();
  const rates: Record<string, number | null> = {};
  for (const c of FX_CURRENCIES) rates[c.ccy] = await rateAt(c.bis);
  const carry = fxCarry(rates, await rateAt("US"));
  for (const [c, v] of Object.entries(carry)) {
    push(c, "fx-rate-gap", v.gap);
    push(c, "fx-carry-side", v.side);
  }
  // sig-04: funding percentile.
  for (const coin of ["BTC", "ETH"]) {
    group();
    const f = await readSeries(sql, `deribit:${coin}-PERPETUAL:funding-8h-1d`, { at });
    if (!f.length) continue;
    push(coin, "funding-8h", f[f.length - 1][1]);
    push(coin, "funding-pct-365", trailingPercentile(f.map(([, v]) => v)));
  }
  // sig-21: stress z.
  group();
  const fsi = await readSeries(sql, "ofr:fsi:level-1d", { at });
  if (fsi.length) push("market", "fsi-z-260", trailingZ(fsi.map(([, v]) => v)));
  // sig-19: hedging pressure per CFTC market.
  const codes = await sql<{ series_id: string }>`select distinct series_id from observations where series_id like 'cftc:%:prod-net-1w'`;
  for (const { series_id } of codes) {
    const code = series_id.split(":")[1];
    group();
    const net = await readSeries(sql, series_id, { at });
    const oi = new Map(await readSeries(sql, cftcSeries(code, "open-interest"), { at }));
    const hp = hedgingPressure(net.map(([d, v]) => ({ prodNet: v, oi: oi.get(d) ?? null })));
    if (hp) push(code, "hedging-pressure-pct-156", hp.pct);
  }
  // sig-03: coin momentum among the top 20 by 30-day dollar volume.
  group();
  const volSeries = await sql<{ series_id: string }>`select distinct series_id from observations where series_id like 'coingecko:%:volume-usd-1d'`;
  const coins: Record<string, { closes: Array<number | null>; dvol30: number | null }> = {};
  const axis: string[] = [];
  for (let k = 90; k >= 1; k--) axis.push(new Date(Date.parse(`${today}T00:00:00Z`) - k * DAY).toISOString().slice(0, 10));
  for (const { series_id } of volSeries) {
    const sym = series_id.split(":")[1];
    const vols = (await readSeries(sql, series_id, { at })).slice(-30);
    const closes = new Map(await readSeries(sql, coinCloseSeries(sym), { at, from: axis[0] }));
    if (!closes.size) continue;
    coins[sym] = { closes: axis.map((d) => closes.get(d) ?? null), dvol30: vols.length >= 20 ? vols.reduce((a, [, v]) => a + v, 0) / vols.length : null };
  }
  for (const [s, v] of Object.entries(coinMomentum(coins, axis.length - 1))) {
    push(s.toUpperCase(), "coin-mom-28", v.mom28);
    push(s.toUpperCase(), "coin-dvol-30", v.dvol30);
    push(s.toUpperCase(), "coin-top5", v.top ? 1 : 0);
  }
  return out;
}

// ------------------------------------------------------------------ the step

export async function collectFeatureStore(sql: Sql, deps: CollectDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  // The budget runs on the real clock (deps.now only dates the readings).
  const deadline = Date.now() + (deps.budgetMs ?? 25_000);
  const today = new Date(now).toISOString().slice(0, 10);
  const fetchedAt = new Date(now).toISOString();
  const state = (await kvGet<State>(sql, KV_STATE)) ?? {};
  state.day ??= {};
  state.pause ??= {};
  await ensureSeries(sql, STORE_SERIES);
  const parts: string[] = [];
  const dw = await dualWrite(sql);
  parts.push(`kept copies ${dw.written} new rows${dw.notes.length ? ` (${dw.notes.join("; ")})` : ""}`);
  const paused = (host: string) => (state.pause![host] ?? 0) > now - DAY;
  const due = (part: string, host: string) => state.day![part] !== today && !paused(host) && Date.now() < deadline - 3000;
  const run = async (part: string, host: string, fn: () => Promise<number>) => {
    if (!due(part, host)) return;
    try {
      const n = await fn();
      state.day![part] = today;
      parts.push(`${part} ${n} new rows`);
    } catch (e) {
      if (e instanceof HostRefusedError) {
        state.pause![e.host] = now;
        parts.push(`${part}: ${e.host} turned a request down; paused for a day`);
      } else parts.push(`${part} not read (${(e as Error).message.slice(0, 60)})`);
    }
  };
  await run("funds", YAHOO, () => readYahoo(sql, [...SECTOR_FUNDS, ...COUNTRY_FUNDS, "SPY", ...FX_CURRENCIES.map((c) => c.pair)], (s) => `yahoo:${s}:close-1d`, today, fetchedAt, deps));
  await run("coins", YAHOO, async () => {
    const vol = await sql<{ series_id: string; value: number }>`select distinct on (series_id) series_id, value from observations where series_id like 'coingecko:%:volume-usd-1d' order by series_id, period_start desc, revision desc`;
    const top = vol.map((r) => ({ sym: r.series_id.split(":")[1], v: Number(r.value) })).filter((r) => !NOT_COINS.has(r.sym) && /^[a-z0-9]{2,10}$/.test(r.sym)).sort((a, b) => b.v - a.v).slice(0, 40);
    return readYahoo(sql, top.map((r) => `${r.sym.toUpperCase()}-USD`), (s) => `yahoo:${s}:close-1d`, today, fetchedAt, deps);
  });
  await run("funding", DERIBIT, () => readDeribit(sql, now, fetchedAt, deps));
  // The day marks and any pause are saved as soon as the reads are done (graderfix 2026-12-09): they used to be saved
  // last, after several hundred database writes, so a run cut short there forgot a refusal and asked the host again.
  await kvPut(sql, KV_STATE, state);
  // The feature pass is database work only; it starts only with time left, else it waits for the next run.
  if (Date.now() >= deadline) return `feature store: ${[...parts, "feature values wait for the next run (out of time)"].join("; ")}`;
  const feats = await computeFeatures(sql, now);
  await writeFeatures(sql, feats);
  parts.push(`${feats.length} feature values for ${today}`);
  await kvPut(sql, KV_STATE, state);
  return `feature store: ${parts.join("; ")}`;
}
