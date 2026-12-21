import { createServerFn } from "@tanstack/react-start";
import { rangeCalibration } from "@/lib/range-calibration-results";
import { classFacts, HORIZONS, issueClass, localDate, RANGE_MARKETS, seriesFromChart, type ClassFacts, type ClassId, type Horizon, type IssuedRange, type Series, type YahooChart } from "@/lib/ranges";

// Register 2026-12-02-range-calibration: the ranges the site may show (bond funds and commodity funds weekly,
// currencies weekly and monthly), issued live at the last finished calendar-week (or month) end by the tested
// recipe in src/lib/ranges.ts, plus what the results file says about every class a card can name.

export type MarketRanges = {
  yahoo: string;
  /** The ids a page or row may use for this market (fund symbol, board id). */
  ids: string[];
  cls: ClassId;
  /** Registered wording of what the range is a range of. */
  valueBasis: "value including payouts" | "price";
  horizons: Array<{ horizon: (typeof HORIZONS)[number]; issued: IssuedRange }>;
};
export type RangesNow = {
  checkedAt: string;
  /** Per class and horizon, from the results file. Always present. */
  classes: ClassFacts[];
  /** One entry per shown market whose history was read and is current; a market that could not be read is left out. */
  markets: MarketRanges[];
};

const HOUR = 60 * 60 * 1000;
let cache: { at: number; ttl: number; data: RangesNow } | null = null;

/**
 * tabs26: the ranges kept in kv for every server instance (stored-answer.server.ts). Each cold server read the whole daily
 * history of every range market from Yahoo, one after the other, while a fund's page waited (up to 2.8 s in the live
 * check). A range is issued from the last finished week or month and names its own dates, so an hour-old copy says the
 * same thing; one older than six hours is not served. The answer keeps its own `checkedAt`.
 */
export const rangesAnswer = {
  name: "ranges",
  refreshMs: HOUR,
  maxServeMs: 6 * HOUR,
  compute: (): Promise<RangesNow> => rangesNow(),
  keep: (d: RangesNow) => d.markets.length > 0,
};

export const loadRanges = createServerFn({ method: "GET" }).handler(async (): Promise<RangesNow> => {
  try {
    const { storedAnswer } = await import("@/lib/stored-answer.server");
    return await storedAnswer(rangesAnswer);
  } catch {
    return rangesNow(); // no database on this host: read as before
  }
});

async function readChart(symbol: string): Promise<YahooChart | null> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${now}&interval=1d`, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return (await res.json()) as YahooChart;
  } catch {
    return null;
  }
}

/** The ranges now. Cached for an hour (five minutes when a market could not be read). Never throws. */
export async function rangesNow(): Promise<RangesNow> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.data;
  let classes: ClassFacts[] = [];
  const markets: MarketRanges[] = [];
  let missing = 0;
  try {
    classes = classFacts(rangeCalibration);
    const shown = classes.filter((c) => c.showRange && c.model);
    const classIds = [...new Set(shown.map((c) => c.cls))];
    // Each shown class is issued from every series it was tested on (the recipe pools them for a new year's quantiles).
    const series = new Map<string, Series | null>();
    for (const cls of classIds) {
      for (const m of RANGE_MARKETS.filter((x) => x.cls === cls)) {
        if (series.has(m.yahoo)) continue;
        const chart = await readChart(m.yahoo);
        let s: Series | null = null;
        try { s = chart ? seriesFromChart(chart, m.kind) : null; } catch { s = null; }
        series.set(m.yahoo, s);
      }
    }
    const byMarket = new Map<string, MarketRanges>();
    for (const c of shown) {
      const h = HORIZONS.indexOf(c.horizon) as Horizon;
      const list = RANGE_MARKETS.filter((x) => x.cls === c.cls);
      let out: ReturnType<typeof issueClass> = [];
      try {
        out = issueClass(rangeCalibration, c.cls, h, c.model!, list.map((m) => ({ yahoo: m.yahoo, s: series.get(m.yahoo) ?? null })), (tz) => localDate(Date.now(), tz));
      } catch {
        out = [];
      }
      for (const m of list) {
        const issued = out.find((o) => o.yahoo === m.yahoo)?.issued ?? null;
        if (!issued) { missing++; continue; }
        const entry = byMarket.get(m.yahoo) ?? { yahoo: m.yahoo, ids: m.ids, cls: m.cls, valueBasis: m.kind === "fund" ? "value including payouts" : "price", horizons: [] };
        entry.horizons.push({ horizon: c.horizon, issued });
        byMarket.set(m.yahoo, entry);
      }
    }
    markets.push(...byMarket.values());
  } catch {
    missing++;
  }
  const data: RangesNow = { checkedAt: new Date().toISOString(), classes, markets };
  cache = { at: Date.now(), ttl: missing ? 5 * 60 * 1000 : HOUR, data };
  return data;
}
