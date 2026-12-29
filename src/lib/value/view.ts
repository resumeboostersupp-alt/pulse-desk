// value1: the Undervalued list's pure parts beyond the score (score.ts): the context figures beside each row (analysts'
// target, insiders, senators, short interest, news mood), the sortable columns, the filters, the page's query and the
// monthly forward record's rows. No server or network import.
import { REASON_WORDS, isBuyCode } from "../signals/asset-signal.ts";
import { nextSession } from "../nyse-calendar.ts";
import { VALUE_ID, fifths, type ValueRow } from "./score.ts";
import { shortOverCount } from "../guards/jumps.ts";
import { ratingWords } from "../rating-words.ts";

/** Context beside a row. None of it is part of the score; each carries its own date and source. */
export type ValueContext = {
  target: { mean: number; gap: number; analysts: number | null; day: string } | null;
  targetWhy: string | null;
  insider: { buys: number; sells: number; bought: number; sold: number; last: string | null } | null;
  /**
   * tabs18: the day the site last read this company's SEC filing list (the Form 4 reader, kv sec-form4:<symbol>), or
   * null when it never has. With no insider trade it tells "none filed in 90 days" from "not read yet". Absent on rows
   * built before tabs18.
   */
  insiderRead?: string | null;
  senate: { buys: number; sells: number; boughtLo: number; boughtHi: number; soldLo: number; soldHi: number; last: string | null } | null;
  /**
   * tabs20 item 2: `pctWhy` is why the share of shares out is not shown when the filed count fails pipeline4's
   * shortOverCount (the count is under half the shares sold short, so it is not this listing's: FBYD, 10 shares filed
   * against 2.65 million short). Absent on rows built before tabs20.
   */
  short: { shares: number; previous: number | null; daysToCover: number | null; pctShares: number | null; pctWhy?: string | null; settle: string } | null;
  mood: { media: number | null; last7: number; day: string } | null;
};
/**
 * The Signal card's own verdict for the session (signals1 stage 3, src/lib/signals/asset-signal.ts verdictOf), read
 * from its stored code in kv signals1-today and worded by its own REASON_WORDS: shown beside the value verdict, never
 * re-derived here. Null when the card's view for the session is not stored, or was stored before stage 3.
 */
export type SignalVerdict = { code: number; buy: boolean; word: "BUY" | "NOT A BUY"; reason: string };
export function signalVerdictOf(code: number | null | undefined): SignalVerdict | null {
  if (code == null || !Number.isFinite(code)) return null;
  const buy = isBuyCode(code);
  return { code, buy, word: buy ? "BUY" : "NOT A BUY", reason: buy ? (code === 2 ? "strong" : "weak") : (REASON_WORDS[code] ?? "") };
}
export type ValueListRow = ValueRow & { rank: number; fund: string | null; ctx: ValueContext; verdict: Verdict; signalVerdict?: SignalVerdict | null; /** buys6: the BUY word the page shows (the stricter rule, buys6/shown.ts), added as the page is read; `verdict` is the value check. */ shown?: { buy: boolean; reason: string; line: string } };

// ------------------------------------------------------------------------------------------------ BUY or NOT A BUY

/**
 * One clear verdict per row (owner 2026-12-14: "You need To clearly indicate if something is a buy or not").
 * BUY when all three hold: the stock is in the TOP FIFTH of the list's own order (rank <= ceil(n / 5): the same names
 * register 2026-12-14-value1-value-score-forward cell A records and grades), its quality PASSES (no value-trap flag, F 5+
 * and Z of 1.81 or more), and the Signal card's reading on the session is not Sell. Otherwise NOT A BUY, with the first reason
 * that applies, in this order: value trap risk, quality unclear, sell signal, not cheap enough. A stock that cannot be
 * ranked reads NOT A BUY with "missing data" (verdictMissing). The verdict is the rule's output and is NOT TESTED YET:
 * the page keeps that line beside it until the record is judged. No order, no size.
 */
export type Verdict = { buy: boolean; reason: "buy" | "value trap risk" | "quality unclear" | "quality not read yet" | "sell signal" | "not cheap enough" | "missing data"; line: string };
export function topBand(n: number): number {
  return Math.ceil(n / 5);
}
/** The words qualityOf (score.ts) gives a quality figure the kept SEC copy does not hold yet. */
export const QUALITY_NOT_KEPT = "kept from the company's next SEC read";
/** `card`: the Signal card's verdict code (asset-signal.ts verdictOf), also for a stock outside the $1B+ scan (ratings2). */
export function valueVerdict(r: Pick<ValueRow, "quality" | "signal" | "score">, rank: number, n: number, card: number | null = null): Verdict {
  const top = rank <= topBand(n);
  if (r.quality.tier === "trap") return { buy: false, reason: "value trap risk", line: `Not a buy: value trap risk (${r.quality.why.join("; ")}).` };
  // tabs13: when every reason is a figure not kept yet (the company's next SEC read keeps it), the row says so rather
  // than reading like a judgement of the company.
  if (r.quality.tier === "unclear" && r.quality.why.length > 0 && r.quality.why.every((w) => w.endsWith(QUALITY_NOT_KEPT))) return { buy: false, reason: "quality not read yet", line: `Not a buy: quality not read yet (${r.quality.why.join("; ")}).` };
  if (r.quality.tier === "unclear") return { buy: false, reason: "quality unclear", line: `Not a buy: quality not shown to pass (${r.quality.why.join("; ")}).` };
  if (r.signal === "sell" || card === -1) return { buy: false, reason: "sell signal", line: `Not a buy: the Signal card reads ${REASON_WORDS[-1]}.` };
  if (!top) return { buy: false, reason: "not cheap enough", line: `Not a buy: ranked ${rank} of ${n}, outside the top fifth (top ${topBand(n)}).` };
  // ratings3: the line beside the badge used a plain "Buy" while the badge itself leans up (its forward record runs).
  const w = ratingWords("stocks-value", "buy");
  return { buy: true, reason: "buy", line: `${w.proven ? "Buy" : w.phrase.charAt(0).toUpperCase() + w.phrase.slice(1)}: ranked ${rank} of ${n} (top fifth), quality passes${r.signal === "buy" ? ", indicator rule reads Buy" : r.signal == null && card == null ? ", and the Signal card has no reading of it" : ", no sell signal"}. Value score ${r.score}.` };
}
/** buys6: the value check in words, for a line that is not a BUY call ("met: ranked 12 of 2,900 (top fifth), quality passes"). */
export const checkLine = (v: Pick<Verdict, "buy" | "line">): string => `${v.buy ? "met" : "not met"}: ${v.line.replace(/^[^:]*:\s*/, "").replace("indicator rule reads Buy", "the uptrend signal alone reads up (not a BUY call)")}`;
export const verdictMissing = (why: string): Verdict => ({ buy: false, reason: "missing data", line: `Not a buy: missing data (${why}).` });

export const SOURCES = {
  close: "the site's stored session closes (Yahoo charts read by the nightly scans)",
  sec: "the company's own SEC filings (10-Q, 10-K) as the site keeps them",
  months: "month-end closes kept by the Dividends reader (Yahoo, twelve years)",
  forecast: "Nasdaq's analysts' consensus as the site stored it (not read since Nasdaq refused the site on 2026-12-08)",
  target: "Nasdaq's analysts' price target as the site stored it (not read since 2026-12-08)",
  insider: "SEC Form 4 rows the site keeps (open-market buys P and sales S, last 90 days)",
  senate: "Senate periodic transaction reports the site keeps (last 365 days; amounts are ranges)",
  short: "FINRA short-interest reports the site keeps (twice a month)",
  mood: "the site's daily news records (sentiment3)",
  signal: "the Signal card's indicator rule (signals1), the session's stored reading",
  dividend: "the Dividends tab's trailing yield",
} as const;

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const DAY = 86_400_000;
const shift = (day: string, d: number) => new Date(Date.parse(`${day}T00:00:00Z`) + d * DAY).toISOString().slice(0, 10);

/** The analysts' target against the close: mean / close - 1, unless a split came after the target was read. */
export function targetOf(t: { mean: number; buy?: number | null; hold?: number | null; sell?: number | null; readAt: string } | null | undefined, close: number, splitSince: boolean): { target: ValueContext["target"]; why: string | null } {
  if (!t || !ok(t.mean) || t.mean <= 0) return { target: null, why: "no analysts' target stored for this stock" };
  if (splitSince) return { target: null, why: "a split since the target was read" };
  const n = [t.buy, t.hold, t.sell].every(ok) ? (t.buy as number) + (t.hold as number) + (t.sell as number) : null;
  return { target: { mean: t.mean, gap: t.mean / close - 1, analysts: n, day: String(t.readAt).slice(0, 10) }, why: null };
}

/**
 * tabs18 (brief item 3): the few words an empty Undervalued cell shows for why it is empty, from the figure's own
 * reason (score.ts), so a cell no longer reads "–" alike for "not read yet", "a loss" and "none filed". Null: no short
 * form, the cell keeps its dash (the full reason stays on hover).
 */
export function shortWhy(why: string | null | undefined): string | null {
  if (!why) return null;
  if (why === "loss" || why === "operating loss") return why;
  if (/^kept from the company's next SEC read/.test(why)) return "not read yet";
  if (why === "profit shrank over three years") return "shrank";
  if (why === "a loss at one end of the three years") return "loss year";
  if (why === "fewer than four fiscal years of profit on file") return "< 4 years";
  if (why === "the fiscal years on file are not three years apart") return "years gap";
  if (why === "no interest expense filed") return "none filed";
  if (why === "no P/E") return "no P/E";
  // tabs23 (live check 50717983861: EV/EBIT 14, FCF yield 10, Altman Z 8 and 3-yr dilution 6 of the first 100 rows
  // still a bare dash): the rest of score.ts's reasons, each in two or three words.
  if (why === "not used for banks and insurers") return "n/a: finance";
  if (why === "no cash figure filed" || why === "no cash figure filed, so no enterprise value") return "no cash filed";
  if (/^enterprise value (is )?zero or below/.test(why)) return "EV ≤ 0";
  if (why === "negative book value") return "neg. book";
  if (/^no .* filed/.test(why)) return "not filed";
  if (why === "balance-sheet figures not kept yet" || why === "past year-end figures not kept yet (kept from the company's next SEC read)") return "not read yet";
  if (why === "no cover-page share count about three years back") return "< 3 years";
  if (why === "needs a year of income, cash flow and assets") return "< 1 year";
  if (why === "not all nine parts are on file for the last two years") return "parts missing";
  if (why === "forecast loss") return "forecast loss";
  if (/^a split since/.test(why)) return "split";
  if (why === "no analysts' forecast stored") return "no forecast";
  if (why === "dividends not read for this listing yet") return "not read yet";
  return null;
}

/**
 * tabs23: the reason word of an empty Signal or News mood cell (Signal 44 and News mood 81 of the first 100 rows were a
 * bare dash). "not scored": the Signal card holds no reading for the stock this session; "no news": no media record.
 */
export const CONTEXT_EMPTY = {
  signal: { text: "not scored", why: "the Signal card holds no reading for this stock on this session" },
  mood: { text: "no news", why: "no news record for this stock (the media reader keeps one only for stocks in the news)" },
} as const;

/** What an empty insider cell says: none filed (the filing list was read), not read yet, or a dash on an older row. */
export function insiderEmpty(read: string | null | undefined): { text: string; why: string } {
  if (read === undefined) return { text: "–", why: "no open-market insider trade on file in 90 days" };
  if (read) return { text: "none filed", why: `no open-market insider buy or sale filed in 90 days (the SEC's filing list for this company was read ${read})` };
  return { text: "not read yet", why: "the site has not read this company's SEC filing list yet (it is read when the stock's page is opened), so its insider trades are not known" };
}

/** Insider open-market trades (P buys, S sales) in the 90 days to `day`. */
export function insiderOf(rows: ReadonlyArray<{ filed: string; code: string; shares: number | null; price: number | null }>, day: string): ValueContext["insider"] {
  const since = shift(day, -90);
  const xs = rows.filter((r) => r.filed >= since && r.filed <= day && (r.code === "P" || r.code === "S"));
  if (!xs.length) return null;
  const v = (r: (typeof xs)[number]) => (ok(r.shares) && ok(r.price) ? r.shares * r.price : 0);
  const b = xs.filter((r) => r.code === "P");
  const s = xs.filter((r) => r.code === "S");
  return { buys: b.length, sells: s.length, bought: b.reduce((t, r) => t + v(r), 0), sold: s.reduce((t, r) => t + v(r), 0), last: xs.map((r) => r.filed).sort().at(-1) ?? null };
}

/** Senators' reported trades in the 365 days to `day` (counts and the sum of the reported ranges). */
export function senateOf(rows: ReadonlyArray<{ filed: string; tx: string | null; lo: number | null; hi: number | null }>, day: string): ValueContext["senate"] {
  const since = shift(day, -365);
  const xs = rows.filter((r) => r.filed >= since && r.filed <= day);
  if (!xs.length) return null;
  const tx = (r: (typeof xs)[number]) => String(r.tx ?? "").toLowerCase();
  const b = xs.filter((r) => /^(purchase|buy)/.test(tx(r)));
  const s = xs.filter((r) => /sale|sell/.test(tx(r)));
  const sum = (ys: typeof xs, k: "lo" | "hi") => ys.reduce((t, r) => t + (ok(r[k]) ? (r[k] as number) : 0), 0);
  return { buys: b.length, sells: s.length, boughtLo: sum(b, "lo"), boughtHi: sum(b, "hi"), soldLo: sum(s, "lo"), soldHi: sum(s, "hi"), last: xs.map((r) => r.filed).sort().at(-1) ?? null };
}

/** The newest short-interest report, as a share of the filed share count where it is known. */
export function shortOf(r: { settle: string; shares: number | null; previous: number | null; daysToCover: number | null } | null | undefined, sharesOut: number | null): ValueContext["short"] {
  if (!r || !ok(r.shares)) return null;
  // tabs20 item 2: a filed count the short position dwarfs is another listing's count; no share is shown, and why.
  const bad = ok(sharesOut) ? shortOverCount(r.shares, sharesOut) : null;
  return { shares: r.shares, previous: ok(r.previous) ? r.previous : null, daysToCover: ok(r.daysToCover) ? r.daysToCover : null, pctShares: !bad && ok(sharesOut) && sharesOut > 0 ? r.shares / sharesOut : null, pctWhy: bad, settle: r.settle };
}

// ------------------------------------------------------------------------------------------------ columns and filters

/** Sortable columns: name -> how to read the value from a row (null sorts last). */
export const COLUMNS = {
  verdict: (r: ValueListRow) => (r.shown?.buy ? 0 : r.verdict.buy ? 1 : 2),
  rank: (r: ValueListRow) => r.rank,
  score: (r: ValueListRow) => r.score,
  valuation: (r: ValueListRow) => r.valuation,
  close: (r: ValueListRow) => r.close,
  marketValue: (r: ValueListRow) => r.marketValue,
  pe: (r: ValueListRow) => r.ratios.pe.value,
  forwardPe: (r: ValueListRow) => r.ratios.forwardPe.value,
  evEbit: (r: ValueListRow) => r.ratios.evEbit.value,
  evSales: (r: ValueListRow) => r.ratios.evSales.value,
  pb: (r: ValueListRow) => r.ratios.pb.value,
  fcfYield: (r: ValueListRow) => r.ratios.fcfYield.value,
  peg: (r: ValueListRow) => r.ratios.peg.value,
  dividendYield: (r: ValueListRow) => r.ratios.dividendYield.value,
  fscore: (r: ValueListRow) => r.quality.fscore.value,
  altmanZ: (r: ValueListRow) => r.quality.altmanZ.value,
  interestCover: (r: ValueListRow) => r.quality.interestCover.value,
  accruals: (r: ValueListRow) => r.quality.accruals.value,
  dilution3y: (r: ValueListRow) => r.quality.dilution3y.value,
  targetGap: (r: ValueListRow) => r.ctx.target?.gap ?? null,
  insiderNet: (r: ValueListRow) => (r.ctx.insider ? r.ctx.insider.bought - r.ctx.insider.sold : null),
  senateNet: (r: ValueListRow) => (r.ctx.senate ? r.ctx.senate.buys - r.ctx.senate.sells : null),
  shortPct: (r: ValueListRow) => r.ctx.short?.pctShares ?? null,
  daysToCover: (r: ValueListRow) => r.ctx.short?.daysToCover ?? null,
  mood: (r: ValueListRow) => r.ctx.mood?.media ?? null,
} as const;
export type ColumnKey = keyof typeof COLUMNS;
/** The table column (migration 0200) each sort key reads. */
export const SQL_COLUMN: Readonly<Record<ColumnKey, string>> = {
  verdict: "not_buy", rank: "rank", score: "score", valuation: "valuation", close: "close", marketValue: "market_value", pe: "pe", forwardPe: "fwd_pe", evEbit: "ev_ebit",
  evSales: "ev_sales", pb: "pb", fcfYield: "fcf_yield", peg: "peg", dividendYield: "div_yield", fscore: "fscore", altmanZ: "altman_z",
  interestCover: "interest_cover", accruals: "accruals", dilution3y: "dilution3y", targetGap: "target_gap", insiderNet: "insider_net",
  senateNet: "senate_net", shortPct: "short_pct", daysToCover: "days_to_cover", mood: "mood",
};

/**
 * tabs15: columns left out of a page when under a tenth of its rows have a figure. Analysts' forecasts and targets
 * stopped when Nasdaq refused the site on 2026-12-08, so Fwd P/E and Target were empty on 95-99 of 100 rows (the
 * page's 32% empty cells). The column comes back by itself when the figures do, or when the page is sorted by it.
 */
export const SPARSE_COLUMNS: Partial<Record<ColumnKey, (r: ValueListRow) => boolean>> = {
  forwardPe: (r) => r.ratios.forwardPe.value != null,
  targetGap: (r) => r.ctx.target != null,
};
export const SPARSE_SHARE = 0.1;
export function sparseHidden(rows: readonly ValueListRow[], sort: ColumnKey): Array<{ key: ColumnKey; have: number }> {
  if (!rows.length) return [];
  const out: Array<{ key: ColumnKey; have: number }> = [];
  for (const [k, has] of Object.entries(SPARSE_COLUMNS) as Array<[ColumnKey, (r: ValueListRow) => boolean]>) {
    if (k === sort) continue;
    const have = rows.filter(has).length;
    if (have < SPARSE_SHARE * rows.length) out.push({ key: k, have });
  }
  return out;
}

export const CAP_BANDS = [
  { key: "micro", label: "Under $300M", lo: 0, hi: 3e8 },
  { key: "small", label: "$300M to $2B", lo: 3e8, hi: 2e9 },
  { key: "mid", label: "$2B to $10B", lo: 2e9, hi: 1e10 },
  { key: "large", label: "$10B to $200B", lo: 1e10, hi: 2e11 },
  { key: "mega", label: "$200B and up", lo: 2e11, hi: Infinity },
] as const;
export const PRICE_BANDS = [
  { key: "u10", label: "Under $10", lo: 0, hi: 10 },
  { key: "10-50", label: "$10 to $50", lo: 10, hi: 50 },
  { key: "50-200", label: "$50 to $200", lo: 50, hi: 200 },
  { key: "200+", label: "$200 and up", lo: 200, hi: Infinity },
] as const;

/** tabs26: the 52-week filter, with the same cut points as the column's coloured cells (range52.ts). */
export const NEAR_BANDS = [
  { key: "low", label: "Near its 52-week low" },
  { key: "mid", label: "Between low and high" },
  { key: "high", label: "Near its 52-week high" },
] as const;

export type ValueQuery = { sort: ColumnKey; dir: "asc" | "desc"; sector: string; cap: string; price: string; quality: boolean; buy: boolean; buys: boolean; /** tabs26: the close's place in its 52-week range: "low", "mid", "high" or "" (any). Only the SQL page reads it (screener_rows). */ near: string; search: string; offset: number; limit: number };
/** Default order: BUY rows first, then the list's own order. */
export const DEFAULT_QUERY: ValueQuery = { sort: "verdict", dir: "asc", sector: "", cap: "", price: "", quality: false, buy: false, buys: false, near: "", search: "", offset: 0, limit: 100 };

/** A page query from untrusted input: unknown sorts, bands and sizes fall back to the defaults. */
export function cleanQuery(q: Partial<Record<keyof ValueQuery, unknown>> | null | undefined): ValueQuery {
  const x = q ?? {};
  const sort = typeof x.sort === "string" && x.sort in COLUMNS ? (x.sort as ColumnKey) : DEFAULT_QUERY.sort;
  const dir = x.dir === "desc" ? "desc" : x.dir === "asc" ? "asc" : sort === "rank" || sort === "verdict" ? "asc" : "desc";
  const band = (v: unknown, list: ReadonlyArray<{ key: string }>) => (typeof v === "string" && list.some((b) => b.key === v) ? v : "");
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
  return {
    sort, dir,
    sector: typeof x.sector === "string" ? x.sector.slice(0, 60) : "",
    cap: band(x.cap, CAP_BANDS), price: band(x.price, PRICE_BANDS),
    quality: x.quality === true, buy: x.buy === true, buys: x.buys === true,
    near: band(x.near, NEAR_BANDS),
    search: typeof x.search === "string" ? x.search.trim().toUpperCase().slice(0, 40) : "",
    offset: n(x.offset, 0, 100_000, 0), limit: n(x.limit, 10, 200, 100),
  };
}

/** The same filters and order in memory (the tests' and the fallback's): what the SQL page query returns. */
export function filterRows(rows: readonly ValueListRow[], q: ValueQuery): { total: number; rows: ValueListRow[] } {
  const cap = CAP_BANDS.find((b) => b.key === q.cap);
  const price = PRICE_BANDS.find((b) => b.key === q.price);
  const keep = rows.filter((r) =>
    (!q.sector || r.sector === q.sector) &&
    (!cap || (r.marketValue >= cap.lo && r.marketValue < cap.hi)) &&
    (!price || (r.close >= price.lo && r.close < price.hi)) &&
    (!q.quality || r.quality.tier === "passes") &&
    (!q.buy || r.verdict.buy) &&
    (!q.buys || !!r.shown?.buy) &&
    (!q.search || r.s.includes(q.search) || r.n.toUpperCase().includes(q.search)));
  const get = COLUMNS[q.sort];
  const sign = q.dir === "asc" ? 1 : -1;
  keep.sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x == null && y == null) return a.rank - b.rank;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x - y) * sign || a.rank - b.rank;
  });
  return { total: keep.length, rows: keep.slice(q.offset, q.offset + q.limit) };
}

// ------------------------------------------------------------------------------------------------ the forward record

export const RECORD_KIND = "value1-month";

/**
 * tabs17 (register 2026-12-20-value1-value-score-forward-common-shares-only): listings the exchanges' symbol file marks
 * as something other than a common share, an ADR or a fund are left out, with why. The company's SEC filings are per
 * COMMON share, so a preferred's price over the common's profit a share read P/E 0.1 and a 1,327% free-cash-flow
 * yield on First Citizens' depositary preferred FCNCP (rank 24, value score 97.8 on 2026-12-18).
 */
export const NOT_COMMON_WHY: Readonly<Record<string, string>> = {
  p: "a preferred share: the company's filings give its figures per common share, so this listing's price cannot be valued on them",
  w: "a warrant: the company's filings give its figures per common share, so this listing's price cannot be valued on them",
  u: "a unit (shares and warrants together): the company's filings give its figures per common share, so this listing's price cannot be valued on them",
  r: "a right: the company's filings give its figures per common share, so this listing's price cannot be valued on them",
  n: "an exchange-traded note (a bond): the company's filings give its figures per common share, so this listing's price cannot be valued on them",
};

/** The symbols of `symbols` that are not common shares by the symbol file's kind codes, with why; the rest unchanged. */
export function notCommonShares(symbols: readonly string[], kinds: ReadonlyMap<string, string>): { keep: string[]; out: Array<{ s: string; why: string }> } {
  const keep: string[] = [];
  const out: Array<{ s: string; why: string }> = [];
  for (const s of symbols) {
    const why = NOT_COMMON_WHY[kinds.get(s) ?? ""];
    if (why) out.push({ s, why });
    else keep.push(s);
  }
  return { keep, out };
}
export const HORIZON = 63;

/** The `n`-th NYSE session after `day`. */
export function sessionAfter(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

/** [symbol, tier, score, valuation, formation close, sector fund]: one recorded name. */
export type RecordName = [string, "passes" | "unclear" | "trap", number, number, number, string | null];
export type MonthRecord = { registerId: string; day: string; month: string; horizonDay: string; n: number; top: string[]; cheapestByValuation: string[]; names: RecordName[] };

/** The month's record from the ranked list, in the list's order. */
export function monthRecord(day: string, rows: readonly ValueListRow[]): MonthRecord {
  const f = fifths(rows);
  return {
    registerId: VALUE_ID, day, month: day.slice(0, 7), horizonDay: sessionAfter(day, HORIZON), n: rows.length, top: f.top, cheapestByValuation: f.cheapestByValuation,
    names: rows.map((r): RecordName => [r.s, r.quality.tier, r.score, r.valuation, r.close, r.fund]),
  };
}

/**
 * tabs27: a row's place against the previous session's list, in words. `move` is places gained (positive = nearer the
 * top); null when the stock was not ranked then. A place can move because the stock's quality tier changed: the list's
 * order is tier first, then score.
 */
export function rankMove(r: { s: string; rank: number; verdict: { buy: boolean } }, prev: { day: string; of: number; at: Record<string, [number, number]> } | null | undefined): { move: number | null; turned: "buy" | "off" | null; title: string } | null {
  if (!prev) return null;
  const was = prev.at[r.s];
  if (!was) return { move: null, turned: null, title: `Not ranked on the ${prev.day} list` };
  const turned = r.verdict.buy === (was[1] === 1) ? null : r.verdict.buy ? "buy" : "off";
  return { move: was[0] - r.rank, turned, title: `Ranked ${was[0]} of ${prev.of} on the ${prev.day} list, ${r.rank} now${turned === "buy" ? "; it did not pass the value check then" : turned === "off" ? "; it passed the value check then" : ""}` };
}
