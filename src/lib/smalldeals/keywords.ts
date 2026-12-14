// Small-company deals, keyword discovery (owneryes, owner 2026-12-14, looking at the empty tab: "There are no deals
// here. There must be deals use strategic investments and partnerships as example key words"). Pure.
//
// Two ways in, besides the reader's own walk through each company's filing list:
//   filings  the SEC's full-text search (efts.sec.gov) asked for deal phrases in 8-K, 6-K, Schedule 13D, S-1 and 424B
//            papers of the last 12 months, newest month first, one phrase at a time, 100 hits a page. A hit whose filer
//            is a band company (by CIK, else by ticker) becomes a candidate the reader reads and the classifier judges,
//            exactly as it judges every other filing (strategic, financing, partnership or other: the classifier's call,
//            machine-made). The phrase only finds the filing; it decides nothing.
//   news     the site's own stored headlines (news_items, already read by the allowed news readers; nothing is fetched
//            for this), scanned for the same phrases and a band company's ticker or full name. Shown under "From the
//            news, awaiting the filing" until a filing of the same company from a day before to 30 days after turns up.

export const DEAL_PHRASES: readonly string[] = [
  "strategic investment",
  "strategic partnership",
  "strategic alliance",
  "equity investment",
  // With a named corporate buyer the classifier calls it strategic; with a fund that finances small issuers, financing.
  "securities purchase agreement",
  "collaboration agreement",
  "joint venture",
  "license agreement",
  "distribution agreement",
  "memorandum of understanding",
];

/** Forms asked: news filings, the 5% holder's report, and registration papers and prospectuses that name the buyer. */
export const KEYWORD_FORMS: readonly string[] = ["8-K", "6-K", "SC 13D", "S-1", "424B3", "424B4", "424B5"];
/** Hits a full-text search page holds, and the deepest offset it serves. */
export const EFTS_PAGE = 100;
export const EFTS_MAX_FROM = 9_900;
export const KEYWORD_MONTHS = 12;

/** One full-text search page. Built here; asked only by the deployed server through the site's one SEC helper. */
export function keywordQueryUrl(q: { phrase: string; start: string; end: string; from: number }): string {
  const p = new URLSearchParams({ q: `"${q.phrase}"`, dateRange: "custom", startdt: q.start, enddt: q.end, forms: KEYWORD_FORMS.join(",") });
  if (q.from > 0) p.set("from", String(q.from));
  return `https://efts.sec.gov/LATEST/search-index?${p.toString()}`;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type Slice = { start: string; end: string };

/** The last 12 months as calendar-month slices, newest first; the newest ends today and the oldest starts a year ago. */
export function monthSlices(now: number, months = KEYWORD_MONTHS): Slice[] {
  const today = iso(now);
  const from = iso(Date.UTC(new Date(now).getUTCFullYear() - 1, new Date(now).getUTCMonth(), new Date(now).getUTCDate()));
  const out: Slice[] = [];
  const d = new Date(now);
  for (let i = 0; i <= months; i++) {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() - i;
    const first = iso(Date.UTC(y, m, 1));
    const last = iso(Date.UTC(y, m + 1, 0));
    const start = first < from ? from : first;
    const end = last > today ? today : last;
    if (start <= end) out.push({ start, end });
  }
  return out;
}

export type KeywordState = {
  /** "phrase|first day of the month" -> the day the slice was last read to its end. */
  done?: Record<string, string>;
  /** The slice being paged through, and the next offset. */
  cursor?: { key: string; from: number } | null;
};
export type KeywordQuery = { phrase: string; start: string; end: string; from: number; key: string };

const sliceKey = (phrase: string, s: Slice) => `${phrase}|${s.start.slice(0, 8)}01`;

/**
 * The next page to ask, or null when every slice is read. A slice is read once it was read to its end on or after its
 * last day, so the current month (which ends today) is asked again each day and older months are not.
 */
export function nextQuery(state: KeywordState, now: number): KeywordQuery | null {
  const slices = monthSlices(now);
  const pending: KeywordQuery[] = [];
  for (const s of slices)
    for (const phrase of DEAL_PHRASES) {
      const key = sliceKey(phrase, s);
      const doneOn = state.done?.[key];
      if (!doneOn || doneOn < s.end) pending.push({ phrase, start: s.start, end: s.end, from: 0, key });
    }
  if (!pending.length) return null;
  const c = state.cursor;
  const at = c ? pending.find((p) => p.key === c.key) : undefined;
  return at ? { ...at, from: Math.max(0, Math.min(c!.from, EFTS_MAX_FROM)) } : pending[0];
}

// ---------------------------------------------------------------- the band join

export type EftsFiling = { adsh: string; date: string; filer: string; tickers: string[]; cik: string; items: string[]; url: string; form?: string; ciks?: string[] };
export type BandHit = EftsFiling & { symbol: string; joinedBy: "cik" | "ticker" };

const tickerKey = (s: string) => String(s ?? "").trim().toUpperCase().replace(/[.\/]/g, "-");

/** Filings whose filer is a band company: by CIK first, then by any ticker the search shows for the filer. */
export function joinBand(filings: readonly EftsFiling[], band: { byCik: ReadonlyMap<string, { symbol: string }>; symbols: ReadonlySet<string> }): BandHit[] {
  const bySymbol = new Map<string, string>();
  for (const s of band.symbols) bySymbol.set(tickerKey(s), s);
  const out: BandHit[] = [];
  for (const f of filings) {
    // A Schedule 13D carries the holder's CIK and the company's: any of them can be the band company.
    const c = [f.cik, ...(f.ciks ?? [])].map((x) => String(Number(x))).find((x) => band.byCik.has(x));
    const row = c ? band.byCik.get(c) : undefined;
    if (row && c) {
      out.push({ ...f, cik: c, symbol: row.symbol, joinedBy: "cik" });
      continue;
    }
    const sym = f.tickers.map((t) => bySymbol.get(tickerKey(t))).find(Boolean);
    if (sym) out.push({ ...f, symbol: sym, joinedBy: "ticker" });
  }
  return out;
}

// ---------------------------------------------------------------- the news scan

const PHRASE_RES = DEAL_PHRASES.map((p) => [p, new RegExp(`\\b${p.split(" ").join("\\s+")}s?\\b`, "i")] as const);

/** The first deal phrase in a text, or null. Plurals count ("strategic investments"). */
export function phraseIn(text: string): string | null {
  for (const [p, re] of PHRASE_RES) if (re.test(text)) return p;
  return null;
}

/**
 * A listing's name cut to what a headline prints: no share-class words, nothing after a comma, no legal suffix.
 * Null when what is left is a single word or under 8 letters (too loose to match a headline on its own).
 */
export function headlineName(name: string): string | null {
  let n = String(name ?? "").replace(/\s+(Common Stock|Ordinary Shares?|Class [A-Z].*|American Depositary.*|Depositary Shares?.*|Units?|Warrants?)\b.*$/i, "");
  n = n.split(",")[0].replace(/\s+(Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?|Limited|plc|LLC|L\.P\.|N\.V\.|S\.A\.|AG|SE|Holdings?)$/i, "").trim();
  if (n.split(/\s+/).length < 2 || n.replace(/[^A-Za-z]/g, "").length < 8) return null;
  return n;
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A stored headline that holds a deal phrase and names a band company: by the tickers the news pipeline tagged, else by
 * the company's full name as printed (case kept, two words or more). Null otherwise.
 */
export function newsMatch(item: { title: string; snippet: string; tickers: readonly string[] }, band: { symbols: ReadonlySet<string>; names: ReadonlyMap<string, string> }): { symbol: string; phrase: string } | null {
  const text = `${item.title} ${item.snippet}`;
  const phrase = phraseIn(text);
  if (!phrase) return null;
  const sym = item.tickers.find((t) => band.symbols.has(t));
  if (sym) return { symbol: sym, phrase };
  for (const [name, symbol] of band.names) {
    if (name.split(/\s+/).length < 2) continue;
    if (new RegExp(`(^|[^A-Za-z0-9])${escRe(name)}(?![A-Za-z0-9])`).test(text)) return { symbol, phrase };
  }
  return null;
}

// ---------------------------------------------------------------- the news row giving way to the filing row

export type Lead = {
  id: string;
  kind: "filing" | "news";
  symbol: string;
  /** Filing day, or the news item's day. */
  day: string;
  phrase: string;
  url: string;
  title: string | null;
  source: string;
  accession: string | null;
  form: string | null;
};

const addDays = (day: string, n: number) => iso(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000);
/** A filing of the same company from a day before the news to 30 days after it backs the news row. */
export const NEWS_FILING_DAYS = Object.freeze({ before: 1, after: 30 });

/** News rows not yet backed by a filing (newest first), and how many gave way to a filing row. */
export function mergeLeads(news: readonly Lead[], filings: ReadonlyArray<{ symbol: string; day: string }>): { awaiting: Lead[]; replaced: number } {
  const bySym = new Map<string, string[]>();
  for (const f of filings) bySym.set(f.symbol, [...(bySym.get(f.symbol) ?? []), f.day]);
  const awaiting: Lead[] = [];
  let replaced = 0;
  for (const n of news) {
    const lo = addDays(n.day, -NEWS_FILING_DAYS.before);
    const hi = addDays(n.day, NEWS_FILING_DAYS.after);
    if ((bySym.get(n.symbol) ?? []).some((d) => d >= lo && d <= hi)) replaced++;
    else awaiting.push(n);
  }
  awaiting.sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id));
  return { awaiting, replaced };
}

// ---------------------------------------------------------------- which stored headlines may be used

/** Sources whose stored headlines are not used: GlobeNewswire refused this site (owner brief 2026-12-14). */
export const NEWS_NOT_USED: readonly string[] = ["globenewswire"];
/** Google News is not used before this time (owner brief 2026-12-14: "not news.google before 12-15"). */
export const GOOGLE_NEWS_FROM = Date.parse("2026-12-15T00:00:00Z");

/** Whether a stored headline from this source may feed the deal leads: never a refused host, never a source held back. */
export function newsSourceAllowed(src: { id: string; host: string | null }, now: number, refused: (host: string) => boolean): boolean {
  if (NEWS_NOT_USED.includes(src.id)) return false;
  const host = (src.host ?? "").toLowerCase();
  if (!host) return false;
  if (/(^|\.)globenewswire\.com$/.test(host)) return false;
  if (/(^|\.)news\.google\.com$/.test(host) && now < GOOGLE_NEWS_FROM) return false;
  return !refused(host);
}
