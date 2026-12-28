// Market-wide sentiment gauges (owner 2026-12-07: "upgrade our sentiment analysis and add as many free sources as
// possible ... maintain and upgrade the way we get this information"). Pure: no network, no database. The readers and
// the collector step are in src/lib/sentiment-gauges.server.ts; the history test is scripts/backtest-sentiment-gauges.mjs
// (register 2026-12-07-sentiment-gauges-history), which uses the arithmetic below so the page and the test agree.
//
// DESIGN RULE (kept from src/lib/sentiment.ts): each gauge is shown on its own, with its own source, read time,
// percentile against its own history and its own test verdict. No gauge is added into another; there is no blended
// "sentiment score" (none has been registered and passed).

export const GAUGES_TEST_ID = "2026-12-07-sentiment-gauges-history";
export const UNTESTED_GAUGE = "Untested — shown as context, not used in any score.";

/** The history test's fixed numbers, as written in the register entry. Any change is a new entry. */
export const GAUGE_RULE = Object.freeze({
  cut: "2026-12-04",
  dailyWindow: 756,
  dailyMin: 252,
  cryptoWindow: 365,
  cryptoMin: 180,
  monthlyWindow: 120,
  monthlyMin: 60,
  horizons: [20, 60] as const,
  top: 0.9,
  bottom: 0.1,
  draws: 1000,
  seed: 20261207,
  passP: 0.01,
  minEpisodes: 8,
});

export type FearSide = "high" | "low";
export type GaugeCadence = "daily" | "crypto" | "monthly";
export type GaugeId = "vix" | "vix-term" | "vix9d-ratio" | "skew" | "vvix" | "putcall" | "crypto-fng" | "umich" | "sce-stocks";

export type GaugeDef = {
  id: GaugeId;
  name: string;
  /** Which end of the gauge reads as fear. */
  fear: FearSide;
  cadence: GaugeCadence;
  source: string;
  page: string;
  licence: string;
  /** One sentence: what the number is. */
  what: string;
  /** Formats a value for the card. */
  unit: "index" | "ratio" | "percent" | "score";
};

export const GAUGES: readonly GaugeDef[] = [
  { id: "vix", name: "VIX", fear: "high", cadence: "daily", source: "Cboe VIX via Yahoo Finance", page: "https://finance.yahoo.com/quote/%5EVIX/", licence: "Index values shown with attribution; read through the Yahoo chart reader the site already uses.", what: "The S&P 500 options market's expected swing over the next 30 days, in percent a year.", unit: "index" },
  { id: "vix-term", name: "VIX term structure (VIX ÷ VIX3M)", fear: "high", cadence: "daily", source: "Cboe VIX and VIX3M via Yahoo Finance", page: "https://finance.yahoo.com/quote/%5EVIX3M/", licence: "As VIX.", what: "Thirty-day expected swing over the three-month one. Below 1 is the usual upward slope; above 1, near-term fear exceeds the longer view.", unit: "ratio" },
  { id: "vix9d-ratio", name: "Short-end fear (VIX9D ÷ VIX)", fear: "high", cadence: "daily", source: "Cboe VIX9D and VIX via Yahoo Finance", page: "https://finance.yahoo.com/quote/%5EVIX9D/", licence: "As VIX.", what: "Nine-day expected swing over the thirty-day one; above 1 means the next week and a half is priced as the riskiest stretch.", unit: "ratio" },
  { id: "skew", name: "Cboe SKEW", fear: "high", cadence: "daily", source: "Cboe SKEW via Yahoo Finance", page: "https://finance.yahoo.com/quote/%5ESKEW/", licence: "As VIX.", what: "How much more S&P 500 options charge for a large fall than a normal bell curve implies (100 = none).", unit: "index" },
  { id: "vvix", name: "VVIX", fear: "high", cadence: "daily", source: "Cboe VVIX via Yahoo Finance", page: "https://finance.yahoo.com/quote/%5EVVIX/", licence: "As VIX.", what: "The expected swing of VIX itself: how unsettled the fear gauge is.", unit: "index" },
  { id: "putcall", name: "Equity options put/call", fear: "high", cadence: "daily", source: "OCC daily volume (the file the Options tab already stores)", page: "https://www.theocc.com/market-data/market-data-reports/volume-and-open-interest/volume-query", licence: "OCC public volume report; totals computed here.", what: "Puts traded divided by calls traded across every underlying in OCC's daily file.", unit: "ratio" },
  { id: "crypto-fng", name: "Crypto Fear & Greed", fear: "low", cadence: "crypto", source: "alternative.me (the Crypto tab's reader)", page: "https://alternative.me/crypto/fear-and-greed-index/", licence: "Free API; alternative.me asks for attribution next to the figure.", what: "0 (extreme fear) to 100 (extreme greed), built by alternative.me from bitcoin's swings, momentum, volume, social activity and dominance.", unit: "score" },
  { id: "umich", name: "Michigan consumer sentiment", fear: "low", cadence: "monthly", source: "University of Michigan Surveys of Consumers (the Macro tab's reader)", page: "https://www.sca.isr.umich.edu/", licence: "Published tables, credited by name; reuse needs written consent.", what: "How US households rate their finances and the economy, monthly (1966 = 100).", unit: "index" },
  { id: "sce-stocks", name: "Households expecting stocks to rise", fear: "low", cadence: "monthly", source: "New York Fed Survey of Consumer Expectations", page: "https://www.newyorkfed.org/microeconomics/sce", licence: "Royalty-free licence with attribution: Survey of Consumer Expectations, © Federal Reserve Bank of New York.", what: "The mean probability US households give that US stock prices will be higher one year from now.", unit: "percent" },
];

export const gaugeDef = (id: GaugeId) => GAUGES.find((g) => g.id === id)!;

// ------------------------------------------------------------------ percentiles and extremes

/** Share of `history` below x, plus half the share equal (null when history is empty). */
export function percentileOf(history: readonly number[], x: number): number | null {
  let below = 0, equal = 0, n = 0;
  for (const v of history) {
    if (!Number.isFinite(v)) continue;
    n++;
    if (v < x) below++;
    else if (v === x) equal++;
  }
  return n ? (below + equal / 2) / n : null;
}

/** For each index i: the percentile of values[i] among the previous `window` values (null with fewer than `min`). */
export function trailingPct(values: readonly number[], window: number, min: number): Array<number | null> {
  const out: Array<number | null> = [];
  for (let i = 0; i < values.length; i++) {
    const prev = values.slice(Math.max(0, i - window), i);
    out.push(prev.length >= min ? percentileOf(prev, values[i]) : null);
  }
  return out;
}

export type ExtremeSide = "fear" | "greed";
/** Which decile a percentile is in, as fear or greed for a gauge whose fear side is `fear`. */
export function extremeOf(pct: number | null, fear: FearSide): ExtremeSide | null {
  if (pct == null) return null;
  const top = pct >= GAUGE_RULE.top, bottom = pct < GAUGE_RULE.bottom;
  if (!top && !bottom) return null;
  return (top && fear === "high") || (bottom && fear === "low") ? "fear" : "greed";
}

/** Runs of flagged positions: a new run starts when the previous flagged position is more than `gap` earlier. */
export function episodes(flags: readonly boolean[], gap: number): number {
  let n = 0, last = -Infinity;
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue;
    if (i - last > gap) n++;
    last = i;
  }
  return n;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** D = mean r over flagged observations minus mean r over all; null when none flagged. */
export function flaggedGap(r: readonly number[], flags: readonly boolean[]): number | null {
  const sel: number[] = [];
  for (let i = 0; i < r.length; i++) if (flags[i]) sel.push(r[i]);
  const a = mean(sel), b = mean(r);
  return a == null || b == null ? null : a - b;
}

export type CellVerdict = "PASS" | "NO EDGE" | "TOO FEW TO TELL";
export type CellResult = {
  side: ExtremeSide;
  h: number;
  n: number;
  extremes: number;
  episodes: number;
  gap: number | null;
  p: number | null;
  half1: number | null;
  half2: number | null;
  mean: number | null;
  hit: number | null;
  baseMean: number | null;
  baseHit: number | null;
  verdict: CellVerdict;
  direction: "contrarian" | "trend" | null;
};

/**
 * One cell of the register entry: observations (already eligible, in date order) with their forward return and
 * extreme side. Circular-shift placebo for p, halves at the middle observation, episodes at gap h (daily) or 1 (monthly).
 */
export function judgeCell(obs: ReadonlyArray<{ r: number; side: ExtremeSide | null }>, side: ExtremeSide, h: number, monthly: boolean, rng: () => number): CellResult {
  const r = obs.map((o) => o.r);
  const flags = obs.map((o) => o.side === side);
  const n = r.length;
  const nExt = flags.filter(Boolean).length;
  const ep = episodes(flags, monthly ? 1 : h);
  const gap = flaggedGap(r, flags);
  const half = Math.floor(n / 2);
  const half1 = flaggedGap(r.slice(0, half), flags.slice(0, half));
  const half2 = flaggedGap(r.slice(half), flags.slice(half));
  const sel = r.filter((_, i) => flags[i]);
  const hit = sel.length ? sel.filter((x) => x > 0).length / sel.length : null;
  const baseHit = n ? r.filter((x) => x > 0).length / n : null;
  let p: number | null = null;
  const lo = monthly ? 3 : 3 * h, hi = monthly ? n - 3 : n - 3 * h;
  if (gap != null && hi > lo) {
    let beat = 0;
    for (let k = 0; k < GAUGE_RULE.draws; k++) {
      const shift = lo + Math.floor(rng() * (hi - lo + 1));
      const shifted = flags.map((_, i) => flags[(i - shift + n) % n]);
      const g = flaggedGap(r, shifted);
      if (g != null && Math.abs(g) >= Math.abs(gap)) beat++;
    }
    p = (1 + beat) / (1 + GAUGE_RULE.draws);
  }
  const tooFew = ep < GAUGE_RULE.minEpisodes || half1 == null || half2 == null || p == null;
  const pass = !tooFew && p! <= GAUGE_RULE.passP && Math.sign(half1!) === Math.sign(half2!) && Math.sign(half1!) === Math.sign(gap!) && gap !== 0;
  const direction = pass ? ((side === "fear") === gap! > 0 ? "contrarian" : "trend") : null;
  return { side, h, n, extremes: nExt, episodes: ep, gap, p, half1, half2, mean: mean(sel), hit, baseMean: mean(r), baseHit, verdict: tooFew ? "TOO FEW TO TELL" : pass ? "PASS" : "NO EDGE", direction };
}

// ------------------------------------------------------------------ parsers (fixtures in src/lib/__fixtures__/sentiment2)

export type DayValue = [string, number];

/** Yahoo chart JSON -> [ISO day (New York date of the bar), close] rows; adjclose when asked and present. */
export function parseYahooCloses(json: unknown, adjusted = false): DayValue[] {
  const r = (json as { chart?: { result?: Array<{ timestamp?: unknown[]; meta?: { gmtoffset?: unknown }; indicators?: { quote?: Array<{ close?: unknown[] }>; adjclose?: Array<{ adjclose?: unknown[] }> } }> } } | null)?.chart?.result?.[0];
  const ts = r?.timestamp;
  const cs = adjusted && Array.isArray(r?.indicators?.adjclose?.[0]?.adjclose) ? r!.indicators!.adjclose![0].adjclose! : r?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(ts) || !Array.isArray(cs)) return [];
  const off = typeof r?.meta?.gmtoffset === "number" ? (r.meta.gmtoffset as number) : -18000;
  const m = new Map<string, number>();
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], c = cs[i];
    if (typeof t !== "number" || typeof c !== "number" || !Number.isFinite(c) || c <= 0) continue;
    m.set(new Date((t + off) * 1000).toISOString().slice(0, 10), c);
  }
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** Two day series joined on the same day: a / b. */
export function ratioSeries(a: readonly DayValue[], b: readonly DayValue[]): DayValue[] {
  const bm = new Map(b);
  const out: DayValue[] = [];
  for (const [d, v] of a) {
    const w = bm.get(d);
    if (w != null && w > 0) out.push([d, v / w]);
  }
  return out;
}

/** Total puts / total calls over every underlying in one OCC day map ({ SYMBOL: [calls, puts] }). */
export function putCallTotal(v: Record<string, unknown> | null | undefined): { calls: number; puts: number; ratio: number | null } {
  let calls = 0, puts = 0;
  for (const cell of Object.values(v ?? {})) {
    if (!Array.isArray(cell) || cell.length !== 2) continue;
    const [c, p] = cell as unknown[];
    if (typeof c === "number" && typeof p === "number" && c >= 0 && p >= 0 && Number.isFinite(c) && Number.isFinite(p)) {
      calls += c;
      puts += p;
    }
  }
  return { calls, puts, ratio: calls > 0 ? puts / calls : null };
}

/** SCE workbook sheet "Stock Prices" rows (column A yyyymm, column B mean probability) -> [YYYY-MM, value]. */
export function parseSceStockRows(rows: ReadonlyArray<Record<string, string>> | null): DayValue[] {
  const out: DayValue[] = [];
  for (const r of rows ?? []) {
    const ym = r.A?.match(/^(\d{4})(\d{2})$/);
    const v = Number(r.B);
    if (ym && r.B != null && r.B !== "" && Number.isFinite(v)) out.push([`${ym[1]}-${ym[2]}`, v]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** University of Michigan tbmics.csv (Month, YYYY, ICS_ALL) -> [YYYY-MM, value]. */
export function parseUmichCsv(text: unknown): DayValue[] {
  if (typeof text !== "string") return [];
  const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const out: DayValue[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (cells.length < 3) continue;
    const mi = months.indexOf(cells[0].toLowerCase());
    const y = Number(cells[1]), v = Number(cells[2]);
    if (mi < 0 || !Number.isInteger(y) || cells[2] === "" || !Number.isFinite(v)) continue;
    out.push([`${y}-${String(mi + 1).padStart(2, "0")}`, v]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// ------------------------------------------------------------------ the page's gauge readings

export type GaugeVerdictLine = { line: string; passed: boolean; tested: boolean };

type ResultsLike = { gauges: Array<{ id: string; status?: string; cells: Array<Pick<CellResult, "side" | "h" | "verdict" | "direction">> }> } | null;

/** The dashboard's verdict line for one gauge, from the history test's results file (null: not run yet). */
export function verdictLine(id: GaugeId, results: ResultsLike): GaugeVerdictLine {
  const g = results?.gauges.find((x) => x.id === id);
  if (!g) return { line: `History test registered (${GAUGES_TEST_ID}), not run yet. ${UNTESTED_GAUGE}`, passed: false, tested: false };
  if (g.status && g.status !== "ok") return { line: `History test: ${g.status}.`, passed: false, tested: true };
  const passed = g.cells.filter((c) => c.verdict === "PASS");
  if (!passed.length) {
    const tooFew = g.cells.every((c) => c.verdict === "TOO FEW TO TELL");
    return { line: tooFew ? "History test: too few extremes to tell." : "History test: no tested edge at extremes (20 or 60 sessions).", passed: false, tested: true };
  }
  const parts = passed.map((c) => `${c.direction} after extreme ${c.side} over ${c.h} ${id === "crypto-fng" ? "days" : "sessions"}`);
  return { line: `History test passed: ${parts.join("; ")}. Other cells: no edge.`, passed: true, tested: true };
}

export type GaugeReading = {
  id: GaugeId;
  name: string;
  value: number | null;
  asOf: string | null;
  readAt: string | null;
  /** Percentile of the newest value against the gauge's own kept history (null with too little history). */
  pct: number | null;
  historyN: number;
  zone: "extreme fear" | "fear" | "neutral" | "greed" | "extreme greed" | "–";
  history: DayValue[];
  source: string;
  page: string;
  licence: string;
  what: string;
  unit: GaugeDef["unit"];
  note: string | null;
  verdict: GaugeVerdictLine;
  /** sentiment5: the newest value is older than its cadence allows (STALE_DAYS), so no zone is given from it. */
  stale?: boolean;
};

/** sentiment5: how old a gauge's newest value may be (calendar days from its own date) before no zone is given. Daily: a long weekend and a late print; monthly (dated to the month's first day, published within about six weeks): one missed release. */
export const STALE_DAYS: Record<GaugeCadence, number> = { daily: 6, crypto: 3, monthly: 75 };

/** Zone words from a percentile and the gauge's fear side: deciles are extremes, the outer quarters fear or greed. */
export function zoneOf(pct: number | null, fear: FearSide): GaugeReading["zone"] {
  if (pct == null) return "–";
  const f = fear === "high" ? pct : 1 - pct;
  return f >= 0.9 ? "extreme fear" : f >= 0.75 ? "fear" : f <= 0.1 ? "extreme greed" : f <= 0.25 ? "greed" : "neutral";
}

const MIN_HISTORY: Record<GaugeCadence, number> = { daily: 60, crypto: 60, monthly: 24 };

/** A gauge's card from its kept series (oldest first). The newest value is ranked against the earlier ones. */
export function gaugeReading(id: GaugeId, series: readonly DayValue[] | null | undefined, readAt: string | null, results: ResultsLike, note: string | null = null, keep = 400, now?: number): GaugeReading {
  const def = gaugeDef(id);
  const s = [...(series ?? [])].filter((x) => Number.isFinite(x[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const last = s.length ? s[s.length - 1] : null;
  const window = def.cadence === "monthly" ? GAUGE_RULE.monthlyWindow : def.cadence === "crypto" ? GAUGE_RULE.cryptoWindow : GAUGE_RULE.dailyWindow;
  const prior = s.slice(Math.max(0, s.length - 1 - window), s.length - 1).map((x) => x[1]);
  const pct = last && prior.length >= MIN_HISTORY[def.cadence] ? percentileOf(prior, last[1]) : null;
  // sentiment5: a zone (and an "extreme fear" firing) is read from the newest value only while that value is current.
  const dated = last ? (last[0].length === 7 ? `${last[0]}-01` : last[0].slice(0, 10)) : null;
  const ageDays = dated && now != null ? (now - Date.parse(`${dated}T00:00:00Z`)) / 86_400_000 : null;
  const stale = ageDays != null && Number.isFinite(ageDays) && ageDays > STALE_DAYS[def.cadence];
  const staleNote = stale && last ? `The newest value is dated ${last[0].slice(0, 10)}, older than this gauge's ${STALE_DAYS[def.cadence]}-day limit, so no zone is given from it.` : null;
  return {
    id,
    name: def.name,
    value: last ? last[1] : null,
    asOf: last ? last[0] : null,
    readAt,
    pct,
    historyN: prior.length,
    zone: stale ? "–" : zoneOf(pct, def.fear),
    history: s.slice(-keep),
    source: def.source,
    page: def.page,
    licence: def.licence,
    what: def.what,
    unit: def.unit,
    note: staleNote ?? note ?? (last && pct == null ? `Only ${prior.length} earlier readings kept; a percentile needs ${MIN_HISTORY[def.cadence]}.` : null),
    verdict: verdictLine(id, results),
    stale,
  };
}

// ------------------------------------------------------------------ the sources table

export type SourceStatus = "green" | "amber" | "red" | "grey";
export type SourceRow = { id: string; name: string; host: string; lastRead: string | null; rows: number | null; nextRead: string | null; status: SourceStatus; why: string; licence: string };

/**
 * One row of the "Sentiment sources" table: green when read within its max age, amber when older or the last read
 * failed with figures kept, red when paused after a refusal or never read, grey when switched off on purpose.
 */
export function sourceRow(a: { id: string; name: string; host: string; licence: string; readAt: string | null; rows: number | null; refreshHours: number; maxAgeHours: number; note: string | null; off?: string | null; now: number }): SourceRow {
  const t = a.readAt ? Date.parse(a.readAt) : NaN;
  const age = Number.isFinite(t) ? (a.now - t) / 3600_000 : Infinity;
  const paused = !!a.note && /turned a request down/.test(a.note);
  const status: SourceStatus = a.off ? "grey" : paused || !Number.isFinite(age) ? "red" : age > a.maxAgeHours || a.note ? "amber" : "green";
  const nextRead = Number.isFinite(t) ? new Date(t + a.refreshHours * 3600_000).toISOString() : null;
  const why = a.off ?? a.note ?? (Number.isFinite(age) ? (age > a.maxAgeHours ? `Older than its ${Math.round(a.maxAgeHours)}-hour limit.` : "Read on time.") : "Not read yet.");
  return { id: a.id, name: a.name, host: a.host, lastRead: a.readAt, rows: a.rows, nextRead, status, why, licence: a.licence };
}

/** The sources every sentiment source check should list, with what each was found to allow on 2026-12-07. */
export const SOURCE_DECISIONS: ReadonlyArray<{ name: string; outcome: "added" | "already read" | "refused" | "terms disallow" | "paid" | "skipped"; note: string }> = [
  { name: "Yahoo Finance VIX, VIX9D, VIX3M, SKEW, VVIX", outcome: "added", note: "Through the Yahoo chart reader the site already uses (query1.finance.yahoo.com); one request per index, every 6 hours." },
  { name: "OCC put/call", outcome: "added", note: "Computed from the OCC files the Options tab already stores; no new request." },
  { name: "New York Fed Survey of Consumer Expectations", outcome: "added", note: "One 1.3 MB workbook a day at most from www.newyorkfed.org (a host already read); royalty-free licence with attribution." },
  { name: "Mastodon (mastodon.social tag timelines)", outcome: "added", note: "Counts of public posts per tag only, no post text kept; robots.txt allows /api; at most 6 tags a run." },
  { name: "Breadth (share above 50-day, new highs and lows)", outcome: "already read", note: "From the stored universe (the Live tab's breadth); snapshotted daily here to build its history." },
  { name: "University of Michigan consumer sentiment", outcome: "already read", note: "The Macro tab's reader; shown here as a gauge." },
  { name: "alternative.me Crypto Fear & Greed, DefiLlama stablecoin supply, Deribit DVOL", outcome: "already read", note: "The Crypto tab's readers; shown here as gauges." },
  { name: "CFTC Traders in Financial Futures (S&P 500 leveraged funds)", outcome: "already read", note: "The Futures tab's reader; shown as positioning." },
  { name: "AAII sentiment survey", outcome: "refused", note: "aaii.com robots.txt disallows /files/* (the survey's data file) and the history is for members only." },
  { name: "NAAIM Exposure Index", outcome: "paid", note: "Subscription-based since 2026-08-01; the public page is three months late. An owner decision." },
  { name: "CNN Fear & Greed", outcome: "terms disallow", note: "CNN's terms of use forbid robots, scraping and automated data gathering." },
  { name: "Conference Board consumer confidence", outcome: "paid", note: "Licensed data; not read." },
  { name: "Bluesky public search", outcome: "refused", note: "public.api.bsky.app answered 403 to the one search request (2026-12-07); not asked again." },
  { name: "StockTwits", outcome: "skipped", note: "Behind Cloudflare; its API needs an agreement. An owner decision." },
  { name: "Loughran-McDonald word lists", outcome: "skipped", note: "Free for academic use only; tone v2 uses the site's own documented list instead." },
];
