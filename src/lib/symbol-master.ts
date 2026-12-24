// The symbol master (owner 2026-12-06: "we need to add every stock and asset"): every US-listed security from Nasdaq
// Trader's two symbol files, and the paging plan of the wider nightly scan that measures every listed common stock
// and ADR outside the $1B+ list. Pure: no request and no database here, so tests run under plain Node.
//
// THE FILES. https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt (Nasdaq's own listings) and
// .../otherlisted.txt (NYSE, NYSE American, NYSE Arca, Cboe BZX, IEX, NYSE Texas, Texas Stock Exchange). Both are
// pipe-delimited with a header line and a closing "File Creation Time" line. Test issues are dropped. Read on
// 2026-12-06: 200 text/plain, 347,584 and 544,583 bytes. Each row is kept as a short tuple
//   [symbol (exchange form), name, exchange code, kind code, ETF flag]
// so the whole list (about 13,000 rows) fits one kv row. scripts/build-listed-directory.mjs writes the same rows to
// src/lib/listed-directory-data.ts (the copy the site falls back to when the daily read has not been stored).
//
// KINDS. stock, adr (American depositary shares or receipts), fund, preferred, warrant, unit, right, note. From the
// symbol's suffix where the exchange gives one and from the security's name otherwise; an ADR is a stock in every
// list that takes stocks.
//
// THE WIDER SCAN. The nightly scan (ledger.server.ts collectScreen, table screen_days) measures the $1B+ list only and
// is left exactly as it was: its tallies, the spikes step and the plays grading read that table. The wider scan
// measures every other listed common stock and ADR with the same rules (screens.ts) but keeps only one kv row per
// session ("screen-wide"): how many were measured, how many closed at $1 or more, and the flagged ones at $1+. It
// pages through the list across collector runs (WIDE_SLICE symbols a run, never past the step's deadline), so the
// nightly run is not made longer. For browsing only: nothing scored, ranked or graded reads it.
import { sessionMetrics, SCREENS, type ScreenId } from "./screens.ts";
import { splitLikeMove } from "./day-listing.ts";
import { quoteCheck, sourceTime } from "./price-quality.ts";

export type ListedRow = [symbol: string, name: string, exchange: string, kind: string, etf: 0 | 1];
export type ListedKindName = "stock" | "adr" | "fund" | "preferred" | "warrant" | "unit" | "right" | "note";
export const KIND_CODE: Record<ListedKindName, string> = { stock: "s", adr: "a", fund: "f", preferred: "p", warrant: "w", unit: "u", right: "r", note: "n" };

export const SYMBOL_HOST = "www.nasdaqtrader.com";
export const SYMBOL_FILES = {
  nasdaq: `https://${SYMBOL_HOST}/dynamic/SymDir/nasdaqlisted.txt`,
  other: `https://${SYMBOL_HOST}/dynamic/SymDir/otherlisted.txt`,
} as const;
/** Fewer rows than this means a cut-off file: nothing is stored. */
export const MIN_DIRECTORY_ROWS = 5000;
const MAX_NAME = 72;

/** Share-type words at the end of a name that say nothing the kind column does not. Longest first. */
const BOILERPLATE = [
  /\s*\(\$?[\d.]+ par value\)\.?$/i,
  /\s*[-–,]?\s*(class [a-z] )?(common|ordinary|subordinate voting|voting|non-voting) (stock|shares?)( \(\w+\))?\.?$/i,
  /\s*[-–,]?\s*american deposit[ao]ry (shares?|receipts?)\b.*$/i,
  /\s+[-–,]?\s*ADSs?(,.*)?$/,
  /\s+[-–,]?\s*ADRs?\b(\s*\(.*|,.*)?$/,
  /\s*[-–,]?\s*(new york )?registry shares\.?$/i,
  /\s*[-–,]?\s*(common |limited partnership |limited partner )?units( representing .*)?\.?$/i,
  /\s*[-–,]?\s*(common )?shares of beneficial interest\.?$/i,
  /\s*[-–,]?\s*class [a-z] (stock|shares?)\.?$/i,
  /\s*[-–,]?\s*series [a-z] (common stock|ordinary shares)\.?$/i,
  /\s*[-–,]?\s*(new )?(common|ordinary) shares?\.?$/i,
  /\s*[-–,]?\s*common stock\.?$/i,
];

/** Strips share-type boilerplate; a warrant, unit or right keeps only the issuer's name (the kind column says what it is). */
export function cleanName(raw: unknown, kind: string): string {
  let name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (kind === "warrant" || kind === "unit" || kind === "right") {
    const cut = name.search(/\s*[-–]?\s*\b(warrants?|units?|rights?)\b/i);
    if (cut > 0) name = name.slice(0, cut);
    // "... Redeemable Warrants" and Nasdaq's "- one-half of one redeemable warrant" leave a dangling qualifier.
    name = name.replace(/\s*[-–]\s*[^-–]*\bredeemable\s*$/i, "").replace(/\s+(redeemable|each|one|whole)\s*$/i, "");
  } else if (kind !== "preferred" && kind !== "note") {
    // Nasdaq writes "Company - Class A Common Stock"; drop a share-type tail after the last " - ".
    const dash = name.lastIndexOf(" - ");
    if (dash > 0 && /(stock|shares?|ADS|units representing|interests?)\b/i.test(name.slice(dash + 3))) name = name.slice(0, dash);
    for (const re of BOILERPLATE) name = name.replace(re, "");
  }
  // "Berkshire Hathaway Inc. New Common Stock" leaves a dangling "New".
  if (kind === "stock" || kind === "adr") name = name.replace(/\s+new$/i, "");
  name = name.replace(/[\s,;:-]+$/, "").trim();
  if (name.length > MAX_NAME) name = `${name.slice(0, MAX_NAME - 1).trimEnd()}…`;
  return name || String(raw ?? "").trim().slice(0, MAX_NAME);
}

/** An American depositary share or receipt, by name: "American Depositary Shares", "ADS, each representing ...", "ADR". */
export const ADR_NAME = /american deposit[ao]ry (shares?|receipts?)/i;
/** The abbreviations, in capitals only ("ADS-TEC Energy" is a company name, not an ADS). */
export const ADR_ABBR = /(^|[\s(-])AD[SR]s?(?=[\s,)]|$)/;
export const isAdrName = (name: string): boolean => ADR_NAME.test(name) || ADR_ABBR.test(name);

/** The kind of security, from the symbol's suffix where the exchange gives one and from the name otherwise. */
export function kindOf(symbol: string, rawName: unknown, etf: boolean): ListedKindName {
  const name = String(rawName ?? "");
  // Nasdaq's own file says what a line is after its last " - "; the other file's names run on.
  const dash = name.lastIndexOf(" - ");
  const tail = dash > 0 ? name.slice(dash + 3) : name;
  if (/\bETNs?\b|exchange[- ]traded notes?/i.test(name)) return "note";
  if (etf) return "fund";
  if (/\.U$/.test(symbol) || /^(units?|tangible equity units?)\b/i.test(tail) || /\bunits?,? each (consisting|representing)\b/i.test(name)) return "unit";
  if (/\.W$/.test(symbol) || /^warrants?\b/i.test(tail) || (/\bwarrants?\b/i.test(name) && !/\bunits?\b/i.test(name) && !/\b(common|ordinary) (stock|shares?)\b/i.test(name))) return "warrant";
  if (/\.R$/.test(symbol) || /^rights?\b/i.test(tail) || /\brights?,? each (entitling|to receive)\b/i.test(name)) return "right";
  if (/\b(notes?|debentures|bonds?) due\b|\bsenior notes\b|\bsubordinated (notes|debentures)\b|\bmortgage bonds\b|\bSTRATS\b|synthetic fixed-income/i.test(name)) return "note";
  // A foreign company's shares held by a US bank: before the preferred check, since some ADSs stand for preferred shares.
  if (!symbol.includes("$") && isAdrName(name)) return "adr";
  if (symbol.includes("$") || /\b(preferred|preference)\b/i.test(name) || /^depositary shares\b/i.test(tail)) return "preferred";
  if (/\b(fund|ETF)\b/i.test(name) || /^closed end fund\b/i.test(tail)) return "fund";
  // Closed-end funds and commodity trusts carry no ETF flag; these are the names they go by. A guess from the name,
  // so a REIT called "... Trust" stays a stock unless a fund sponsor's name is on it.
  if (/\b(gold|silver|platinum|palladium|precious metals|bitcoin|ether|ethereum|solana|xrp|commodity|oil) trust\b/i.test(name)) return "fund";
  if (/\b(trust|portfolio)\b/i.test(name) && FUND_SPONSOR.test(name)) return "fund";
  return "stock";
}

/** Sponsors whose listed trusts are closed-end funds. */
const FUND_SPONSOR = /\b(blackrock|gamco|eaton vance|pimco|calamos|gabelli|cohen & steers|western asset|invesco|abrdn|aberdeen|templeton|franklin|john hancock|allspring|doubleline|pioneer|tekla|kayne anderson|tortoise|virtus|clearbridge|flaherty|duff & phelps|mfs|putnam|neuberger|bny mellon|liberty all-star|royce|highland|saba|ellsworth|bancroft|guggenheim|first trust|ares dynamic|apollo|blackstone|barings|kkr|oxford lane|eagle point|xai|voya|federated|dws|nuveen|lazard|macquarie|miller\/howard|ecofin|reaves|clough|cornerstone|swiss helvetia|herzfeld|central securities|tri-continental|general american|adams|source capital|special opportunities|destra|rivernorth|angel oak|thornburg|eagle capital|pgim|principal|wells fargo|morgan stanley|goldman sachs|brookfield real assets|cbre|nexpoint|osprey|grayscale|ishares|sprott|abrdn)\b/i;

/** Lines of a pipe file as objects keyed by its header; the closing "File Creation Time" line is left out. */
function readPipe(text: unknown): Array<Record<string, string>> {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((line) => line.trim());
  const head = (lines.shift() ?? "").split("|");
  const out: Array<Record<string, string>> = [];
  for (const line of lines) {
    if (/^File Creation Time/i.test(line)) continue;
    const cells = line.split("|");
    out.push(Object.fromEntries(head.map((h, i) => [h.trim(), (cells[i] ?? "").trim()])));
  }
  return out;
}

/** Whether a text is the symbol file it should be (its header line), not an error or challenge page. */
export const looksLikeSymbolFile = (text: unknown): boolean => typeof text === "string" && /^(Symbol|ACT Symbol)\|/.test(text);

/** nasdaqlisted.txt to rows. */
export function parseNasdaqListed(text: unknown): ListedRow[] {
  const rows: ListedRow[] = [];
  for (const r of readPipe(text)) {
    const symbol = r["Symbol"];
    if (!symbol || r["Test Issue"] !== "N") continue;
    const etf = r["ETF"] === "Y";
    const kind = kindOf(symbol, r["Security Name"], etf);
    rows.push([symbol, cleanName(r["Security Name"], kind), "Q", KIND_CODE[kind], etf ? 1 : 0]);
  }
  return rows;
}

/** otherlisted.txt to rows. */
export function parseOtherListed(text: unknown): ListedRow[] {
  const rows: ListedRow[] = [];
  for (const r of readPipe(text)) {
    const symbol = r["ACT Symbol"];
    if (!symbol || r["Test Issue"] !== "N" || !r["Exchange"]) continue;
    const etf = r["ETF"] === "Y";
    const kind = kindOf(symbol, r["Security Name"], etf);
    rows.push([symbol, cleanName(r["Security Name"], kind), r["Exchange"], KIND_CODE[kind], etf ? 1 : 0]);
  }
  return rows;
}

export type Directory = {
  builtAt: string; total: number; byKind: Record<string, number>; byExchange: Record<string, number>; rows: ListedRow[];
  /** Flag letters for flagged symbols only (listing-history.ts: w when-issued, D deficient, E delinquent, Q bankrupt); absent on reads before 2026-12-08. */
  flags?: Record<string, string>;
  /** Test issues the files listed and the list left out. */
  testIssues?: number;
};

/** Both files' rows, one per symbol (Nasdaq's own file first), sorted by symbol, with counts by kind and exchange code. */
export function buildDirectory(nasdaqText: unknown, otherText: unknown, builtAt: string): Directory {
  const seen = new Set<string>();
  const rows: ListedRow[] = [];
  for (const row of [...parseNasdaqListed(nasdaqText), ...parseOtherListed(otherText)]) {
    if (seen.has(row[0])) continue;
    seen.add(row[0]);
    rows.push(row);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const byKind: Record<string, number> = {};
  const byExchange: Record<string, number> = {};
  for (const row of rows) {
    byKind[row[3]] = (byKind[row[3]] ?? 0) + 1;
    byExchange[row[2]] = (byExchange[row[2]] ?? 0) + 1;
  }
  return { builtAt, total: rows.length, byKind, byExchange, rows };
}

/** A stored directory read back from kv, or null when it is not whole and well formed. */
export function storedDirectory(value: unknown): Directory | null {
  const v = value as Partial<Directory> | null;
  if (!v || typeof v !== "object" || !Array.isArray(v.rows) || typeof v.builtAt !== "string" || !Number.isFinite(Date.parse(v.builtAt))) return null;
  if (v.rows.length < MIN_DIRECTORY_ROWS) return null;
  for (const r of v.rows.slice(0, 50)) if (!Array.isArray(r) || r.length !== 5 || typeof r[0] !== "string" || typeof r[1] !== "string") return null;
  const flags = v.flags && typeof v.flags === "object" && !Array.isArray(v.flags) ? { flags: v.flags } : {};
  const tests = typeof v.testIssues === "number" && Number.isFinite(v.testIssues) ? { testIssues: v.testIssues } : {};
  return { builtAt: v.builtAt, total: v.rows.length, byKind: v.byKind ?? {}, byExchange: v.byExchange ?? {}, rows: v.rows as ListedRow[], ...flags, ...tests };
}

/** The answer of a read, in words: a refusal (403, 418, 429, 451, a redirect, or a web page in place of the file) pauses the host. */
export function symbolAnswer(status: number, contentType: string, text: string): "file" | "refused" | "failed" {
  if ([403, 418, 429, 451].includes(status) || (status >= 300 && status < 400)) return "refused";
  if (status === 200 && /text\/html/i.test(contentType) && !looksLikeSymbolFile(text)) return "refused";
  if (status === 200 && looksLikeSymbolFile(text)) return "file";
  return "failed";
}

// ------------------------------------------------------------------ the wider scan

/** The form price pages and Yahoo use: BRK.B to BRK-B (the same rule as listed-directory.ts pageSymbol, kept here so this file stands alone). */
export function yahooSymbol(symbol: string): string {
  const s = String(symbol ?? "").trim().toUpperCase();
  const dot = s.match(/^([A-Z0-9]+)\.([A-Z]+)$/);
  return dot ? `${dot[1]}-${dot[2]}` : s;
}

/**
 * The symbols the wider scan measures: every listed common stock and ADR (kind codes s and a) not already in the
 * $1B+ scan, in symbol order, in Yahoo's form. Symbols with "$" (preferreds) or test-like shapes are left out.
 */
export function wideScanCandidates(rows: readonly ListedRow[], inMainScan: ReadonlySet<string>, first?: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r[3] !== "s" && r[3] !== "a") continue;
    const id = yahooSymbol(r[0]);
    if (!/^[A-Z][A-Z0-9-]{0,9}$/.test(id) || inMainScan.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  // Movers round (2026-12-08): the symbols in `first` (the site's $100M list) are read before the rest, each group in
  // symbol order, so the day's listing has every list stock after the first few runs of a pass (day-listing.ts).
  return first?.size ? [...out.filter((s) => first.has(s)), ...out.filter((s) => !first.has(s))] : out;
}

/** Symbols measured per collector run, and the spark read's batch shape (20 a request, 5 at a time, as the main scan). */
export const WIDE_SLICE = 400;
export const WIDE_BATCH = 20;
export const WIDE_PARALLEL = 5;
/** Each Yahoo request's timeout: a round of requests is not started unless this much time is left before the deadline. */
export const WIDE_REQUEST_MS = 15_000;

export type WideFlag = { symbol: string; close: number; ret1: number; z: number | null; flags: ScreenId[] };
export type WideScanState = {
  /** The session (New York date) this state measures. */
  day: string;
  /** How many candidates there were when this session's pass began. */
  total: number;
  /** Next index into the candidate list. */
  cursor: number;
  /** Symbols whose bar for `day` was read and measured. */
  measured: number;
  /** Of those, closed at $1 or more. */
  atOrAboveOne: number;
  /** Symbols asked for but not answered with a bar for `day`. */
  noBar: number;
  /** Flagged symbols at $1 or more (surge, plunge, 3-month high or low). */
  flagged: WideFlag[];
  runs: number;
  startedAt: string;
  updatedAt: string;
  done: boolean;
};

export const emptyWideState = (day: string, total: number, at: string): WideScanState => ({ day, total, cursor: 0, measured: 0, atOrAboveOne: 0, noBar: 0, flagged: [], runs: 0, startedAt: at, updatedAt: at, done: total === 0 });

/** The state to continue from: the stored one when it is for this session, else a fresh one. */
export function wideStateFor(stored: unknown, day: string, total: number, at: string): WideScanState {
  const s = stored as Partial<WideScanState> | null;
  if (s && typeof s === "object" && s.day === day && Number.isFinite(s.cursor) && Array.isArray(s.flagged)) return s as WideScanState;
  return emptyWideState(day, total, at);
}

/** This run's slice of the candidate list. */
export function nextSlice(state: WideScanState, candidates: readonly string[], size = WIDE_SLICE): string[] {
  if (state.done) return [];
  return candidates.slice(state.cursor, state.cursor + Math.max(0, size));
}

/**
 * Runs `read` over batches, WIDE_PARALLEL at a time, and starts a round only when a whole request's timeout still fits
 * before `until`, so the step never passes its deadline. Returns how many symbols were asked for (a prefix of
 * `symbols`) and what came back. `now` is a clock for tests.
 */
export async function readInRounds<T>(
  symbols: readonly string[],
  until: number,
  read: (batch: string[]) => Promise<Map<string, T>>,
  now: () => number = Date.now,
  batch = WIDE_BATCH,
  parallel = WIDE_PARALLEL,
  requestMs = WIDE_REQUEST_MS,
): Promise<{ asked: number; got: Map<string, T> }> {
  const got = new Map<string, T>();
  let asked = 0;
  const per = batch * parallel;
  while (asked < symbols.length) {
    if (now() + requestMs > until) break;
    const round = symbols.slice(asked, asked + per);
    const parts: string[][] = [];
    for (let i = 0; i < round.length; i += batch) parts.push(round.slice(i, i + batch));
    const maps = await Promise.all(parts.map((p) => read(p).catch(() => new Map<string, T>())));
    for (const m of maps) for (const [k, v] of m) got.set(k, v);
    asked += round.length;
  }
  return { asked, got };
}

/** The flags for one symbol's closes on `day` (the bar dated `day`; later bars dropped), or null when it has no such bar. */
export function measureOn(closes: readonly number[], days: readonly string[], day: string): { close: number; ret1: number; z: number | null; flags: ScreenId[] } | null {
  let end = days.length - 1;
  while (end >= 0 && days[end] > day) end--;
  if (end < 0 || days[end] !== day) return null;
  // pipeline9: measured by NYSE session like the nightly scan, never across a session missing from the answer.
  const { m } = sessionMetrics(closes, days, end);
  if (!m) return null;
  // A split-like bar (five times the close before, or a fifth of it) is a split or a bad print, not a move: no flag.
  return { close: m.close, ret1: m.ret1, z: m.z, flags: splitLikeMove(m.ret1) ? [] : SCREENS.filter((s) => s.flag(m)).map((s) => s.id) };
}

/** Most flagged rows kept in one session's state (the largest moves first when there are more). */
export const WIDE_FLAG_CAP = 600;

/** Folds one run's reads into the state. Prices under $1 are measured and counted but never listed. */
export function mergeWide(
  state: WideScanState,
  asked: readonly string[],
  bars: ReadonlyMap<string, { closes: number[]; days: string[] }>,
  at: string,
  totalCandidates: number,
): WideScanState {
  const next: WideScanState = { ...state, flagged: [...state.flagged], runs: state.runs + 1, updatedAt: at };
  for (const symbol of asked) {
    const b = bars.get(symbol);
    const m = b ? measureOn(b.closes, b.days, state.day) : null;
    if (!m) {
      next.noBar += 1;
      continue;
    }
    next.measured += 1;
    if (m.close < 1) continue;
    next.atOrAboveOne += 1;
    if (m.flags.length) next.flagged.push({ symbol, close: m.close, ret1: m.ret1, z: m.z, flags: m.flags });
  }
  if (next.flagged.length > WIDE_FLAG_CAP) next.flagged = next.flagged.sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0)).slice(0, WIDE_FLAG_CAP);
  next.cursor = state.cursor + asked.length;
  next.total = Math.max(state.total, totalCandidates);
  next.done = next.cursor >= totalCandidates;
  return next;
}

/** Collector runs a whole pass takes at WIDE_SLICE a run. */
export const runsForPass = (candidates: number, slice = WIDE_SLICE): number => (candidates > 0 ? Math.ceil(candidates / Math.max(1, slice)) : 0);

/** What the Stocks and Screener tabs say about the wider scan. */
export type WideScanSummary = {
  day: string;
  total: number;
  asked: number;
  measured: number;
  atOrAboveOne: number;
  done: boolean;
  updatedAt: string;
  flagged: WideFlag[];
};

export const wideSummary = (s: WideScanState | null): WideScanSummary | null =>
  s ? { day: s.day, total: s.total, asked: Math.min(s.cursor, s.total), measured: s.measured, atOrAboveOne: s.atOrAboveOne, done: s.done, updatedAt: s.updatedAt, flagged: s.flagged.filter((f) => !splitLikeMove(f.ret1)) } : null;

// ------------------------------------------------------------------ quotes for any listing

/** A listing's latest price from Yahoo's batched read, with the source's own trade time (never the time of the read). */
export type ListingQuote = { price: number; change: number; asOf: number | null };

/** Most symbols one call may ask for (a directory page), and Yahoo's batch size. */
export const QUOTE_MAX = 50;
export const QUOTE_BATCH = 20;

/** The symbols worth asking for: Yahoo's form, upper case, de-duplicated, at most QUOTE_MAX. */
export function quoteSymbols(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    const s = yahooSymbol(String(raw ?? ""));
    if (/^[A-Z][A-Z0-9-]{0,11}$/.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= QUOTE_MAX) break;
  }
  return out;
}

/**
 * Yahoo's spark answer (range 1d, interval 1m) to quotes: the last price against the previous close, through the
 * site's quote check (a print more than the spike ratio away from the close is left out), with the trade time only
 * when it is a real time.
 */
export function parseSparkQuotes(json: unknown): Map<string, ListingQuote> {
  const out = new Map<string, ListingQuote>();
  const rows = (json as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; regularMarketTime?: number } }> }> } })?.spark?.result;
  for (const row of Array.isArray(rows) ? rows : []) {
    const meta = row?.response?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.chartPreviousClose ?? meta?.previousClose;
    if (!row?.symbol || typeof price !== "number" || !Number.isFinite(price) || price <= 0 || !prev) continue;
    if (!quoteCheck(price, prev).ok) continue;
    out.set(row.symbol.toUpperCase(), { price, change: price / prev - 1, asOf: sourceTime((meta?.regularMarketTime ?? 0) * 1000) });
  }
  return out;
}

/**
 * e2e1: the day a wide-scan refusal pauses (kv pausedDay): New York's date of the refusal, so the pause ends at New
 * York's midnight. The UTC date ended it at 19:00 or 20:00 New York time the same evening, and kept a refusal from after
 * that evening paused through the next session's whole after-close pass.
 */
export function wideScanPauseDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
