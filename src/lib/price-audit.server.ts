// Collector step "price audit" (latency round 2026-12-07; price-audit.ts says what is compared and the tolerances).
// Once a US session day, between 15:00 and 20:00 UTC on a weekday, it reads in one short pass:
//   - Yahoo's spark (query1.finance.yahoo.com, ONE request, the same reader and parser as the page's live poll) for the
//     sample below;
//   - Coinbase's last trade for BTC-USD and ETH-USD (api.exchange.coinbase.com, two requests);
//   - Pyth Pro's latest price for SPY, AAPL and EUR/USD when the site's key is set (pyth.server.ts; the key never
//     leaves that file);
//   - the ECB's USD reference rate (data-api.ecb.europa.eu, one request);
//   - the Treasury's 10-year from the stored par curve (kv "feed:macro-tsy-curve", no request);
// and writes kv "price-audit". It never changes a price, a label or a stored copy.
// Since 2026-12-07 (assets round 2) a second Yahoo spark request audits a wider sample that changes each day: one
// listing from every world exchange on the board and one from each US exchange (price-audit-wide.ts).
//
// HOSTS. Yahoo is not asked while another Yahoo reader's pause is on; a 403, 418, 429, 451 from any host goes into kv
// "data-quality-refusals" (the source watch lists it) and that host is left alone for a day. No host is tried instead.
import type { Sql } from "./db.ts";
import { barAt, checkChangeBase, checkDelayLabel, compareFix, comparePrice, compareYield, type AuditKind, type AuditRow, type PriceAudit, type Shown } from "./price-audit.ts";

export const AUDIT_KEY = "price-audit";
const TURN_KEY = "price-audit-turn";
const REFUSAL_KEY = "data-quality-refusals";
const YAHOO_PAUSES = ["cheap-refusal", "picks-refusal", "price-target-refusal"];
const REFUSED = new Set([403, 418, 429, 451]);
const DAY_MS = 86400_000;
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

/** The sample: two coins, two funds and a stock, EUR/USD, the 10-year, a stock future and gold's future. */
export const AUDIT_SAMPLE: Array<[string, AuditKind]> = [
  ["BTC-USD", "coin"], ["ETH-USD", "coin"], ["SPY", "equity"], ["QQQ", "equity"], ["AAPL", "equity"],
  ["EURUSD=X", "fx"], ["^TNX", "yield"], ["^VIX", "index"], ["ES=F", "future"], ["GC=F", "future"],
];
const PYTH_OF: Record<string, string> = { SPY: "Equity.US.SPY/USD", AAPL: "Equity.US.AAPL/USD", "EURUSD=X": "FX.EUR/USD" };

export type AuditFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type AuditDeps = {
  fetch?: AuditFetch;
  pyth?: (symbols: string[]) => Promise<Array<{ symbol: string; price: number; asOf: number }>>;
  force?: boolean;
};

class Refused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} ${status}`);
    this.host = host;
    this.status = status;
  }
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** 14:15 in Frankfurt on a day, as UTC ms (the ECB's reference rates are fixed then). */
export function ecbFixAt(day: string): number {
  const guess = Date.parse(`${day}T13:15:00Z`);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" }).format(new Date(guess)));
  return guess - (hour - 14) * 3600_000;
}

/** The New York day of a time. */
const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/** Spark rows with the minute series kept (for the bar at the ECB fix). */
export function readSparkSeries(raw: unknown): Map<string, { shown: Omit<Shown, "kind">; times: number[]; closes: Array<number | null> }> {
  type Meta = { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; regularMarketTime?: number; currentTradingPeriod?: Record<string, { start?: number; end?: number }> };
  const rows = (raw as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: Meta; timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } })?.spark?.result ?? [];
  const out = new Map<string, { shown: Omit<Shown, "kind">; times: number[]; closes: Array<number | null> }>();
  for (const row of rows) {
    const r = row.response?.[0];
    const m = r?.meta;
    const price = m?.regularMarketPrice;
    if (!row.symbol || price == null || !(price > 0)) continue;
    const prev = m?.chartPreviousClose ?? m?.previousClose ?? null;
    const windows = ["pre", "regular", "post"].flatMap((p) => {
      const w = m?.currentTradingPeriod?.[p];
      return w?.start != null && w.end != null && w.end > w.start ? [{ start: w.start * 1000, end: w.end * 1000 }] : [];
    });
    out.set(row.symbol, {
      shown: { id: row.symbol, price, prevClose: prev != null && prev > 0 ? prev : null, asOf: m?.regularMarketTime ? m.regularMarketTime * 1000 : null, windows },
      times: (r?.timestamp ?? []).map((t) => t * 1000),
      closes: r?.indicators?.quote?.[0]?.close ?? [],
    });
  }
  return out;
}

/** One pass. Returns a plain note for the collector's log. */
export async function collectPriceAudit(sql: Sql, opts: { now?: number; deps?: AuditDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const deps = opts.deps ?? {};
  const day = new Date(now).getUTCDay();
  const hour = new Date(now).getUTCHours();
  if (!deps.force) {
    if (day === 0 || day === 6 || hour < 15 || hour >= 20) return "price audit waits for a weekday 15:00-20:00 UTC";
    const turn = await sql.query(`insert into kv (key, value, at) values ('${TURN_KEY}', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '20 hours' returning key`);
    if (!turn.length) return "price audit waits its turn (once a day)";
  }
  const f: AuditFetch = deps.fetch ?? ((u, i) => fetch(u, i));
  const refusals = (await kvGet<Record<string, { status: number; at: string }>>(sql, REFUSAL_KEY).catch(() => null)) ?? {};
  const held = (host: string) => !!refusals[host] && now - Date.parse(refusals[host].at) < DAY_MS;
  let yahooHeld = held("query1.finance.yahoo.com");
  for (const k of YAHOO_PAUSES) {
    const v = await kvGet<{ at?: string; until?: string }>(sql, k).catch(() => null);
    const at = v?.at ? Date.parse(v.at) : NaN;
    if ((Number.isFinite(at) && now - at < DAY_MS) || (v?.until && Date.parse(v.until) > now)) yahooHeld = true;
  }
  const get = async (host: string, url: string): Promise<unknown> => {
    if (held(host)) return null;
    let res: Response;
    try {
      res = await f(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(host === "data-api.ecb.europa.eu" ? 25_000 : 10_000) }); // the ECB takes about 12 s on a slow day (round 5)
    } catch {
      return null;
    }
    if (REFUSED.has(res.status)) throw new Refused(host, res.status);
    if (res.status !== 200) return null;
    const text = await res.text();
    if (/^\s*</.test(text)) throw new Refused(host, res.status);
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  const notes: string[] = [];
  const refuse = async (e: unknown) => {
    if (!(e instanceof Refused)) return;
    refusals[e.host] = { status: e.status, at: new Date(now).toISOString() };
    await kvSet(sql, REFUSAL_KEY, refusals).catch(() => undefined);
    notes.push(`${e.host} turned a request down (${e.status}); not asked again for a day.`);
  };

  const rows: AuditRow[] = [];
  // 1. What the page shows: Yahoo's spark, one request, the page's own parser and rules.
  let spark = new Map<string, { shown: Omit<Shown, "kind">; times: number[]; closes: Array<number | null> }>();
  if (yahooHeld) notes.push("Yahoo is paused today, so nothing shown was audited.");
  else {
    try {
      const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${AUDIT_SAMPLE.map(([s]) => encodeURIComponent(s)).join(",")}&range=1d&interval=1m`;
      spark = readSparkSeries(await get("query1.finance.yahoo.com", url));
    } catch (e) {
      await refuse(e);
    }
  }
  const shownOf = (id: string): Shown | null => {
    const s = spark.get(id);
    const kind = AUDIT_SAMPLE.find(([x]) => x === id)?.[1];
    return s && kind ? { ...s.shown, kind } : null;
  };
  for (const [id] of AUDIT_SAMPLE) {
    const s = shownOf(id);
    if (!s) continue;
    const label = checkDelayLabel(s, now);
    if (label) rows.push(label);
    if (s.kind !== "coin" && s.kind !== "yield") rows.push(checkChangeBase(s));
  }

  // 1b. The wider daily sample (assets round 2, price-audit-wide.ts): one listing per world exchange and one per US
  // exchange, ONE more spark request; the stale-label, calendar and change-base checks.
  if (!yahooHeld) {
    try {
      const [{ wideAuditSample, checkSessionLabel }, { listedDirectory }] = await Promise.all([import("./price-audit-wide.ts"), import("./listed-directory-data.ts")]);
      const wide = wideAuditSample(nyDay(now), listedDirectory.rows);
      const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${wide.map(encodeURIComponent).join(",")}&range=1d&interval=1m`;
      const got = readSparkSeries(await get("query1.finance.yahoo.com", url));
      for (const id of wide) {
        const s = got.get(id);
        if (!s) {
          rows.push({ id, what: `${id} wider sample`, ok: false, check: "price", text: `${id}: Yahoo gave no price in the wider sample.` });
          continue;
        }
        const shown: Shown = { ...s.shown, kind: "equity" };
        rows.push(checkSessionLabel(shown, now));
        rows.push(checkChangeBase(shown));
      }
    } catch (e) {
      await refuse(e);
    }
  }

  // 2. Coins: Coinbase's last trade.
  for (const coin of ["BTC-USD", "ETH-USD"]) {
    const s = shownOf(coin);
    if (!s) continue;
    try {
      const t = (await get("api.exchange.coinbase.com", `https://api.exchange.coinbase.com/products/${coin}/ticker`)) as { price?: string; time?: string } | null;
      rows.push(comparePrice(s, { source: "Coinbase", price: t?.price != null ? Number(t.price) : null }));
    } catch (e) {
      await refuse(e);
    }
  }

  // 3. Funds, the stock and EUR/USD: Pyth Pro (the site's plan), when its key is set.
  try {
    const pyth = deps.pyth ?? (async (symbols: string[]) => {
      const { pythLatest, pythKeySet } = await import("./pyth.server.ts");
      if (!pythKeySet()) return [];
      const got = await pythLatest(symbols);
      const { PYTH_EQUITY, PYTH_FX } = await import("./pyth-feeds-data.ts");
      // "Equity.US.SPY/USD" is PYTH_EQUITY.SPY; "FX.EUR/USD" is PYTH_FX.EURUSD.
      const idOf = (sym: string) => (sym.startsWith("FX.") ? PYTH_FX[sym.slice(3).replace("/", "")] : PYTH_EQUITY[sym.replace(/^Equity\.US\./, "").replace(/\/USD$/, "")]);
      return symbols.flatMap((sym) => {
        const t = got.ticks.find((x) => x.feedId === idOf(sym));
        return t ? [{ symbol: sym, price: t.price, asOf: t.asOf }] : [];
      });
    });
    const ticks = await pyth(Object.values(PYTH_OF));
    if (!ticks.length) notes.push("Pyth Pro gave no prices (no key set or none entitled), so funds and EUR/USD were checked only for labels.");
    for (const [id, sym] of Object.entries(PYTH_OF)) {
      const s = shownOf(id);
      const t = ticks.find((x) => x.symbol === sym);
      // Two prices minutes apart are not a fair test: compared only when both were taken within two minutes.
      if (s && t && s.asOf != null && Math.abs(s.asOf - t.asOf) <= 120_000) rows.push(comparePrice(s, { source: "Pyth Pro", price: t.price }));
    }
  } catch {
    notes.push("Pyth Pro could not be read just now.");
  }

  // 4. EUR/USD at the ECB fix.
  try {
    const raw = (await get("data-api.ecb.europa.eu", "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=jsondata&detail=dataonly")) as unknown;
    const { ecbByCurrency } = await import("./data-quality.ts");
    const last = ecbByCurrency(raw).get("USD")?.at(-1) ?? null;
    const s = spark.get("EURUSD=X");
    const bar = last && s ? barAt(s.times, s.closes, ecbFixAt(last.day)) : { price: null, at: null };
    rows.push(compareFix(bar, { rate: last?.close ?? null, day: last?.day ?? null }));
  } catch (e) {
    await refuse(e);
  }

  // 5. The 10-year at the close: ^TNX's previous close vs the stored Treasury curve of that day.
  try {
    const tsy = await kvGet<{ data?: { date?: string; y10?: number | null } }>(sql, "feed:macro-tsy-curve");
    const s = shownOf("^TNX");
    // The audit runs in the New York session (15:00-20:00 UTC), when ^TNX's previous close is the session before today.
    const { previousSession } = await import("./nyse-calendar.ts");
    const prevDay = previousSession(nyDay(now));
    rows.push(compareYield({ value: s?.prevClose ?? null, day: s ? prevDay : null }, { y10: tsy?.data?.y10 ?? null, day: tsy?.data?.date ?? null }));
  } catch {
    notes.push("The 10-year could not be compared.");
  }

  const audit: PriceAudit = { at: new Date(now).toISOString(), rows, notes };
  await kvSet(sql, AUDIT_KEY, audit);
  const misses = rows.filter((r) => !r.ok);
  return `price audit: ${rows.length - misses.length} of ${rows.length} inside limits${misses.length ? `; outside: ${misses.map((m) => m.what).join(", ")}` : ""}`;
}

/** The stored audit, read only (the daily check). */
export async function loadPriceAudit(sql: Sql): Promise<PriceAudit | null> {
  return kvGet<PriceAudit>(sql, AUDIT_KEY).catch(() => null);
}
