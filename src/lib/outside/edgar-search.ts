// SEC EDGAR full-text search (the US securities regulator's public filing archive), no key needed.
// For questions about a US-listed company: how many 8-K filings in the last 30 days mention it, and the newest
// three. An 8-K is the short report a listed company must file within four business days of a material event
// (results, a deal, a boss leaving, a bankruptcy). Context only: a filing is a fact, not a forecast.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { secHeaders } from "./sec-contact.ts";
import { stampReaderLater } from "../reader-stamp.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const DAYS = 30;

const TRIGGER = String.raw`(?:earnings|revenue|acquire[sd]?|acquisition|merger|merge|CEO|chief executive|IPO|go public|bankruptcy|Chapter 11|stock|shares|share price|market cap(?:italization)?|layoffs|dividend|buyback)`;
const BRIDGE = String.raw`(?:(?:to|report|reports|announce|announces|beat|beats|miss|misses|complete|completes|file|files|for|close|closes|its|a|an|the|new|Q[1-4]|\d{4})\s+){0,3}`;
const WORD = String.raw`(?:[A-Z][A-Za-z0-9&.-]*|[0-9][A-Za-z][A-Za-z0-9]*)`;
const NAME = String.raw`(${WORD}(?:\s+(?:${WORD}|&)){0,3})`;

const LEAD = new Set("Will Would Who What Which When Where How Does Do Did Is Are Can Could Should The A An Before After By In On At Of For To And Or Next New Yes No If".split(" "));
/** Capitalised words that come before "stock", "shares" or "acquire" but are not a company. */
const NOT_COMPANY =
  /^(Trump|Donald Trump|Biden|Harris|Vance|Musk|Elon Musk|Elon|Bezos|Zuckerberg|Powell|Fed|Federal Reserve|US|U\.S\.|USA|United States|America|China|Chinese|Russia|Japan|India|UK|EU|Europe|Canada|Mexico|Greenland|Panama|Israel|Ukraine|Congress|Senate|House|Treasury|SEC|S&P|S&P 500|Dow|Dow Jones|Nasdaq|NYSE|Bitcoin|Ethereum|BTC|ETH|Gold|Silver|Oil|Crude|Wall Street|Big Tech|Magnificent|AI|Q[1-4]|January|February|March|April|May|June|July|August|September|October|November|December)$/i;

/** Drop question words from the front of a capitalised run, and a trailing company suffix. */
export function cleanName(run: string): string | null {
  const parts = run.trim().split(/\s+/);
  // "New" opens names ("New York Times"), so it is dropped only when nothing follows it.
  while (parts.length && LEAD.has(parts[0]) && !(parts[0] === "New" && parts.length > 1)) parts.shift();
  while (parts.length && /^(Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?|plc|LLC|Holdings|Group|&)$/i.test(parts.at(-1)!)) parts.pop();
  const name = parts.join(" ").replace(/['’]s$/, "").replace(/[.,]$/, "");
  if (name.length < 2 || NOT_COMPANY.test(name) || /^\d+$/.test(name)) return null;
  return name;
}

/**
 * The company a question names, when the title is plainly about one: a ticker in parentheses ("Apple (AAPL)"),
 * a company name before a word such as earnings, acquire, merger, CEO, IPO, bankruptcy, stock or shares, or
 * "CEO of <company>". Returns null otherwise.
 */
export function companyIn(title: string): { name: string; ticker: string | null } | null {
  const t = title.replace(/[’]/g, "'");
  const tick = t.match(new RegExp(String.raw`${NAME}\s*\((?:NASDAQ|NYSE|Nasdaq|Nyse)?:?\s*([A-Z]{1,5}(?:\.[A-Z])?)\)`));
  if (tick) {
    const name = cleanName(tick[1]);
    if (name) return { name, ticker: tick[2] };
  }
  const before = new RegExp(String.raw`${NAME}(?:'s)?\s+${BRIDGE}${TRIGGER}(?![A-Za-z])`, "g");
  for (const m of t.matchAll(before)) {
    const name = cleanName(m[1]);
    if (name) return { name, ticker: null };
  }
  const after = t.match(new RegExp(String.raw`(?:CEO|chief executive|IPO|bankruptcy) of ${NAME}`));
  if (after) {
    const name = cleanName(after[1]);
    if (name) return { name, ticker: null };
  }
  return null;
}

export type Filing = { adsh: string; date: string; filer: string; tickers: string[]; cik: string; items: string[]; url: string; /** The form as filed ("8-K", "424B5"), when the search gives it. */ form?: string; /** Every CIK on the filing (a 13D names the holder and the company). */ ciks?: string[] };

/** The page on www.sec.gov listing a filing's documents. Built, never fetched. */
export function filingIndexUrl(cik: string, adsh: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${adsh.replace(/-/g, "")}/${adsh}-index.htm`;
}

/** Distinct filings in a full-text search response (it returns one hit per matching document), newest first. */
export function parseEfts(json: unknown): { documents: number; filings: Filing[] } | null {
  const j = json as { hits?: { total?: { value?: unknown }; hits?: unknown } };
  if (!j?.hits || !Array.isArray(j.hits.hits) || typeof j.hits.total?.value !== "number") return null;
  const by = new Map<string, Filing>();
  for (const h of j.hits.hits as Array<{ _source?: Record<string, unknown> }>) {
    const s = h?._source;
    if (!s || typeof s.adsh !== "string" || typeof s.file_date !== "string" || !Array.isArray(s.ciks) || !s.ciks.length) continue;
    if (by.has(s.adsh)) continue;
    const display = Array.isArray(s.display_names) && typeof s.display_names[0] === "string" ? (s.display_names[0] as string) : "";
    const filer = display.replace(/\s*\(CIK \d+\)\s*$/, "").replace(/\s*\([A-Z0-9 ,.-]+\)\s*$/, "").replace(/\s+/g, " ").trim();
    const tickers = (display.match(/\(([A-Z0-9 ,.-]+)\)\s*\(CIK/)?.[1] ?? "").split(/,\s*/).filter(Boolean);
    const cik = String(s.ciks[0]);
    by.set(s.adsh, {
      adsh: s.adsh,
      date: s.file_date,
      filer: filer || "Unknown filer",
      tickers,
      cik,
      items: Array.isArray(s.items) ? (s.items as unknown[]).filter((x): x is string => typeof x === "string") : [],
      url: filingIndexUrl(cik, s.adsh),
      ...(s.ciks.length > 1 ? { ciks: (s.ciks as unknown[]).map(String) } : {}),
      ...(typeof s.form === "string" ? { form: s.form } : Array.isArray(s.root_forms) && typeof s.root_forms[0] === "string" ? { form: s.root_forms[0] as string } : {}),
    });
  }
  const filings = [...by.values()].sort((a, b) => b.date.localeCompare(a.date) || b.adsh.localeCompare(a.adsh));
  return { documents: j.hits.total.value, filings };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words a registered company name may carry after the name itself ("NVIDIA CORP", "Meta Platforms, Inc."). */
const SUFFIX = /^(inc|incorporated|corp|corporation|co|com|company|companies|ltd|limited|plc|llc|lp|l\.p|holdings?|group|platforms|technologies|technology|international|intl|nv|n\.v|sa|s\.a|se|ag|the|de|new|cl|class|[a-z])$/i;

/**
 * Whether a filing was made by the company itself: its ticker matches, or its filer name is the name followed only by
 * corporate suffix words. "Apple Hospitality REIT" is not Apple, and "Target Hospitality Corp." is not Target.
 */
export function ownFiling(f: Filing, name: string, ticker: string | null): boolean {
  if (ticker && f.tickers.includes(ticker)) return true;
  const m = f.filer.match(new RegExp(`^${esc(name)}(?![A-Za-z0-9])(.*)$`, "i"));
  if (!m) return false;
  const rest = m[1].replace(/[/,.()&-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  return rest.every((w) => SUFFIX.test(w));
}

const ITEMS: Record<string, string> = {
  "1.01": "signed a major agreement",
  "1.02": "ended a major agreement",
  "1.03": "bankruptcy",
  "2.01": "completed a purchase or sale",
  "2.02": "quarterly results",
  "2.03": "took on debt",
  "2.05": "job cuts or closures",
  "2.06": "a write-down",
  "3.01": "stock exchange listing notice",
  "4.01": "changed auditor",
  "5.01": "change in control",
  "5.02": "a director or top officer change",
  "5.03": "changed its bylaws",
  "5.07": "shareholder vote results",
  "7.01": "a public announcement",
  "8.01": "other news",
};

/** Plain words for what a filing reports, from its item numbers (9.01 is just the attachments list). */
export function itemWords(items: string[]): string {
  const words = [...new Set(items.map((i) => ITEMS[i]).filter(Boolean))];
  return words.length ? words.join(", ") : "an event report";
}

function ymd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function searchPage(name: string, now: number): string {
  return `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(`"${name}"`)}&dateRange=custom&startdt=${ymd(now - DAYS * 86400000)}&enddt=${ymd(now)}&forms=8-K`;
}

export type RecentFilings = {
  company: string;
  /** Distinct 8-K filings mentioning the name, and whether the search was cut off (so the count is a floor). */
  mentions: number;
  capped: boolean;
  own: number;
  /** The company's own filings when it made any, else the newest filings by anyone mentioning it; newest first, up to three. */
  newest: Filing[];
  newestAreOwn: boolean;
  searchUrl: string;
  from: string;
  to: string;
};

/** Pure: summarise a parsed search for a company. */
export function summarise(name: string, ticker: string | null, parsed: { documents: number; filings: Filing[] }, perPage: number, now: number): RecentFilings {
  const own = parsed.filings.filter((f) => ownFiling(f, name, ticker));
  return {
    company: name,
    mentions: parsed.filings.length,
    capped: parsed.documents > perPage,
    own: own.length,
    newest: (own.length ? own : parsed.filings).slice(0, 3),
    newestAreOwn: own.length > 0,
    searchUrl: searchPage(name, now),
    from: ymd(now - DAYS * 86400000),
    to: ymd(now),
  };
}

/** 8-K filings in the last 30 days mentioning a company, for stock pages. Returns null on any failure. Never throws. */
export async function recentFilings(company: string, now: number = Date.now(), ticker: string | null = null): Promise<RecentFilings | null> {
  try {
    const name = company.trim();
    if (name.length < 2) return null;
    const url =
      `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(`"${name}"`)}` +
      `&dateRange=custom&startdt=${ymd(now - DAYS * 86400000)}&enddt=${ymd(now)}&forms=8-K`;
    const r = await politeFetch(url, { headers: secHeaders() ?? HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = await r.json();
    const parsed = parseEfts(j);
    if (!parsed) return null;
    stampReaderLater("sec-efts");
    const perPage = Array.isArray((j as { hits: { hits: unknown[] } }).hits.hits) ? (j as { hits: { hits: unknown[] } }).hits.hits.length : 100;
    return summarise(name, ticker, parsed, perPage, now);
  } catch {
    return null;
  }
}

/** Pure: the reads for a question from a summary. Empty unless the company itself filed (or the title gave a ticker). */
export function edgarReads(s: RecentFilings, tickerGiven: boolean, now: number): OutsideRead[] {
  if (!s.newestAreOwn && !tickerGiven) return [];
  const asOf = new Date(now).toISOString();
  const floor = s.capped ? "at least " : "";
  const reads: OutsideRead[] = [
    {
      id: "sec-8k-count",
      source: "SEC EDGAR (US filings archive)",
      url: s.searchUrl,
      label: `8-K filings mentioning ${s.company}, ${s.from} to ${s.to}`,
      value: `${floor}${s.mentions} filing${s.mentions === 1 ? "" : "s"}, ${s.own} by ${s.company} itself`,
      detail:
        `An 8-K is the short report a US-listed company must file within four business days of a big event. ` +
        `Filings by other companies only mention the name (a customer or partner, say). This is what has been filed, not a forecast.`,
      asOf,
    },
  ];
  for (const f of s.newest) {
    reads.push({
      id: "sec-8k-filing",
      source: "SEC EDGAR (US filings archive)",
      url: f.url,
      label: `8-K filed ${f.date} by ${f.filer}`,
      value: itemWords(f.items),
      detail: s.newestAreOwn
        ? `The company's own report of a material event; open it for the details.`
        : `Filed by another company that mentions ${s.company}; open it to see how.`,
      asOf: `${f.date}T00:00:00.000Z`,
    });
  }
  return reads;
}

export const edgarSearch: OutsideReader = async (question: OutsideQuestion, now: number) => {
  try {
    const found = companyIn(question.title ?? "");
    if (!found) return [];
    const s = await recentFilings(found.name, now, found.ticker);
    if (!s) return [];
    return edgarReads(s, found.ticker != null, now);
  } catch {
    return [];
  }
};

export default edgarSearch;
