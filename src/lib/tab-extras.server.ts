// The Futures and Currencies tabs' extra sections: one batch per tab, from sources the site already reads.
//   prices:      Yahoo Finance daily closes (query1.finance.yahoo.com, the host the price board reads), a year of
//                them, five-minute memory per server.
//   positioning: the CFTC Commitments of Traders (publicreporting.cftc.gov, outside/cftc.ts), a day's memory.
//   yields:      the US Treasury's par yield curve (home.treasury.gov, outside/treasury-yields.ts), an hour's memory.
//   VIX:         Yahoo Finance daily closes of ^VIX (the price board's host), an hour's memory. (Until 2026-12-07 this
//                read Cboe's history file on cdn.cboe.com, a host the owner has since put on the refused list.)
//   rates:       the Bank of Canada, ECB and Bank of England (outside/central-banks.ts), and since 2026-12-07 the
//                Fed's target range from the New York Fed (it was FRED, now refused) and the Swiss, Norwegian, Swedish
//                and Australian policy rates from each bank's own service (macro-markets.server.ts, kept in kv), a day's memory.
// Which markets are shown is whatever the price board lists (market.functions.ts); the page hands over the board's
// own rows, so this file keeps no copy of that list. Never throws: a part that fails is absent and the page says so.
// Display only: nothing here feeds a prediction, pick or ranking.
//
// This module imports only relative files at load time, so its test runs it with fake readers and no network.
import { CFTC_PAGE, cotRequestUrl, marketFor, parseCotRows } from "./outside/cftc.ts";
import { cleanBars } from "./price-quality.ts";
import { fetchYieldYear, mergeRows, nyDay } from "./outside/treasury-yields.ts";
import { BANK_NAME, fetchBank, type BankData } from "./outside/central-banks.ts";
import { cftcKey, changesFrom, cotLine, futuresGroup, parseCboeCloses, rateGap, yieldCards, type Changes, type Close, type CotLine, type PolicyRate, type RateGap, type YieldCard } from "./tab-extras.ts";
import { realizedVol } from "./macro-markets.ts";

export type BoardItem = { id: string; symbol: string; name: string; feed: string };
export type ExtraRow = BoardItem & {
  changes: Changes;
  group: string;
  cot: CotLine | null;
  gap?: RateGap | null;
  /** Annualised realized volatility of the last 20 and 60 daily changes (macro-markets.ts realizedVol), or null. */
  vol20?: number | null;
  vol60?: number | null;
};
type Part<T> = { value: T; at: string } | null;
export type Section = {
  rows: ExtraRow[];
  /** When the price history was read. */
  pricesAt: string | null;
  cotAt: string | null;
  /** Rows whose history did not come back. */
  missing: string[];
  sources: { prices: string; cot: string; cotUrl: string };
};
export type FuturesExtra = Section & {
  yields: Part<YieldCard[]>;
  vix: Part<{ changes: Changes; date: string }>;
};
export type FxExtra = Section & {
  rates: Part<Partial<Record<string, PolicyRate>>>;
};

export type Deps = {
  /** A year of daily closes for one Yahoo symbol, or null. */
  closes?: (feed: string) => Promise<Close[] | null>;
  /** CFTC weeks for one contract code, oldest first. */
  cot?: (code: string, now: number) => Promise<ReturnType<typeof parseCotRows>>;
  yields?: (now: number) => Promise<Array<{ date: string; values: Record<string, number> }>>;
  /** For tests: a Cboe-style CSV of VIX closes. Without it the VIX is read from Yahoo (^VIX) like any other close. */
  vixCsv?: () => Promise<string | null>;
  bank?: (bank: "boc" | "ecb" | "boe", now: number) => Promise<BankData | null>;
  fed?: () => Promise<{ date: string; lo: number; hi: number } | null>;
  /** Policy rates beyond the three banks and the Fed (CHF, NOK, SEK, AUD), from macro-markets.server.ts. */
  moreRates?: (now: number) => Promise<Partial<Record<string, PolicyRate>>>;
  now?: () => number;
};

const MIN = 60_000;
const PRICE_MS = 5 * MIN;
const DAY_MS = 24 * 60 * MIN;
const HOUR_MS = 60 * MIN;
const YAHOO_UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

// ------------------------------------------------------------------ memory

const kept = new Map<string, { at: number; ttl: number; p: Promise<unknown> }>();
/** One shared read per key while it is fresh. A failed or empty read is kept a minute only, so it is asked again soon. */
function memo<T>(key: string, ttl: number, now: number, work: () => Promise<T>): Promise<{ value: T; at: number }> {
  const k = kept.get(key);
  if (k && now - k.at < k.ttl) return k.p as Promise<{ value: T; at: number }>;
  const p = work().then((value) => ({ value, at: now }));
  kept.set(key, { at: now, ttl, p });
  p.then(
    (r) => {
      if (r.value == null || (Array.isArray(r.value) && r.value.length === 0)) kept.set(key, { at: now, ttl: Math.min(ttl, MIN), p });
    },
    () => kept.delete(key),
  );
  return p;
}
/** For tests. */
export function forgetTabExtras(): void {
  kept.clear();
}

// ------------------------------------------------------------------ the real readers

/** A Yahoo chart answer's daily closes. */
export function yahooCloses(raw: unknown): Close[] | null {
  const result = (raw as { chart?: { result?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> } })?.chart?.result?.[0];
  const t = Array.isArray(result?.timestamp) ? (result.timestamp as unknown[]) : [];
  const c = Array.isArray(result?.indicators?.quote?.[0]?.close) ? (result.indicators.quote[0].close as unknown[]) : [];
  const out: Close[] = [];
  for (let i = 0; i < t.length; i++) {
    const ts = Number(t[i]);
    const close = c[i];
    if (Number.isFinite(ts) && typeof close === "number" && Number.isFinite(close) && close > 0) out.push({ t: ts * 1000, c: close });
  }
  // The shared bad-print filter (src/lib/price-quality.ts): repeated or out-of-order rows and one-day spikes out.
  const clean = cleanBars(out).bars;
  return clean.length >= 2 ? clean : null;
}

const realCloses = async (feed: string): Promise<Close[] | null> => {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(feed)}?interval=1d&range=1y`, {
      headers: { Accept: "application/json", "User-Agent": YAHOO_UA },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return yahooCloses(await res.json());
  } catch {
    return null;
  }
};

const realCot = async (code: string, now: number) => {
  try {
    const res = await fetch(cotRequestUrl(code, now, 1), { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return [];
    return parseCotRows(await res.json());
  } catch {
    return [];
  }
};

const realYields = async (now: number) => {
  const year = Number(nyDay(now).slice(0, 4));
  const [prev, cur] = await Promise.all([fetchYieldYear(year - 1), fetchYieldYear(year)]);
  return mergeRows(prev, cur) as Array<{ date: string; values: Record<string, number> }>;
};


const realBank = (bank: "boc" | "ecb" | "boe", now: number) => fetchBank({ bank, ecbRate: "dfr" }, now);

// The fed funds target range as the New York Fed publishes it with the effective rate (kept in kv by macro-markets.server.ts).
const realFed = async (): Promise<{ date: string; lo: number; hi: number } | null> => {
  try {
    const { RATE_SPECS, loadPolicyRate } = await import("./macro-markets.server.ts");
    const v = await loadPolicyRate(RATE_SPECS.find((s) => s.ccy === "USD")!);
    const d = v.data;
    return d && d.lo != null && d.hi != null ? { date: d.date, lo: d.lo, hi: d.hi } : null;
  } catch {
    return null;
  }
};

const realMoreRates = async (): Promise<Partial<Record<string, PolicyRate>>> => {
  const out: Partial<Record<string, PolicyRate>> = {};
  try {
    const { loadPolicyRates } = await import("./macro-markets.server.ts");
    for (const v of await loadPolicyRates()) {
      const d = v.data;
      if (!d || d.ccy === "USD") continue;
      out[d.ccy] = { ccy: d.ccy, bank: d.bank, rate: d.rate, label: d.label, date: d.date, source: d.bank, url: d.page };
    }
  } catch {
    /* none */
  }
  return out;
};

// ------------------------------------------------------------------ shared pieces

const clean = (items: unknown, kind: "futures" | "fx"): BoardItem[] => {
  if (!Array.isArray(items)) return [];
  const out: BoardItem[] = [];
  const seen = new Set<string>();
  for (const x of items.slice(0, 80)) {
    const r = x as Partial<BoardItem>;
    const feed = String(r?.feed ?? "").toUpperCase();
    // Only the board's own symbol shapes: a future ends "=F", a currency pair "=X".
    if (!(kind === "futures" ? /^[A-Z0-9]{1,6}=F$/ : /^[A-Z]{3,6}=X$/).test(feed) || seen.has(feed)) continue;
    seen.add(feed);
    out.push({ id: String(r.id ?? feed).slice(0, 20), symbol: String(r.symbol ?? feed).slice(0, 20), name: String(r.name ?? "").slice(0, 60), feed });
  }
  return out;
};

async function pool<T, R>(list: T[], width: number, work: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await work(list[i]);
    }
  }));
  return out;
}

async function section(items: BoardItem[], kind: "futures" | "fx", deps: Required<Pick<Deps, "closes" | "cot">>, now: number): Promise<Section> {
  const histories = await pool(items, 4, (item) => memo(`closes:${item.feed}`, PRICE_MS, now, () => deps.closes(item.feed)).catch(() => ({ value: null, at: now })));
  const markets = items.map((item) => marketFor(cftcKey(item.feed, kind)));
  const codes = [...new Set(markets.filter((m) => m != null).map((m) => m!.code))];
  const cotByCode = new Map<string, { weeks: ReturnType<typeof parseCotRows>; at: number }>();
  await pool(codes, 3, async (code) => {
    const r = await memo(`cot:${code}`, DAY_MS, now, () => deps.cot(code, now)).catch(() => ({ value: [], at: now }));
    cotByCode.set(code, { weeks: r.value ?? [], at: r.at });
  });
  const rows: ExtraRow[] = items.map((item, i) => {
    const m = markets[i];
    const cot = m ? cotByCode.get(m.code) : undefined;
    const line = m && cot ? cotLine(m.plain, cot.weeks) : null;
    // A report more than five weeks old means the market stopped reporting or its code changed: say nothing.
    const fresh = line && now - Date.parse(`${line.reportDate}T00:00:00Z`) <= 35 * 86400_000 ? line : null;
    const closes = histories[i]?.value ?? [];
    return { ...item, changes: changesFrom(closes), group: kind === "futures" ? futuresGroup(item.feed) : "Currencies", cot: fresh, vol20: realizedVol(closes, 20), vol60: realizedVol(closes, 60) };
  });
  const readAts = histories.filter((h) => h?.value).map((h) => h.at);
  const cotAts = [...cotByCode.values()].filter((c) => c.weeks.length).map((c) => c.at);
  return {
    rows,
    pricesAt: readAts.length ? new Date(Math.min(...readAts)).toISOString() : null,
    cotAt: cotAts.length ? new Date(Math.min(...cotAts)).toISOString() : null,
    missing: rows.filter((r) => r.changes.price == null).map((r) => r.symbol),
    sources: { prices: "Yahoo Finance daily closes", cot: "CFTC Commitments of Traders (legacy report, large speculators)", cotUrl: CFTC_PAGE },
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

// ------------------------------------------------------------------ the two batches

export async function loadFuturesExtra(input: { items: unknown }, deps: Deps = {}): Promise<FuturesExtra> {
  const now = (deps.now ?? Date.now)();
  const items = clean(input?.items, "futures");
  const [base, yields, vix] = await Promise.all([
    section(items, "futures", { closes: deps.closes ?? realCloses, cot: deps.cot ?? realCot }, now),
    memo("yields", HOUR_MS, now, () => (deps.yields ?? realYields)(now)).catch(() => null),
    memo("vix", HOUR_MS, now, async (): Promise<Close[]> => (deps.vixCsv ? parseCboeCloses((await deps.vixCsv()) ?? "") : ((await (deps.closes ?? realCloses)("^VIX")) ?? []))).catch(() => null),
  ]);
  const cards = yields?.value ? yieldCards(yields.value) : [];
  // A curve more than ten days old (the Treasury stopped publishing, or the file moved) says nothing about now.
  const yieldsFresh = cards.length && now - Date.parse(`${cards[0].date}T00:00:00Z`) <= 10 * 86400_000;
  const vixCloses = vix?.value ?? [];
  const vixChanges = changesFrom(vixCloses);
  const vixFresh = vixChanges.lastAt != null && now - vixChanges.lastAt <= 6 * 86400_000;
  return {
    ...base,
    yields: yieldsFresh && yields ? { value: cards, at: iso(yields.at) } : null,
    vix: vixFresh && vix ? { value: { changes: vixChanges, date: new Date(vixChanges.lastAt!).toISOString().slice(0, 10) }, at: iso(vix.at) } : null,
  };
}

export async function loadFxExtra(input: { items: unknown }, deps: Deps = {}): Promise<FxExtra> {
  const now = (deps.now ?? Date.now)();
  const items = clean(input?.items, "fx");
  const bank = deps.bank ?? realBank;
  const [base, rates] = await Promise.all([
    section(items, "fx", { closes: deps.closes ?? realCloses, cot: deps.cot ?? realCot }, now),
    memo("rates", DAY_MS, now, async () => {
      const [boc, ecb, boe, fed, more] = await Promise.all([bank("boc", now).catch(() => null), bank("ecb", now).catch(() => null), bank("boe", now).catch(() => null), (deps.fed ?? realFed)().catch(() => null), (deps.moreRates ?? realMoreRates)(now).catch(() => ({}) as Partial<Record<string, PolicyRate>>)]);
      const out: Partial<Record<string, PolicyRate>> = {};
      const today = Date.parse(`${nyDay(now)}T00:00:00Z`);
      const put = (ccy: "CAD" | "EUR" | "GBP", key: "boc" | "ecb" | "boe", data: BankData | null, label: string, url: string) => {
        const last = data?.policy?.[data.policy.length - 1];
        // A series that stopped updating more than ten days ago says nothing about the rate today.
        if (!last || !Number.isFinite(last.value) || (today - Date.parse(`${last.date}T00:00:00Z`)) / 86400_000 > 10) return;
        out[ccy] = { ccy, bank: BANK_NAME[key], rate: last.value, label, date: last.date, source: BANK_NAME[key], url };
      };
      put("CAD", "boc", boc, "target for the overnight rate", "https://www.bankofcanada.ca/rates/interest-rates/");
      put("EUR", "ecb", ecb, "deposit facility rate", "https://data.ecb.europa.eu/");
      put("GBP", "boe", boe, "Bank Rate", "https://www.bankofengland.co.uk/boeapps/database/");
      if (fed && (today - Date.parse(`${fed.date}T00:00:00Z`)) / 86400_000 <= 10) {
        // The Fed sets a range; its middle stands for the rate in the gap.
        out.USD = { ccy: "USD", bank: "Federal Reserve", rate: (fed.lo + fed.hi) / 2, label: `target range ${fed.lo.toFixed(2)}% to ${fed.hi.toFixed(2)}% (middle used)`, date: fed.date, source: "New York Fed (published with the effective fed funds rate)", url: "https://www.newyorkfed.org/markets/reference-rates/effr" };
      }
      // The other banks' rates are shown whatever their date; the Currencies tab flags one older than the bank's last
      // announcement (macro-markets.ts carryTable) instead of hiding it, because these rates change only at meetings.
      for (const [ccy, r] of Object.entries(more ?? {})) if (r && out[ccy] == null) out[ccy] = r;
      return Object.keys(out).length ? out : null;
    }).catch(() => null),
  ]);
  const value = rates?.value ?? {};
  return {
    ...base,
    rows: base.rows.map((r) => ({ ...r, gap: rateGap(r.feed, value) })),
    rates: rates?.value ? { value: rates.value, at: iso(rates.at) } : null,
  };
}
