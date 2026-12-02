// How a visitor's holdings have moved together: the registered wording for the holdings panel, built only from
// the descriptive record (2026-12-02-xasset-comovement-record) and the confirmed quarterly estimate
// (2026-12-02-xasset-comovement-discover-confirm). Pure: no fetching, no clock. Every number in a sentence is a
// field of a results file or is computed from the daily closes the page already holds; nothing is typed in.
// What it must never say (from the reviewers' wording): "will", a range or "how often it held" with the quarterly
// estimate, "discovered", any after-stress or VIX line, any lead-lag line, daily figures for pairs that close at
// different times, a whole-record stock-bond figure without the decade figures beside it, and calm-versus-stressed
// figures without "error bands too narrow".

import { comovementRecord, type ComovementRecordResults } from "./comovement-record-results.ts";
import { comovementSearch, type ComovementSearchResults } from "./comovement-search-results.ts";

type Row = ComovementRecordResults["pairs"][number];
type DownRow = ComovementRecordResults["downWeeks"]["F"][number];
type FallRow = ComovementRecordResults["falls"][number];
type LongRun = ComovementSearchResults["siteInputs"]["k1PairLongRunZ"][number];

export type TogetherHolding = { symbol: string; kind: string; name?: string };
export type DayBar = { t: number; c: number };

/** Plain names for the record's classes (words only). */
export const CLASS_NAMES: Record<string, string> = {
  USL: "US large stocks",
  USS: "US small stocks",
  DEV: "developed markets outside the US",
  EM: "emerging markets",
  LTSY: "long Treasuries",
  ITSY: "7-10 year Treasuries",
  RE: "real estate",
  GOLD: "gold",
  COM: "commodities",
  OIL: "oil",
  USD: "the US dollar",
  BTC: "Bitcoin",
  TECH: "the Nasdaq 100",
};

/** The three pairs whose decades the registered wording names. */
export const DECADE_PAIRS = ["USL-LTSY", "USL-ITSY", "USL-GOLD"] as const;
const STOCK_CLASSES = new Set(["USL", "USS", "DEV", "EM", "TECH"]);
const BOND_CLASSES = new Set(["LTSY", "ITSY"]);
/** Futures and the spot index are never given falls: they cannot be held as they are measured. */
const NOT_HOLDABLE = new Set(["GC=F", "CL=F", "^SPGSCI"]);

/**
 * Funds on this site that are not in the record: they get no entry rather than being read as a single stock.
 * Foreign companies' US listings are here too, so they are not read as US large stocks.
 */
export const NOT_IN_RECORD = new Set([
  "DIA", "SLV", "XLF", "XLE", "XLK", "XLV", "SMH", "HYG", "LQD", "UNG", "IBIT", "FXI", "VTI", "EWJ", "EWZ", "XBI",
  "XOP", "KRE", "GDX", "BITO", "ETHA", "XLY", "XLP", "XLU", "XLB", "SOXX", "IGV", "XLC", "XLRE", "KWEB", "ARKK",
  "SCHD", "VEA", "VWO", "SHY", "TIP", "EMB", "DBA", "CPER", "WEAT", "CORN", "PPLT", "TAN", "OIH", "JETS", "XRT",
  "XHB", "IEMG", "ITB", "XLI", "XME", "VIG", "VOO", "IVV", "SCHB", "BND", "AGG", "TQQQ", "SQQQ",
  "BABA", "TM", "SHEL", "BP", "RIO", "BHP", "AZN", "NVS", "SAP", "MELI", "SHOP", "ARM", "SONY", "TSM", "ASML",
]);

/** Fund symbol to class, read from the record's own fund-layer rows (SPY, IWM, EFA, EEM, TLT, IEF, VNQ, GLD, DBC, USO, UUP, QQQ). */
export const FUND_CLASS: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const row of comovementRecord.pairs) {
    if (row.layer !== "F") continue;
    const [ca, cb] = row.pair.split("-");
    for (const [series, cls] of [[row.a, ca], [row.b, cb]] as const) {
      if (/^[A-Z]+$/.test(series) && cls !== "VIX") out[series] = cls;
    }
  }
  return out;
})();

export type Mapping = {
  symbol: string;
  /** The record class it is read as; null when the record has nothing for it. */
  cls: string | null;
  how: "fund" | "stock" | "coin" | "none";
  className: string | null;
  note: string | null;
};

export function mapHolding(h: TogetherHolding): Mapping {
  const symbol = h.symbol.toUpperCase();
  const fund = FUND_CLASS[symbol];
  if (fund) return { symbol: h.symbol, cls: fund, how: "fund", className: CLASS_NAMES[fund], note: null };
  if (h.kind === "crypto") {
    const btc = symbol === "BTC" || symbol === "BTC-USD";
    return {
      symbol: h.symbol,
      cls: "BTC",
      how: "coin",
      className: CLASS_NAMES.BTC,
      note: btc ? null : `${h.symbol} is read here through Bitcoin's record; a coin's own figures can differ.`,
    };
  }
  // A fund the list above does not know (its name says ETF, ETN, fund or trust) is not read as a single stock either.
  const fundByName = /\b(ETF|ETN|fund|trust)\b/i.test(h.name ?? "");
  if (h.kind === "equity" && !fundByName && !NOT_IN_RECORD.has(symbol) && !symbol.includes("=") && !symbol.startsWith("^")) {
    return {
      symbol: h.symbol,
      cls: "USL",
      how: "stock",
      className: CLASS_NAMES.USL,
      note: `${h.symbol} is a single stock, read here as US large stocks; a single stock moves more than the index, so its own figures would differ.`,
    };
  }
  return { symbol: h.symbol, cls: null, how: "none", className: null, note: null };
}

/** The row a pair of classes is shown from: the one whose layer equals its siteLayer. */
export function siteRow(ca: string, cb: string): Row | null {
  const keys = [`${ca}-${cb}`, `${cb}-${ca}`];
  return comovementRecord.pairs.find((row) => keys.includes(row.pair) && row.layer === row.siteLayer) ?? null;
}

const r2 = (x: number) => x.toFixed(2).replace("-", "−");
const r1 = (x: number) => x.toFixed(1).replace("-", "−");
const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;

export function isStockBond(pair: string): boolean {
  const [a, b] = pair.split("-");
  return (STOCK_CLASSES.has(a) && BOND_CLASSES.has(b)) || (STOCK_CLASSES.has(b) && BOND_CLASSES.has(a));
}

export type DecadeRead = { pair: string; fromPair: string; rows: { decade: string; rho: number }[]; sentence: string };

/**
 * Decades for the three named pairs. Any other stock-bond pair has no decade figures of its own in the results
 * file, so the US large-stock pair with the same bond fund is set beside it, named as such.
 */
export function decadesFor(row: Row): DecadeRead | null {
  const own = (DECADE_PAIRS as readonly string[]).includes(row.pair) && row.byDecade ? row : null;
  let src: Row | null = own;
  if (!src && isStockBond(row.pair)) {
    const bond = row.pair.split("-").find((c) => BOND_CLASSES.has(c))!;
    src = siteRow("USL", bond);
  }
  if (!src || !src.byDecade || !src.byDecade.length) return null;
  const rows = src.byDecade.map((d) => ({ decade: d.decade, rho: d.rho }));
  const lead = src === own ? "By decade" : `By decade, for ${CLASS_NAMES.USL} and ${CLASS_NAMES[src.pair.split("-")[1]]}`;
  return { pair: row.pair, fromPair: src.pair, rows, sentence: `${lead}: ${rows.map((d) => `${d.decade} ${r2(d.rho)}`).join(", ")}.` };
}

// ---------- the quarterly estimate ----------

const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** A bar's date: the New York calendar date of its timestamp plus 12 hours (the registered date rule). */
export const barDate = (t: number) => nyDay.format(new Date(t + 12 * 3600 * 1000));
export const quarterKey = (day: string) => `${day.slice(0, 4)}Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
const quarterIndex = (key: string) => Number(key.slice(0, 4)) * 4 + Number(key.slice(5)) - 1;
const quarterName = (i: number) => `${Math.floor(i / 4)}Q${(i % 4) + 1}`;
/** The last calendar quarter that has ended before `today` (YYYY-MM-DD). */
export const lastFullQuarter = (today: string) => quarterName(quarterIndex(quarterKey(today)) - 1);
const quarterEnd = (key: string) => {
  const y = Number(key.slice(0, 4));
  const q = Number(key.slice(5));
  return `${y}-${String(q * 3).padStart(2, "0")}-${q === 1 || q === 4 ? "31" : "30"}`;
};

/** The registered minimum of common return days for a quarter's correlation (scripts/backtest-comovement-search.mjs quarterZ). */
export const MIN_QUARTER_DAYS = 40;
const atanh = (r: number) => 0.5 * Math.log((1 + r) / (1 - r));

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; syy += y[i] * y[i]; sxy += x[i] * y[i]; }
  return (sxy - (sx * sy) / n) / Math.sqrt((sxx - (sx * sx) / n) * (syy - (sy * sy) / n));
}

function byDate(bars: DayBar[]): Map<string, number> {
  const out = new Map<string, number>();
  // When two bars share a date the later one is kept.
  for (const bar of [...bars].sort((p, q) => p.t - q.t)) if (Number.isFinite(bar.c) && bar.c > 0) out.set(barDate(bar.t), bar.c);
  return out;
}

/**
 * Quarterly correlation of daily log returns on the two series' common dates, each return assigned to the quarter
 * of its end date, a quarter counted only with at least MIN_QUARTER_DAYS returns and only once a later bar shows
 * it has ended.
 */
export function quarterCorrs(a: DayBar[], b: DayBar[]): Map<string, { r: number; days: number }> {
  const ma = byDate(a);
  const mb = byDate(b);
  const dates = [...ma.keys()].filter((d) => mb.has(d)).sort();
  const groups = new Map<string, { x: number[]; y: number[] }>();
  for (let k = 1; k < dates.length; k++) {
    const q = quarterKey(dates[k]);
    if (!groups.has(q)) groups.set(q, { x: [], y: [] });
    const g = groups.get(q)!;
    g.x.push(Math.log(ma.get(dates[k])! / ma.get(dates[k - 1])!));
    g.y.push(Math.log(mb.get(dates[k])! / mb.get(dates[k - 1])!));
  }
  const last = dates[dates.length - 1] ?? "";
  const out = new Map<string, { r: number; days: number }>();
  for (const [q, g] of groups) {
    if (g.x.length < MIN_QUARTER_DAYS || last <= quarterEnd(q)) continue;
    const r = pearson(g.x, g.y);
    if (Number.isFinite(r) && Math.abs(r) < 1) out.set(q, { r, days: g.x.length });
  }
  return out;
}

export type EstimateRead = {
  pair: string;
  longRun: LongRun;
  /** The long-run figure shown: the file's longRunCorr, or tanh of the mean z once continued by the funds' own quarters. */
  longRunShown: number;
  continuedQuarters: number;
  quarter: string;
  lastQuarterCorr: number | null;
  days: number | null;
  value: number | null;
  testedLabel: string;
  verdict: string;
  pOneSided: number | null;
  disclosure: string;
  sentence: string;
};

export function longRunFor(ca: string, cb: string): LongRun | null {
  const keys = [`${ca}-${cb}`, `${cb}-${ca}`];
  return comovementSearch.siteInputs.k1PairLongRunZ.find((p) => keys.includes(p.pair)) ?? null;
}

/**
 * The registered "estimate for this quarter": tanh(0.5 x atanh(last full quarter's correlation) + 0.5 x mean z), the
 * mean z continued with the funds' own quarterly z after the file's last quarter. Without both series, the long-run
 * figure alone.
 */
export function estimateFor(ca: string, cb: string, today: string, a?: DayBar[], b?: DayBar[]): EstimateRead | null {
  const longRun = longRunFor(ca, cb);
  const k1 = comovementSearch.candidates.find((c) => c.id === "K1");
  if (!longRun || !k1 || k1.verdict !== "CONFIRMED") return null;
  const quarter = lastFullQuarter(today);
  const base = {
    pair: longRun.pair,
    longRun,
    quarter,
    testedLabel: comovementSearch.siteInputs.testedLabel,
    verdict: k1.verdict,
    pOneSided: k1.confirm.pOneSided,
    disclosure: comovementSearch.disclosures[0],
  };
  const alone = (why: string): EstimateRead => ({
    ...base,
    longRunShown: longRun.longRunCorr,
    continuedQuarters: 0,
    lastQuarterCorr: null,
    days: null,
    value: null,
    sentence: `Long-run figure ${r2(longRun.longRunCorr)} (quarterly, ${longRun.from} to ${longRun.to}). ${why}`,
  });
  if (!a || !b || a.length < 2 || b.length < 2) return alone("The estimate for this quarter needs both funds' daily prices for the last full quarter, so only the long-run figure is shown.");
  const corrs = quarterCorrs(a, b);
  const latest = corrs.get(quarter);
  if (!latest) return alone(`The estimate for this quarter needs both funds' daily prices for all of ${quarter}, so only the long-run figure is shown.`);
  let sumZ = longRun.meanZ * longRun.quarters;
  let n = longRun.quarters;
  let continued = 0;
  for (let q = quarterIndex(longRun.to) + 1; q <= quarterIndex(quarter); q++) {
    const c = corrs.get(quarterName(q));
    if (!c) return alone(`The estimate for this quarter needs both funds' daily prices for ${quarterName(q)} to continue the long-run figure, so only the file's long-run figure is shown.`);
    sumZ += atanh(c.r);
    n += 1;
    continued += 1;
  }
  const meanZ = sumZ / n;
  const longRunShown = continued ? Math.tanh(meanZ) : longRun.longRunCorr;
  const value = Math.tanh(0.5 * atanh(latest.r) + 0.5 * meanZ);
  const span = continued ? `${longRun.from} to ${quarter}, continued with these funds' own quarters` : `${longRun.from} to ${longRun.to}`;
  return {
    ...base,
    longRunShown,
    continuedQuarters: continued,
    lastQuarterCorr: latest.r,
    days: latest.days,
    value,
    sentence: `Estimate for this quarter: ${r2(value)}, half from the last full quarter (${quarter}, daily: ${r2(latest.r)} over ${latest.days} days) and half from the long-run figure (${r2(longRunShown)}, quarterly, ${span}).`,
  };
}

// ---------- the sentences ----------

export type PairRead = {
  a: string;
  b: string;
  clsA: string;
  clsB: string;
  pair: string;
  layer: string;
  rho: number;
  last1y: { from: string; to: string; rho: number };
  sentence: string;
  bands: string;
  layerNote: string | null;
  decades: DecadeRead | null;
  stress: { rhoCalm: number; rhoStressed: number; stressed: number; sentence: string; forbesRigobon: string; bandWarning: string };
  estimate: EstimateRead | null;
};

export function pairRead(ma: Mapping, mb: Mapping, today: string, series?: Record<string, DayBar[]>): PairRead | null {
  if (!ma.cls || !mb.cls || ma.cls === mb.cls) return null;
  const row = siteRow(ma.cls, mb.cls);
  if (!row) return null;
  const L = comovementRecord.labels;
  // The estimate uses the funds' own prices, so only two record funds get a computed figure.
  const own = ma.how === "fund" && mb.how === "fund";
  return {
    a: ma.symbol,
    b: mb.symbol,
    clsA: ma.cls,
    clsB: mb.cls,
    pair: row.pair,
    layer: row.layer,
    rho: row.weekly.rho,
    last1y: { from: row.last1y.from, to: row.last1y.to, rho: row.last1y.rho },
    sentence: `Weekly, these have moved together at ${r2(row.weekly.rho)} (${r2(row.weekly.lo)} to ${r2(row.weekly.hi)}) since ${row.start}; last 52 weeks (${row.last1y.from} to ${row.last1y.to}): ${r2(row.last1y.rho)}.`,
    bands: L.bands,
    layerNote: row.layer === "L" ? L.layerL : null,
    decades: decadesFor(row),
    stress: {
      rhoCalm: row.stress.rhoCalm,
      rhoStressed: row.stress.rhoStressed,
      stressed: row.stress.stressed,
      sentence: `In calm weeks ${r2(row.stress.rhoCalm)}, in stressed weeks ${r2(row.stress.rhoStressed)} (${row.stress.stressed} stressed weeks).`,
      forbesRigobon: L.forbesRigobon,
      bandWarning: L.bandWarningStress,
    },
    estimate: estimateFor(ma.cls, mb.cls, today, own ? series?.[ma.symbol] : undefined, own ? series?.[mb.symbol] : undefined),
  };
}

export type HoldingRead = {
  mapping: Mapping;
  /** This holding against US large stocks; null for US large stocks themselves or anything unmapped. */
  vsUS: PairRead | null;
  downWeeks: { sentence: string; row: DownRow } | null;
  falls: { sentence: string; row: FallRow } | null;
};

const fallWords = (f: FallRow) =>
  `Worst fall ${pct(f.worstFall)} (${f.worstPeak} to ${f.worstTrough}; ${/^\d{4}-\d{2}-\d{2}$/.test(f.recovered) ? `recovered ${f.recovered}` : f.recovered}); typical within-year fall ${pct(f.typicalMedian)} over ${f.typicalYears} years.`;

export function holdingRead(m: Mapping, today: string, series?: Record<string, DayBar[]>): HoldingRead {
  const us: Mapping = { symbol: "US large stocks", cls: "USL", how: "fund", className: CLASS_NAMES.USL, note: null };
  const vsUS = m.cls && m.cls !== "USL" ? pairRead(m, { ...us, how: "stock" }, today, series) : null;
  let downWeeks: HoldingRead["downWeeks"] = null;
  if (vsUS && m.cls) {
    const row = comovementRecord.downWeeks[vsUS.layer as "F" | "L"]?.find((d) => d.asset === m.cls);
    if (row && row.shown) {
      const fund = m.how === "fund" ? m.symbol : CLASS_NAMES[m.cls];
      downWeeks = {
        row,
        sentence: `In the ${row.downWeeks} weeks since ${row.firstDownWeekYear} when US stocks fell 5% or more, ${fund} fell in ${Math.round(row.shareFell * row.downWeeks)} of them.`,
      };
    }
  }
  let falls: HoldingRead["falls"] = null;
  if (m.how === "fund" && !NOT_HOLDABLE.has(m.symbol)) {
    const row = comovementRecord.falls.find((f) => f.layer === "F" && f.series === m.symbol.toUpperCase() && f.asset === m.cls);
    if (row) falls = { row, sentence: fallWords(row) };
  }
  return { mapping: m, vsUS, downWeeks, falls };
}

export type TogetherRead = {
  holdings: HoldingRead[];
  pairs: PairRead[];
  /** Pairs read as the same class, so the record has no figure between them. */
  sameClass: { a: string; b: string; className: string }[];
  notInRecord: string[];
  headline: { most: string; least: string | null; mostPair: PairRead; leastPair: PairRead | null } | null;
  single: PairRead | null;
  singleNote: string | null;
  stressState: string;
  registerIds: { record: string; estimate: string };
};

export function stressStateSentence(): string {
  const s = comovementRecord.stress.current;
  return `Current market stress state: ${s.stressed ? "stressed" : "calm"} as of ${s.date}.`;
}

const scale = "on a scale where 1 is in lockstep and 0 is unrelated";

/** The panel's whole reading. `series` maps a holding symbol to its daily closes when the page has them. */
export function togetherRead(list: TogetherHolding[], today: string, series?: Record<string, DayBar[]>): TogetherRead | null {
  if (!list.length) return null;
  const seen = new Set<string>();
  const unique = list.filter((h) => (seen.has(h.symbol.toUpperCase()) ? false : (seen.add(h.symbol.toUpperCase()), true)));
  const maps = unique.map(mapHolding);
  const pairs: PairRead[] = [];
  const sameClass: TogetherRead["sameClass"] = [];
  for (let i = 0; i < maps.length; i++) for (let j = i + 1; j < maps.length; j++) {
    const a = maps[i];
    const b = maps[j];
    if (!a.cls || !b.cls) continue;
    if (a.cls === b.cls) { sameClass.push({ a: a.symbol, b: b.symbol, className: a.className! }); continue; }
    const read = pairRead(a, b, today, series);
    if (read) pairs.push(read);
  }
  pairs.sort((p, q) => q.rho - p.rho);
  let headline: TogetherRead["headline"] = null;
  if (pairs.length) {
    const top = pairs[0];
    const bottom = pairs.length > 1 ? pairs[pairs.length - 1] : null;
    headline = {
      mostPair: top,
      leastPair: bottom,
      most: bottom
        ? `${top.a} and ${top.b} have moved together about as closely as any pair you hold (${r1(top.rho)} ${scale}).`
        : `${top.a} and ${top.b} have moved together at ${r1(top.rho)} (${scale}).`,
      least: bottom
        ? `${bottom.a} and ${bottom.b} have moved together least (${r1(bottom.rho)}${bottom.rho < 0 ? "; below 0 means they have tended to move in opposite directions" : ""}).`
        : null,
    };
  }
  const holdings = maps.map((m) => holdingRead(m, today, series));
  let single: PairRead | null = null;
  let singleNote: string | null = null;
  if (maps.length === 1) {
    single = holdings[0].vsUS;
    if (maps[0].cls === "USL") singleNote = `${maps[0].symbol} is read as US large stocks itself, so there is no pair to show until you hold something else.`;
  }
  return {
    holdings,
    pairs,
    sameClass,
    notInRecord: maps.filter((m) => !m.cls).map((m) => m.symbol),
    headline,
    single,
    singleNote,
    stressState: stressStateSentence(),
    registerIds: { record: comovementRecord.registerId, estimate: comovementSearch.registerId },
  };
}

/** The one co-movement line on a record fund's card: its weekly correlation with US large stocks, with dates. */
export function fundCardLine(symbol: string, kind: string): { sentence: string; bands: string; layerNote: string | null; decades: DecadeRead | null } | null {
  const m = mapHolding({ symbol, kind });
  if (m.how !== "fund" || !m.cls || m.cls === "USL") return null;
  const row = siteRow("USL", m.cls);
  if (!row) return null;
  const L = comovementRecord.labels;
  return {
    sentence: `Weekly, ${m.symbol} and US large stocks have moved together at ${r2(row.weekly.rho)} (${r2(row.weekly.lo)} to ${r2(row.weekly.hi)}) since ${row.start}; last 52 weeks (${row.last1y.from} to ${row.last1y.to}): ${r2(row.last1y.rho)}.`,
    bands: L.bands,
    layerNote: row.layer === "L" ? L.layerL : null,
    // A whole-record stock-bond (or stock-gold) figure always has its decades beside it.
    decades: decadesFor(row),
  };
}
