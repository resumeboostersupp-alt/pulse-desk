// FINRA consolidated short interest: twice a month, for every US stock, the shares sold short and not yet bought back
// on one settlement date, the figure from the report before, the average daily trading volume and FINRA's own days
// to cover (shares short divided by that daily volume). Pure: parsers, the date schedule, the stored shape and the
// readings. The collector and loader are in short-interest.server.ts.
//
// SOURCE. One host, api.finra.org, no key:
//   POST https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest
//   body {"limit":5000,"offset":N,"compareFilters":[{"compareType":"EQUAL","fieldName":"settlementDate","fieldValue":"YYYY-MM-DD"}]}
// Seen on 2026-12-02 (fixtures in data/fixtures/finra-short-interest/):
//   - "Accept: application/json" answers a JSON array of records; "Accept: text/plain" answers CSV with a quoted
//     header line and content-type text/plain. Both carry the same 14 fields.
//   - Headers record-total (rows matching the filter), record-offset, record-limit, record-max-limit (5000) and
//     response-payload-max-size (3mb).
//   - Settlement date 2026-11-13 had 22,538 rows, listed and OTC together, in what looks like symbol order.
//   - A stock with no trading volume carries daysToCoverQuantity 999.99; that is read here as "unknown".
// We ask for CSV (text/plain): a JSON record is about 420 characters and 5,000 of them come close to the 3 MB answer
// limit, while the same rows as CSV are about a third of that. parseAnswer reads either, chosen by the content type.
//
// DATES. Records carry the settlement date, not the day FINRA published them (several business days later; the
// exact gap is not confirmed). Every stored row keeps the moment this site FIRST saw it, and that is never changed.
//
// Nothing here has been tested as a sign of what a price does next. The wording a reader sees says so.

export const FINRA_SI_HOST = "api.finra.org";
export const FINRA_SI_URL = `https://${FINRA_SI_HOST}/data/group/otcMarket/name/consolidatedShortInterest`;
export const FINRA_SI_PAGE = "https://www.finra.org/finra-data/browse-catalog/equity-short-interest/data";
export const PAGE_SIZE = 5000;
/** Settlement dates kept in storage. */
export const KEEP_DATES = 6;
/** A settlement date is first asked for this many days after it (FINRA publishes several business days later). */
export const ASK_AFTER_DAYS = 6;
/** An empty answer for a date this many days old is final: FINRA would have published it by then. */
export const FINAL_AFTER_DAYS = 16;
/** A date that answered empty is asked again no sooner than this. */
export const EMPTY_RETRY_MS = 6 * 3600_000;
/** How far back the schedule looks for settlement dates. */
export const LOOKBACK_MONTHS = 4;

export const SI_INDEX_KEY = "short-interest-index";
export const SI_PAUSE_KEY = "short-interest-pause";
export const siDateKey = (date: string) => `short-interest:${date}`;

// ------------------------------------------------------------------ parsing

export type FinraRecord = {
  symbol: string;
  name: string;
  settlementDate: string;
  /** Shares short on the settlement date. */
  short: number;
  /** Shares short on the report before, as FINRA gives it. */
  previous: number | null;
  /** Average daily volume, as FINRA gives it. */
  adv: number | null;
  /** FINRA's days to cover; null when the volume is zero (FINRA writes 999.99) or missing. */
  daysToCover: number | null;
  market: string;
  split: boolean;
  revised: boolean;
};

const numOrNull = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const flag = (v: unknown): boolean => {
  const s = str(v).toUpperCase();
  return s !== "" && s !== "N" && s !== "NULL" && s !== "FALSE";
};

/** One record from either format (CSV gives every value as text). Null when the symbol, date or shares short are unusable. */
export function readRecord(raw: Record<string, unknown>): FinraRecord | null {
  const symbol = str(raw.symbolCode).toUpperCase();
  const settlementDate = str(raw.settlementDate);
  const short = numOrNull(raw.currentShortPositionQuantity);
  if (!symbol || !/^\d{4}-\d{2}-\d{2}$/.test(settlementDate) || short == null || short < 0) return null;
  const adv = numOrNull(raw.averageDailyVolumeQuantity);
  const dtc = numOrNull(raw.daysToCoverQuantity);
  const previous = numOrNull(raw.previousShortPositionQuantity);
  return {
    symbol,
    name: str(raw.issueName),
    settlementDate,
    short,
    previous: previous != null && previous >= 0 ? previous : null,
    adv: adv != null && adv >= 0 ? adv : null,
    daysToCover: dtc != null && dtc >= 0 && dtc < 999.99 && adv != null && adv > 0 ? dtc : null,
    market: str(raw.marketClassCode),
    split: flag(raw.stockSplitFlag),
    revised: flag(raw.revisionFlag),
  };
}

/** The JSON answer: an array of records. Anything else gives []. */
export function parseFinraJson(json: unknown): FinraRecord[] {
  if (!Array.isArray(json)) return [];
  const out: FinraRecord[] = [];
  for (const r of json) {
    if (!r || typeof r !== "object") continue;
    const rec = readRecord(r as Record<string, unknown>);
    if (rec) out.push(rec);
  }
  return out;
}

/** Splits CSV text into rows of fields: double-quoted fields, doubled quotes inside them, commas and newlines inside quotes. */
export function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += c;
      i++;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      field = "";
    } else field += c;
    i++;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

/** The CSV answer: a header line naming the fields, then one line a record. An empty field is a missing value. */
export function parseFinraCsv(text: string): FinraRecord[] {
  if (typeof text !== "string") return [];
  const rows = splitCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim());
  if (!head.includes("symbolCode") || !head.includes("settlementDate")) return [];
  const out: FinraRecord[] = [];
  for (const cells of rows.slice(1)) {
    const raw: Record<string, unknown> = {};
    head.forEach((h, k) => {
      const v = cells[k];
      raw[h] = v == null || v === "" ? null : v;
    });
    const rec = readRecord(raw);
    if (rec) out.push(rec);
  }
  return out;
}

/** Reads an answer by its content type: JSON when it says json or starts with "[", CSV otherwise. */
export function parseAnswer(contentType: string, text: string): FinraRecord[] {
  const t = text.trimStart();
  if (/json/i.test(contentType) || t.startsWith("[")) {
    try {
      return parseFinraJson(JSON.parse(text));
    } catch {
      return [];
    }
  }
  return parseFinraCsv(text);
}

/** "BRK.A", "BRK/A", "BRK A" and the site's "BRK-A" all become "BRK-A". */
export const normSymbol = (s: string) => s.trim().toUpperCase().replace(/[./ ]/g, "-");

// ------------------------------------------------------------------ requests

export class FinraRefused extends Error {
  status: number;
  constructor(status: number, why: string) {
    super(`${FINRA_SI_HOST} ${why} (${status})`);
    this.status = status;
  }
}

export function pageBody(date: string, offset: number, limit = PAGE_SIZE): string {
  return JSON.stringify({ limit, offset, compareFilters: [{ compareType: "EQUAL", fieldName: "settlementDate", fieldValue: date }] });
}

export type Page = { records: FinraRecord[]; total: number | null; count: number };

/**
 * One page for one settlement date. A 403, a 429, or a web page instead of data throws FinraRefused, and the caller
 * stops asking the host. Any other failure (a timeout, a 5xx) returns null.
 */
export async function fetchPage(date: string, offset: number, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): Promise<Page | null> {
  let res: Response;
  try {
    res = await fetchImpl(FINRA_SI_URL, {
      method: "POST",
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/plain", "Content-Type": "application/json" },
      body: pageBody(date, offset),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return null;
  }
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new FinraRefused(res.status, res.status === 429 ? "asked us to slow down" : "refused the request");
  }
  if (/text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new FinraRefused(res.status, "answered with a web page instead of data");
  }
  // FINRA's API documentation lists 204 No Content for "no data found" (not seen in the fixtures): an empty page.
  if (res.status === 204) {
    await res.body?.cancel().catch(() => undefined);
    return { records: [], total: 0, count: 0 };
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    return null;
  }
  if (/^\s*<(!doctype|html)/i.test(text)) throw new FinraRefused(res.status, "answered with a web page instead of data");
  const records = parseAnswer(type, text);
  const totalHeader = numOrNull(res.headers.get("record-total"));
  return { records, total: totalHeader, count: countRows(type, text) };
}

/**
 * Rows in an answer, usable or not, so a page with an odd row is not taken for the last page. JSON: the array's
 * length; CSV: the data lines after the header.
 */
export function countRows(contentType: string, text: string): number {
  if (/json/i.test(contentType) || text.trimStart().startsWith("[")) {
    try {
      const v = JSON.parse(text);
      return Array.isArray(v) ? v.length : 0;
    } catch {
      return 0;
    }
  }
  return Math.max(0, splitCsv(text).length - 1);
}

// ------------------------------------------------------------------ the schedule

const DAY_MS = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ms = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** The weekday on or before a date (holidays are not known here). */
export function weekdayOnOrBefore(date: string): string {
  let t = ms(date);
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= DAY_MS;
  return iso(t);
}

const prevWeekday = (date: string) => weekdayOnOrBefore(iso(ms(date) - DAY_MS));

/**
 * FINRA's settlement dates fall around the middle of the month and at its end. The usual date is the weekday on or
 * before the 15th, and the last weekday of the month. A market holiday moves it a day or two earlier, so those are
 * kept as alternates. Newest first, none after `today`.
 */
export function settlementSchedule(today: string, months = LOOKBACK_MONTHS): Array<{ date: string; alternates: string[] }> {
  const [y, m] = today.split("-").map(Number);
  const out: Array<{ date: string; alternates: string[] }> = [];
  for (let k = 0; k <= months; k++) {
    const first = new Date(Date.UTC(y, m - 1 - k, 1));
    const yy = first.getUTCFullYear();
    const mm = String(first.getUTCMonth() + 1).padStart(2, "0");
    const last = new Date(Date.UTC(yy, first.getUTCMonth() + 1, 0)).getUTCDate();
    for (const anchor of [`${yy}-${mm}-${last}`, `${yy}-${mm}-15`]) {
      const date = weekdayOnOrBefore(anchor);
      if (date > today) continue;
      const a1 = prevWeekday(date);
      out.push({ date, alternates: [a1, prevWeekday(a1)] });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ------------------------------------------------------------------ storage

/** [shares short, shares short at the report before, average daily volume, days to cover, first seen (epoch seconds), flags] */
export type CompactRow = [number, number | null, number | null, number | null, number, string];
export type DateRows = Record<string, CompactRow>;

export type DateMeta = {
  date: string;
  /** When this site first read any row for this date (ISO). Never changed. */
  firstSeen: string;
  lastRead: string;
  /** Rows FINRA said match the date (all stocks, not only the site's). */
  total: number | null;
  nextOffset: number;
  complete: boolean;
  /** Rows kept (the site's stocks). */
  kept: number;
  /** True when a newer date was already stored when this one was first read. */
  backfilled: boolean;
};

export type SiIndex = { dates: DateMeta[]; probes: Record<string, { at: string; final: boolean }> };
export type SiPause = { status: number; at: string; reason: string; until: string | null };

export const emptyIndex = (): SiIndex => ({ dates: [], probes: {} });

export function toCompact(r: FinraRecord, seenSec: number): CompactRow {
  return [r.short, r.previous, r.adv, r.daysToCover, seenSec, `${r.split ? "S" : ""}${r.revised ? "R" : ""}`];
}

/**
 * Adds a page's records to a date's rows, keeping only the site's stocks. A symbol already stored is never replaced,
 * so its first-seen time and first values stay. Returns how many were new.
 */
export function mergePage(rows: DateRows, records: readonly FinraRecord[], keep: ReadonlySet<string>, seenSec: number): number {
  let added = 0;
  for (const r of records) {
    const s = normSymbol(r.symbol);
    if (!keep.has(s) || rows[s]) continue;
    rows[s] = toCompact(r, seenSec);
    added++;
  }
  return added;
}

/**
 * The next settlement date to read, or null. In order: a date already being read; otherwise the newest scheduled
 * date (or holiday alternate) that is old enough to be published, not stored, and not answered empty recently. Once
 * KEEP_DATES are stored, only dates newer than the oldest kept count, so a date dropped from storage is not read again.
 */
export function nextDate(index: SiIndex, nowMs: number): string | null {
  const open = index.dates.find((d) => !d.complete);
  if (open) return open.date;
  const today = iso(nowMs);
  const stored = new Set(index.dates.map((d) => d.date));
  const oldestKept = index.dates.length >= KEEP_DATES ? index.dates.map((d) => d.date).sort()[0] : null;
  const empty = (date: string) => {
    const p = index.probes[date];
    return p != null && (p.final || nowMs - Date.parse(p.at) < EMPTY_RETRY_MS);
  };
  const due = (date: string) => nowMs - ms(date) >= ASK_AFTER_DAYS * DAY_MS;
  const candidates: string[] = [];
  for (const slot of settlementSchedule(today)) {
    // A slot is covered when its usual date or an alternate is stored.
    if ([slot.date, ...slot.alternates].some((d) => stored.has(d))) continue;
    candidates.push(slot.date);
    const primaryFinal = index.probes[slot.date]?.final === true;
    if (primaryFinal) candidates.push(...slot.alternates);
  }
  return candidates.find((d) => due(d) && !empty(d) && (oldestKept == null || d > oldestKept)) ?? null;
}

/** Whether an empty answer for this date should be taken as final (FINRA would have published it by now). */
export const emptyIsFinal = (date: string, nowMs: number) => nowMs - ms(date) >= FINAL_AFTER_DAYS * DAY_MS;

/** Keeps the newest KEEP_DATES dates; returns the kept index and the dates dropped. Probes outside the schedule are dropped too. */
export function trimIndex(index: SiIndex, nowMs: number): { index: SiIndex; dropped: string[] } {
  const sorted = [...index.dates].sort((a, b) => (a.date < b.date ? 1 : -1));
  const kept = sorted.slice(0, KEEP_DATES);
  const dropped = sorted.slice(KEEP_DATES).map((d) => d.date);
  const window = iso(nowMs - (LOOKBACK_MONTHS + 1) * 31 * DAY_MS);
  const probes = Object.fromEntries(Object.entries(index.probes).filter(([d]) => d >= window));
  return { index: { dates: kept, probes }, dropped };
}

// ------------------------------------------------------------------ readings

export type Reading = {
  symbol: string;
  name: string | null;
  date: string;
  short: number;
  previous: number | null;
  /** Change in shares short since the report before, as a fraction (0.1 = up 10%). Null across a split or with no earlier figure. */
  change: number | null;
  adv: number | null;
  daysToCover: number | null;
  /** Days to cover on the previous stored date, when that date is stored. */
  daysToCoverBefore: number | null;
  previousDate: string | null;
  split: boolean;
  revised: boolean;
  /** When this site first saw this row (ISO). */
  firstSeen: string;
  /** dataaudit6 G4 (M21): the company files with the SEC as a foreign issuer (6-K, 20-F or 40-F): FINRA's count is US venues only. */
  foreign?: boolean;
};

export function reading(symbol: string, date: string, row: CompactRow, before: CompactRow | null, previousDate: string | null, name: string | null): Reading {
  const [short, previous, adv, dtc, seen, flags] = row;
  const split = flags.includes("S");
  return {
    symbol,
    name,
    date,
    short,
    previous,
    change: !split && previous != null && previous > 0 ? short / previous - 1 : null,
    adv,
    daysToCover: dtc,
    daysToCoverBefore: before ? before[3] : null,
    previousDate: before ? previousDate : null,
    split,
    revised: flags.includes("R"),
    firstSeen: new Date(seen * 1000).toISOString(),
  };
}

/** The lists the section shows. Rises count only stocks with at least this many shares short at the report before. */
export const RISE_MIN_PREVIOUS = 100_000;
export const LIST_SIZE = 15;

export type SiBoard = {
  date: string;
  previousDate: string | null;
  firstSeen: string;
  backfilled: boolean;
  stocks: number;
  highest: Reading[];
  rises: Reading[];
};

export function buildBoard(meta: DateMeta, rows: DateRows, prior: { date: string; rows: DateRows } | null, names: ReadonlyMap<string, string>): SiBoard {
  const all = Object.entries(rows).map(([s, r]) => reading(s, meta.date, r, prior?.rows[s] ?? null, prior?.date ?? null, names.get(s) ?? null));
  const bySymbol = (a: Reading, b: Reading) => (a.symbol < b.symbol ? -1 : 1);
  const highest = all
    .filter((r) => r.daysToCover != null)
    .sort((a, b) => b.daysToCover! - a.daysToCover! || bySymbol(a, b))
    .slice(0, LIST_SIZE);
  const rises = all
    .filter((r) => r.change != null && r.change > 0 && (r.previous ?? 0) >= RISE_MIN_PREVIOUS)
    .sort((a, b) => b.change! - a.change! || bySymbol(a, b))
    .slice(0, LIST_SIZE);
  return { date: meta.date, previousDate: prior?.date ?? null, firstSeen: meta.firstSeen, backfilled: meta.backfilled, stocks: all.length, highest, rises };
}

// ------------------------------------------------------------------ plain words

/**
 * dataaudit6 G4 (first audit M21: BIP +625%, CNQ +244%, ING +177%). FINRA's short interest counts positions its member
 * firms (US brokers) carry. A company listed at home abroad (it files 6-K, 20-F or 40-F with the SEC) is shorted mostly
 * there, so the US count is a slice and can swing by multiples as positions move between venues.
 */
export function foreignNote(foreign: boolean | undefined): string | null {
  return foreign ? "Files with the SEC as a foreign company (6-K, 20-F or 40-F): FINRA counts only shares sold short through US brokers, so a listing on its home market, if it has one, is left out of this figure and its change." : null;
}

/** Marks the readings of companies that file as foreign issuers. */
export function markForeign(board: SiBoard, foreign: ReadonlySet<string>): SiBoard {
  const mark = (r: Reading): Reading => (foreign.has(r.symbol) ? { ...r, foreign: true } : r);
  return { ...board, highest: board.highest.map(mark), rises: board.rises.map(mark) };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function longDate(date: string): string {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function shares(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} billion`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2)} million`;
  return Math.round(n).toLocaleString("en-US");
}

export const dayWord = (d: number) => `${d.toFixed(1)} ${d.toFixed(1) === "1.0" ? "day" : "days"}`;

/** One stock's reading in full sentences, for a card beside the stock. */
export function noteFor(r: Reading): string {
  const parts: string[] = [];
  parts.push(`On ${longDate(r.date)}, ${shares(r.short)} shares of ${r.name ?? r.symbol} had been sold short and not yet bought back, according to FINRA.`);
  if (r.split) parts.push("FINRA marks a stock split in this period, so this cannot be compared with the report before.");
  else if (r.change != null) {
    const pct = Math.abs(r.change * 100);
    parts.push(pct < 0.5 ? "That is about the same as FINRA's report before, about two weeks earlier." : `That is ${r.change > 0 ? "up" : "down"} ${pct.toFixed(pct < 10 ? 1 : 0)}% from FINRA's report before, about two weeks earlier.`);
  }
  if (r.daysToCover != null && r.adv != null) {
    let s = `About ${shares(r.adv)} shares trade on a usual day; if every one of them went to buying these back, it would take about ${dayWord(r.daysToCover)}`;
    if (r.daysToCoverBefore != null && r.previousDate) s += `, against ${dayWord(r.daysToCoverBefore)} on ${longDate(r.previousDate)}`;
    parts.push(`${s}.`);
  } else parts.push("FINRA lists no usual daily trading for it, so there is no figure for how long buying them back would take.");
  parts.push(`This site first saw this report on ${longDate(r.firstSeen)}. It has not been tested here as a sign of where the price goes next.`);
  return parts.join(" ");
}

/** Notes for the asked symbols that have a reading; symbols without one are left out. */
export function notesFrom(readings: ReadonlyMap<string, Reading>, symbols: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of symbols) {
    const r = readings.get(normSymbol(s));
    if (r) out[s] = noteFor(r);
  }
  return out;
}
