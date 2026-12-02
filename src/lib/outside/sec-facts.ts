// A company's own figures from its filings with the SEC (EDGAR). No key: the SEC asks only that an automated reader
// name a contact in its User-Agent (see sec-contact.ts). Without SEC_CONTACT nothing here makes a request.
// Hosts: www.sec.gov (the ticker list, once a week) and data.sec.gov (one company's facts per request). The SEC allows
// 10 requests a second; this reads a handful of companies a pass. A 403 or 429 throws SecRefused and reads pause.
//
// The shapes below are from the SEC's documentation and the site's existing reader of the same file
// (market.functions.ts loadGrowth); sec.gov refuses the machine this was written on, so no live answer was seen here.
import { REVENUE_TAGS, daysBetween, quarterlyRevenue, type Fact } from "../feed-math.ts";
import { secHeaders } from "./sec-contact.ts";

export class SecRefused extends Error {
  status: number;
  constructor(status: number) {
    super(`The SEC turned the request down (${status})`);
    this.status = status;
  }
}

/** www.sec.gov/files/company_tickers.json: { "0": { cik_str, ticker, title }, ... } -> ticker -> ten-digit CIK. */
export function parseTickers(json: unknown, only?: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!json || typeof json !== "object") return out;
  for (const row of Object.values(json as Record<string, unknown>)) {
    const r = row as { cik_str?: unknown; ticker?: unknown } | null;
    const ticker = typeof r?.ticker === "string" ? r.ticker.toUpperCase() : null;
    const cik = typeof r?.cik_str === "number" ? r.cik_str : Number(r?.cik_str);
    if (!ticker || !Number.isInteger(cik) || cik <= 0) continue;
    if (only && !only.has(ticker)) continue;
    if (!out[ticker]) out[ticker] = String(cik).padStart(10, "0");
  }
  return out;
}

export type SecQuarter = { end: string; val: number; form: string };
export type SecFacts = {
  /** Three-month revenue figures, oldest first, at most the last eight. */
  quarters: SecQuarter[];
  /** The day the filing holding the newest quarter reached the SEC. */
  filed: string | null;
  tag: string | null;
};

/** data.sec.gov/api/xbrl/companyfacts/CIK##########.json -> quarterly revenue from 10-Q and 10-K filings. */
export function parseCompanyFacts(json: unknown): SecFacts {
  const gaap = (json as { facts?: { "us-gaap"?: Record<string, { units?: { USD?: Fact[] } }> } } | null)?.facts?.["us-gaap"] ?? {};
  let best: { tag: string; facts: Fact[]; quarters: SecQuarter[] } | null = null;
  // A company can leave an old tag behind when it changes how it reports, so the tag with the newest quarter wins.
  for (const tag of REVENUE_TAGS) {
    const facts = gaap[tag]?.units?.USD ?? [];
    const quarters = quarterlyRevenue(facts);
    if (quarters.length && (!best || quarters[quarters.length - 1].end > best.quarters[best.quarters.length - 1].end)) best = { tag, facts, quarters };
  }
  if (!best) return { quarters: [], filed: null, tag: null };
  const last = best.quarters[best.quarters.length - 1];
  let filed: string | null = null;
  for (const f of best.facts) if (f.end === last.end && f.filed && (f.form === "10-Q" || f.form === "10-K") && (!filed || f.filed < filed)) filed = f.filed;
  return { quarters: best.quarters.slice(-8), filed, tag: best.tag };
}

type Fetch = typeof fetch;

async function get(url: string, fetchImpl: Fetch, ms: number): Promise<unknown | null> {
  const headers = secHeaders();
  if (!headers) return null;
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(ms) });
  if (res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new SecRefused(res.status);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res.json();
}

export const fetchTickers = async (only: ReadonlySet<string>, fetchImpl: Fetch = fetch): Promise<Record<string, string> | null> => {
  const json = await get("https://www.sec.gov/files/company_tickers.json", fetchImpl, 15_000);
  return json ? parseTickers(json, only) : null;
};

/** Null when the SEC has no facts file for the company (404) or the read failed. */
export const fetchCompanyFacts = async (cik: string, fetchImpl: Fetch = fetch): Promise<SecFacts | null> => {
  const json = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, fetchImpl, 15_000);
  return json ? parseCompanyFacts(json) : null;
};

export type SecView = { end: string; revenue: number; yearAgo: number | null; yoy: number | null; filed: string | null; ageDays: number };

/** The newest filed quarter as of `day`, with the same quarter a year earlier when it is on file. */
export function secView(facts: SecFacts, day: string): SecView | null {
  const qs = facts.quarters.filter((q) => q.end <= day);
  const last = qs[qs.length - 1];
  if (!last) return null;
  const ya = qs.find((q) => {
    const gap = daysBetween(q.end, last.end);
    return gap >= 345 && gap <= 385;
  });
  return { end: last.end, revenue: last.val, yearAgo: ya ? ya.val : null, yoy: ya && ya.val > 0 ? last.val / ya.val - 1 : null, filed: facts.filed, ageDays: daysBetween(last.end, day) };
}
