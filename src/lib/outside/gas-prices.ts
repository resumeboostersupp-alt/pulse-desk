// AAA's national average price of regular gasoline (gasprices.aaa.com, a public page, no key). Polymarket's "Gas
// prices on <date>?" and "What will gas hit ...?" questions and Kalshi's weekly and monthly gas series (KXAAAGASW,
// KXAAAGASM) settle on the "Current Avg." row of the "Regular" column of this page's "National average gas prices"
// table, so this reader reads that table: today's figure, yesterday's, a week ago and a month ago, the "Price as of"
// date, and which of the question's ranges today's figure is in.
//
// Context only. The page gives five points of history (today, yesterday, a week, a month and a year ago); that is
// not enough to state a measured spread of daily moves, so no chance is worked out. On the question's own date, once
// the page's "Price as of" date is that date, the figure here is normally the one the question settles on; the read
// says so in words and still sets no chance (a decided question adds nothing to the record).
//
// The page answered a plain script request with its full table on 2026-12-02 (no challenge). Its terms were not
// seen to forbid reading; one request, kept for 30 minutes, serves every gas question.
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const PAGE_URL = "https://gasprices.aaa.com/";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const CACHE_MS = 30 * 60_000;

export type AaaNational = {
  current: number;
  yesterday: number | null;
  weekAgo: number | null;
  monthAgo: number | null;
  yearAgo: number | null;
  /** The "Price as of" date as YYYY-MM-DD, when the page shows it. */
  asOf: string | null;
};

/** One band of an outcome label: lower and upper bounds (null = open) and whether each bound counts. */
export type Band = { lo: number | null; hi: number | null; loIn: boolean; hiIn: boolean };

/** A number as written on an exchange: "$3.4700", "225,000", "225K", "8.5k", "1.2M". Null when it is not one. */
export function parseAmount(s: string): number | null {
  const m = (s ?? "").trim().match(/^\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmM])?$/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const mult = m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1;
  return Math.round(n * mult * 1e6) / 1e6;
}

/**
 * An outcome label read as a band of numbers: "82+", "<$3.4700", "$3.4700-3.4799", "Above 80", "Below 60",
 * "At least 225K", "200,000 to 209,999", "Between 3.40 and 3.50", "≥ 90". A suffix after a dash range ("200-210K")
 * applies to both ends. Null for anything else; "↑ $3.62" (a "will it touch" arrow) is not a band.
 */
export function parseBand(label: string): Band | null {
  const s = (label ?? "").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  if (!s || /[↑↓]/.test(s)) return null;
  const NUM = String.raw`\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*[kKmM]?`;
  let m = s.match(new RegExp(`^(?:between )?(${NUM})\\s*(?:-|to|and)\\s*(${NUM})%?$`, "i"));
  if (m) {
    let a = m[1].trim();
    const b = m[2].trim();
    const suffix = b.match(/[kKmM]$/)?.[0];
    if (suffix && !/[kKmM]$/.test(a)) a += suffix;
    const lo = parseAmount(a);
    const hi = parseAmount(b);
    if (lo == null || hi == null || hi < lo) return null;
    return { lo, hi, loIn: true, hiIn: true };
  }
  m = s.match(new RegExp(`^(${NUM})%?\\s*(\\+|or (?:more|higher|above)|and (?:up|above))$`, "i"));
  if (m) {
    const lo = parseAmount(m[1]);
    return lo == null ? null : { lo, hi: null, loIn: true, hiIn: false };
  }
  m = s.match(new RegExp(`^(${NUM})%?\\s*(?:or (?:less|lower|below|fewer))$`, "i"));
  if (m) {
    const hi = parseAmount(m[1]);
    return hi == null ? null : { lo: null, hi, loIn: false, hiIn: true };
  }
  m = s.match(new RegExp(`^(<=|≤|>=|≥|<|>|above|over|more than|greater than|higher than|below|under|less than|fewer than|lower than|at least|at most|no more than|no less than)\\s*(${NUM})%?$`, "i"));
  if (m) {
    const n = parseAmount(m[2]);
    if (n == null) return null;
    const op = m[1].toLowerCase();
    if (op === ">=" || op === "≥" || op === "at least" || op === "no less than") return { lo: n, hi: null, loIn: true, hiIn: false };
    if (op === "<=" || op === "≤" || op === "at most" || op === "no more than") return { lo: null, hi: n, loIn: false, hiIn: true };
    if (/^(>|above|over|more than|greater than|higher than)$/.test(op)) return { lo: n, hi: null, loIn: false, hiIn: false };
    return { lo: null, hi: n, loIn: false, hiIn: false };
  }
  return null;
}

/** Whether a figure falls inside a band. */
export function inBand(x: number, b: Band): boolean {
  if (b.lo != null && (b.loIn ? x < b.lo : x <= b.lo)) return false;
  if (b.hi != null && (b.hiIn ? x > b.hi : x >= b.hi)) return false;
  return true;
}

/** The outcome labels of a question whose band holds the figure: none when no label is a band. */
export function bandsHolding(x: number, outcomes: Array<{ label: string }>): { parsed: number; holding: string[] } {
  let parsed = 0;
  const holding: string[] = [];
  for (const o of outcomes ?? []) {
    const b = parseBand(o.label ?? "");
    if (!b) continue;
    parsed++;
    if (inBand(x, b)) holding.push(o.label);
  }
  return { parsed, holding };
}

const money = (n: string) => {
  const m = n.match(/\$\s*(\d+\.\d+)/);
  return m ? Number(m[1]) : null;
};

/**
 * The national table from the page's HTML: the first price cell after each row's name is the Regular column (the
 * table's columns are Regular, Mid-Grade, Premium, Diesel, E85). Null when the "Current Avg." row or the Regular
 * heading is missing, or a figure is outside $1 to $10.
 */
export function parseAaaNational(html: string): AaaNational | null {
  if (typeof html !== "string") return null;
  const start = html.search(/<span>National<\/span>\s*average gas prices/i);
  if (start < 0) return null;
  const seg = html.slice(start, start + 6000);
  const head = seg.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] ?? "";
  const cols = [...head.matchAll(/<th>([^<]*)<\/th>/gi)].map((m) => m[1].trim()).filter(Boolean);
  if (cols[0] !== "Regular") return null;
  const row = (name: string): number | null => {
    const m = seg.match(new RegExp(`<td>\\s*${name}\\s*</td>\\s*<td>([^<]*)</td>`, "i"));
    const v = m ? money(m[1]) : null;
    return v != null && v >= 1 && v <= 10 ? v : null;
  };
  const current = row("Current Avg\\.");
  if (current == null) return null;
  const asOfRaw = html.match(/Price as of(?:<br\s*\/?>|\s)*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
  let asOf: string | null = null;
  if (asOfRaw) {
    const y = asOfRaw[3].length === 2 ? 2000 + Number(asOfRaw[3]) : Number(asOfRaw[3]);
    asOf = `${y}-${asOfRaw[1].padStart(2, "0")}-${asOfRaw[2].padStart(2, "0")}`;
  }
  return { current, yesterday: row("Yesterday Avg\\."), weekAgo: row("Week Ago Avg\\."), monthAgo: row("Month Ago Avg\\."), yearAgo: row("Year Ago Avg\\."), asOf };
}

export const STATES = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|los angeles|san francisco|chicago|nyc|\bCA\b|\bTX\b|\bFL\b|\bNY\b)\b/i;
// Other fuels, other countries' averages and things that are not a pump price.
const NOT_REGULAR = /natural gas|\bNG\b|henry hub|diesel|premium|mid-?grade|\bE85\b|jet fuel|heating oil|propane|\bgas fees?\b|\bgwei\b|ethereum|\bETH\b|gas tax|gas station|gaza|uk petrol|petrol|canada|europe|crude|\bWTI\b|brent|futures|\bRBOB\b/i;

export type GasQuestion = { touch: boolean };

/**
 * Whether a question settles on AAA's US national average of regular gasoline: the title names gas prices (or "gas
 * hit"), AAA is named in the title or rules, no state, city or other fuel is named, and the rules (when present)
 * speak of the national average. Null otherwise.
 */
export function matchGasQuestion(q: Pick<OutsideQuestion, "title" | "rules">): GasQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\b(?:gas(?:oline)? prices?|average (?:price of )?gas(?:oline)?|gas hit|price of (?:regular )?gas(?:oline)?|gas average)\b/i.test(title)) return null;
  if (NOT_REGULAR.test(title) || STATES.test(title)) return null;
  // A comparison of two dates ("higher in January than December") is not a level.
  if (/\bthan (?!\$?\d)/i.test(title)) return null;
  if (!/\bAAA\b|gasprices\.aaa\.com/i.test(`${title}\n${rules}`)) return null;
  const rulesNoUs = rules.replace(/united states/gi, "");
  if (STATES.test(rulesNoUs.replace(/\bTX\b|\bCA\b|\bFL\b|\bNY\b/g, ""))) return null;
  // A state's page on AAA's site (Kalshi's state gas series link gasprices.aaa.com/?state=CA).
  if (/[?&]state=[A-Z]{2}\b|state gas price averages|\bstate average\b/i.test(rules)) return null;
  if (rules && !/national average|national|\bUS\b|U\.S\./i.test(rules)) return null;
  if (/\b(?:diesel|premium|mid-?grade|E85)\b/i.test(rules) && !/regular/i.test(rules)) return null;
  // "Will it hit / reach", and Kalshi's "above or below $4 by Dec 31" (the year's highest or lowest), ask about any day
  // in a period, not one day's figure.
  const touch = /\bhit\b|\breach\b|\btouch\b|any date|any day|at any (?:time|point)|above or below|\bby (?:the )?end\b|\bby (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d/i.test(title) || /for any date|highest|lowest|maximum|minimum/i.test(rules);
  return { touch };
}

const usd = (n: number) => `$${n.toFixed(4)}`;
const cents = (n: number) => `${(Math.abs(n) * 100).toFixed(1)}¢`;

function moveLine(now: number, then: number | null, span: string, days: number): string | null {
  if (then == null) return null;
  const d = now - then;
  if (Math.abs(d) < 0.0005) return `about the same as ${span}`;
  return `${d > 0 ? "up" : "down"} ${cents(d)} on ${span} (about ${cents(d / days)} a day)`;
}

/** The read for a matched question. Pure. */
export function buildGasRead(q: OutsideQuestion, gas: AaaNational, match: GasQuestion, now: number): OutsideRead {
  const { parsed, holding } = bandsHolding(gas.current, q.outcomes ?? []);
  const asOfText = gas.asOf ? ` (price as of ${gas.asOf})` : "";
  const parts = [`${usd(gas.current)} today${asOfText}`];
  if (gas.yesterday != null) parts.push(`yesterday ${usd(gas.yesterday)}`);
  if (gas.weekAgo != null) parts.push(`a week ago ${usd(gas.weekAgo)}`);
  if (gas.monthAgo != null) parts.push(`a month ago ${usd(gas.monthAgo)}`);
  const moves = [moveLine(gas.current, gas.weekAgo, "the week", 7), moveLine(gas.current, gas.monthAgo, "the month", 30)].filter(Boolean).join("; ");
  let where = "";
  if (match.touch) where = "This question asks whether the average reaches a level on any day in its period, so the figure today only says where the average starts from. ";
  else if (parsed > 0) where = holding.length ? `Today's figure is in the range "${holding.join('", "')}". ` : "Today's figure is in none of this question's ranges as listed. ";
  const closeDay = q.closesAt ? new Date(Date.parse(q.closesAt) - 5 * 3600_000).toISOString().slice(0, 10) : null;
  const sameDay = !match.touch && closeDay && gas.asOf === closeDay;
  const daysLeft = q.closesAt ? (Date.parse(q.closesAt) - now) / 86_400_000 : NaN;
  const timing = sameDay
    ? "The page's \"Price as of\" date is the question's date, so this is normally the figure the question settles on (it takes the figure shown at 10:00 AM ET). "
    : Number.isFinite(daysLeft) && daysLeft > 0
      ? `The question settles in about ${daysLeft < 2 ? `${Math.max(1, Math.round(daysLeft * 24))} hours` : `${Math.round(daysLeft)} days`}; AAA posts one new figure a day, early each morning. `
      : "";
  return {
    id: "aaa-gas",
    source: "AAA (national average gas price)",
    url: PAGE_URL,
    label: "AAA's US national average for a gallon of regular gasoline",
    value: parts.join("; "),
    detail:
      `AAA's daily average for regular gasoline across US stations is the figure this question settles on. ${where}${timing}` +
      `${moves ? `It is ${moves}. ` : ""}` +
      `Past moves are not a forecast: a change in oil or wholesale prices can turn the trend within days.`,
    asOf: new Date(now).toISOString(),
  };
}

let cache: { at: number; gas: AaaNational } | null = null;

// ------------------------------------------------------------------ AAA's refusal (feeds round 2, 2026-12-08)
//
// AAA's page answered 403 to this deployment from 2026-12-05, and loadAaa used to ask again on every call (a failure
// was never kept), so each gas question, the Macro tab and the gas model asked a refusing host again and again. Now a
// refusal (403, 418, 429, 451, or a challenge page) is written to kv "aaa-gas-refusal" keyed by host and kept in
// memory, and AAA is not asked again by any instance until a person removes that row. The refusal is accepted for
// good in the source watch (ACCEPTED_REFUSED_HOSTS), so it is not an alarm.

export const AAA_HOST = "gasprices.aaa.com";
export const AAA_REFUSAL_KEY = "aaa-gas-refusal";
const REFUSING = new Set([403, 418, 429, 451]);
/** A refusal as AAA answers it: a refusing status, or a challenge page. Pure. */
export const isAaaRefusal = (status: number, challenge: string | null) => REFUSING.has(status) || (challenge ?? "").toLowerCase() === "challenge";

/** Where the refusal is kept; the default is the kv table, reached lazily so the pure parts load under plain Node. */
export type RefusalStore = { get: () => Promise<{ at: string; status: number } | null>; set: (status: number, at: string) => Promise<void> };
type KvSql = (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ value: unknown }>>;
const kvSql = async (): Promise<KvSql> => ((await (await import("@/lib/db")).getSql()) as unknown as KvSql);
const kvStore: RefusalStore = {
  get: async () => {
    try {
      const sql = await kvSql();
      const [row] = await sql`select value from kv where key = ${AAA_REFUSAL_KEY}`;
      const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as Record<string, { at?: unknown; status?: unknown }> | undefined;
      const h = v?.[AAA_HOST];
      return h && typeof h.at === "string" ? { at: h.at, status: Number(h.status) || 0 } : null;
    } catch {
      return null;
    }
  },
  set: async (status, at) => {
    try {
      const sql = await kvSql();
      await sql`insert into kv (key, value, at) values (${AAA_REFUSAL_KEY}, ${JSON.stringify({ [AAA_HOST]: { status, at } })}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
    } catch {
      /* the in-memory hold still keeps this instance away */
    }
  },
};
let refusedMem: { at: string; status: number } | null = null;
/** For tests: forget the cached figures and the in-memory refusal. */
export function forgetAaa(): void {
  cache = null;
  refusedMem = null;
  eiaCache = null;
}

/**
 * The AAA page, read at most once every 30 minutes and never after a refusal. Never throws: a failure gives null (and
 * is not kept); a refusal gives null and is written down so no instance asks again.
 */
export async function loadAaa(now: number, deps: { fetch?: typeof fetch; store?: RefusalStore } = {}): Promise<AaaNational | null> {
  if (cache && now - cache.at < CACHE_MS) return cache.gas;
  if (refusedMem) return null;
  const store = deps.store ?? kvStore;
  const kept = await store.get().catch(() => null);
  if (kept) {
    refusedMem = kept;
    return null;
  }
  try {
    const res = await (deps.fetch ?? fetch)(PAGE_URL, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (isAaaRefusal(res.status, res.headers.get("cf-mitigated"))) {
      await res.body?.cancel().catch(() => undefined);
      refusedMem = { at: new Date(now).toISOString(), status: res.status };
      await store.set(res.status, refusedMem.at);
      return null;
    }
    if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const gas = parseAaaNational(await res.text());
    if (gas) cache = { at: now, gas };
    return gas;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ EIA's weekly average, when AAA is not read

/** EIA's weekly US regular gasoline retail price (FRED series GASREGW, read through the keyed FRED API). */
export const EIA_GAS_SERIES = "GASREGW";
export const EIA_GAS_PAGE = "https://fred.stlouisfed.org/series/GASREGW";
export type EiaGas = { date: string; value: number; prior: { date: string; value: number } | null };
const EIA_CACHE_MS = 6 * 3600_000;
let eiaCache: { at: number; gas: EiaGas } | null = null;

/** The newest two weekly points as an EiaGas; null when there is no finite newest value (a gap is never a zero). Pure. */
export function eiaGasFrom(points: ReadonlyArray<{ d: string; v: number }>): EiaGas | null {
  const ok = points.filter((p) => typeof p.d === "string" && Number.isFinite(p.v) && p.v > 0);
  const last = ok.at(-1);
  if (!last) return null;
  const prev = ok.at(-2);
  return { date: last.d, value: last.v, prior: prev ? { date: prev.d, value: prev.v } : null };
}

/** EIA's weekly figure, kept six hours (it changes once a week, on Mondays). Never throws. */
export async function loadEiaGas(now: number): Promise<EiaGas | null> {
  if (eiaCache && now - eiaCache.at < EIA_CACHE_MS) return eiaCache.gas;
  try {
    const { fredSeries } = await import("../fred.ts");
    const read = await fredSeries(EIA_GAS_SERIES);
    // A committed snapshot is not this week's figure: only the live API read is used.
    if (read.source !== "api") return null;
    const gas = eiaGasFrom(read.points);
    if (gas) eiaCache = { at: now, gas };
    return gas;
  } catch {
    return null;
  }
}

/**
 * The read for a gas question while AAA is not read: EIA's weekly average, said plainly to be a different survey from
 * the one the question settles on, so no range is named as holding and no chance is set. Pure.
 */
export function buildEiaGasRead(q: OutsideQuestion, eia: EiaGas, now: number): OutsideRead {
  void q;
  const move = eia.prior ? `; the week before (${eia.prior.date}) $${eia.prior.value.toFixed(3)}` : "";
  return {
    id: "eia-gas",
    source: "EIA weekly retail gasoline (through FRED)",
    url: EIA_GAS_PAGE,
    label: "EIA's weekly US average for a gallon of regular gasoline",
    value: `$${eia.value.toFixed(3)} in the week of ${eia.date}${move}`,
    detail:
      "This question settles on AAA's daily national average, which this site cannot read: AAA's page refuses this site's requests. " +
      "EIA's figure is a different survey (one Monday reading a week), so it can differ from AAA's by several cents and is not the settlement figure. " +
      "It shows where pump prices were in the latest week only; no range is named as holding.",
    asOf: new Date(now).toISOString(),
  };
}

export const gasPricesReader: OutsideReader = async (question, now) => {
  try {
    const match = matchGasQuestion(question);
    if (!match) return [];
    if (question.closesAt && Date.parse(question.closesAt) < now - 86_400_000) return [];
    const gas = await loadAaa(now);
    if (gas) return [buildGasRead(question, gas, match, now)];
    const eia = await loadEiaGas(now);
    return eia ? [buildEiaGasRead(question, eia, now)] : [];
  } catch {
    return [];
  }
};

export default gasPricesReader;
