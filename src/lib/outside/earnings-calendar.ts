// A US company's next earnings report, from Nasdaq's public earnings pages (figures from Zacks Investment Research):
// the expected date and whether before the market opens or after it closes, the consensus forecast of earnings per
// share (EPS: profit divided by the number of shares) and how the last four reports compared with the forecast.
// For questions naming a company and its ticker together with its earnings ("Will Kroger (KR) beat quarterly
// earnings?"), and, through nextEarnings(symbol), for the holdings tracker.
//
// Context only, never a chance: a company's record of beating forecasts is a base rate, and the question's own bar
// (usually a "Street consensus" figure fixed when the question opened, on an adjusted basis) can differ from Zacks'
// consensus, which is shown beside it. Requests per question: 2 (earnings date, earnings surprises) at
// api.nasdaq.com, which asks for a browser-like User-Agent.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const UA = { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", Accept: "application/json" };
const API = "https://api.nasdaq.com/api";
const page = (symbol: string) => `https://www.nasdaq.com/market-activity/stocks/${symbol.toLowerCase()}/earnings`;

export type NextEarnings = {
  symbol: string;
  /** Expected report day, "YYYY-MM-DD", or null when Nasdaq's vendor has not given one. */
  date: string | null;
  timing: "before the market opens" | "after the market closes" | null;
  fiscalQuarter: string | null;
  consensus: number | null;
  analysts: number | null;
  lastYearEps: number | null;
  url: string;
};

export type Surprise = { fiscalQuarter: string; reported: string; eps: number; consensus: number; surprisePct: number | null };

const money = (s: string) => {
  const m = s.match(/^\(?-?\$?\(?(-?\d+(?:\.\d+)?)\)?$/);
  if (!m) return null;
  const v = Number(m[1]);
  return /^\(|\(\$|-/.test(s) ? -Math.abs(v) : v;
};

/** Nasdaq's /analyst/{SYMBOL}/earnings-date answer. Null when it is not that shape. */
export function parseEarningsDate(json: unknown, symbol: string): NextEarnings | null {
  const d = (json as { data?: { reportText?: unknown; announcement?: unknown } })?.data;
  if (!d || typeof d.reportText !== "string") return null;
  const t = d.reportText.replace(/\s+/g, " ");
  const date = t.match(/report earnings on (\d{2})\/(\d{2})\/(\d{4})/);
  const timing = /after market close/i.test(t) ? "after the market closes" : /before market open/i.test(t) ? "before the market opens" : null;
  const fq = t.match(/fiscal Quarter ending ([A-Z][a-z]{2} \d{4})/);
  const cons = t.match(/consensus EPS forecast for the quarter is (\(?-?\$\(?\d+(?:\.\d+)?\)?)/);
  const analysts = t.match(/based on (\d+) analysts/);
  const last = t.match(/reported EPS for the same quarter last year was (\(?-?\$\(?\d+(?:\.\d+)?\)?)/);
  return {
    symbol,
    date: date ? `${date[3]}-${date[1]}-${date[2]}` : null,
    timing: date ? timing : null,
    fiscalQuarter: fq ? fq[1] : null,
    consensus: cons ? money(cons[1]) : null,
    analysts: analysts ? Number(analysts[1]) : null,
    lastYearEps: last ? money(last[1]) : null,
    url: page(symbol),
  };
}

/** Nasdaq's /company/{SYMBOL}/earnings-surprise answer: the last reports, newest first. */
export function parseSurprises(json: unknown): Surprise[] {
  const rows = (json as { data?: { earningsSurpriseTable?: { rows?: unknown } } })?.data?.earningsSurpriseTable?.rows;
  if (!Array.isArray(rows)) return [];
  const out: Surprise[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const eps = Number(r.eps);
    const consensus = Number(r.consensusForecast);
    const sp = Number(r.percentageSurprise);
    if (!Number.isFinite(eps) || !Number.isFinite(consensus) || typeof r.fiscalQtrEnd !== "string" || typeof r.dateReported !== "string") continue;
    out.push({ fiscalQuarter: r.fiscalQtrEnd, reported: r.dateReported, eps, consensus, surprisePct: Number.isFinite(sp) && r.percentageSurprise !== "" && r.percentageSurprise != null ? sp : null });
  }
  return out.slice(0, 4);
}

const EARNINGS = /\b(earnings|eps|quarterly results)\b/i;
const NOT_THIS = /\b(say|says|mention\w*|words?|call|guidance|revenue|sales|stock price|share price|close (above|below)|market cap|dividend|split|layoffs?)\b/i;
const TICKER = /\(([A-Z]{1,5}(?:\.[A-Z])?)\)|\$([A-Z]{1,5})\b/g;

/** The ticker of the one company whose earnings report the question is about, or null. */
export function matchEarnings(q: OutsideQuestion): string | null {
  const title = q.title ?? "";
  if (!EARNINGS.test(title) || NOT_THIS.test(title)) return null;
  const tickers = new Set([...title.matchAll(TICKER)].map((m) => m[1] ?? m[2]));
  if (tickers.size !== 1) return null;
  const t = [...tickers][0];
  // Period and measure abbreviations in brackets are not tickers.
  if (/^(Q[1-4]|FY|YOY|QOQ|EPS|GAAP|US|USA|AI|CEO|ET|PT)$/.test(t)) return null;
  return t;
}

/** The question's own EPS bar, when the rules state one ("non-GAAP EPS greater than $1.19"). */
export function questionBar(rules: string): number | null {
  const m = (rules ?? "").match(/EPS (?:greater than|above|of more than|exceeding) (\(?-?\$\(?\d+(?:\.\d+)?\)?)/i);
  return m ? money(m[1]) : null;
}

const usd = (x: number) => (x < 0 ? `−$${Math.abs(x).toFixed(2)}` : `$${x.toFixed(2)}`);
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });

export function buildEarningsReads(args: { next: NextEarnings; surprises: Surprise[]; rules: string; now: number; closesAt?: string | null }): OutsideRead[] {
  const { next, surprises, rules, now } = args;
  const reads: OutsideRead[] = [];
  const asOf = new Date(now).toISOString();
  const bar = questionBar(rules);
  // A report expected well after the question closes is a later quarter's (the one the question is about may
  // already be out), so its date and consensus would be for the wrong report.
  const closes = args.closesAt ? Date.parse(args.closesAt) : NaN;
  const sameReport = !next.date || !Number.isFinite(closes) || Date.parse(`${next.date}T00:00:00Z`) <= closes + 3 * 86400000;
  if (next.date && sameReport && Date.parse(`${next.date}T23:59:00Z`) >= now) {
    const cons =
      next.consensus !== null
        ? ` The consensus forecast is ${usd(next.consensus)} a share${next.analysts ? ` (${next.analysts} analysts)` : ""}${next.lastYearEps !== null ? `, against ${usd(next.lastYearEps)} in the same quarter last year` : ""}.`
        : "";
    const vsBar =
      bar !== null && next.consensus !== null
        ? ` This question's own bar is ${usd(bar)}${Math.abs(bar - next.consensus) >= 0.005 ? `, ${bar > next.consensus ? "above" : "below"} that consensus; the two can differ in timing and in which adjustments they count` : ", the same as that consensus"}.`
        : "";
    reads.push({
      id: "earnings-calendar",
      source: "Nasdaq (Zacks Investment Research)",
      url: next.url,
      label: "When the company is expected to report",
      value: `${dayText(next.date)}${next.timing ? `, ${next.timing}` : ""}`,
      detail: `${next.symbol} is expected to report results${next.fiscalQuarter ? ` for the quarter ending ${next.fiscalQuarter}` : ""} on ${dayText(next.date)}${next.timing ? `, ${next.timing}` : ""}.${cons}${vsBar} The date is the data vendor's expectation until the company confirms it.`,
      asOf,
    });
  }
  if (surprises.length) {
    const beats = surprises.filter((s) => s.eps > s.consensus).length;
    const list = surprises.map((s) => `${s.fiscalQuarter}: ${usd(s.eps)} vs ${usd(s.consensus)}`).join("; ");
    reads.push({
      id: "earnings-calendar",
      source: "Nasdaq (Zacks Investment Research)",
      url: next.url,
      label: `Last ${surprises.length === 1 ? "report" : `${surprises.length} reports`} against the forecast`,
      value: `beat ${beats} of ${surprises.length}`,
      detail: `Reported earnings per share against the consensus forecast at the time: ${list}. Most large companies beat forecasts most quarters, so a run of beats is a base rate, not a prediction for this report; these figures use Zacks' basis, which can differ from the one this question settles on.`,
      asOf,
    });
  }
  return reads;
}

// Each answer is kept in memory for six hours, and questions or holdings read at once share a request, to go easy
// on Nasdaq. Failures are not kept.
const answers = new Map<string, { at: number; json: Promise<unknown | null> }>();
const KEEP_MS = 6 * 3600000;

async function getJson(url: string): Promise<unknown | null> {
  const hit = answers.get(url);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.json;
  const json = (async () => {
    try {
      const res = await politeFetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200) return null;
      const text = await res.text();
      if (/^\s*</.test(text)) return null;
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  answers.set(url, { at: Date.now(), json });
  void json.then((j) => {
    if (j === null && answers.get(url)?.json === json) answers.delete(url);
  });
  return json;
}

/** For the holdings tracker: a ticker's next expected earnings report. One request. Never throws; null on failure. */
export async function nextEarnings(symbol: string): Promise<NextEarnings | null> {
  const s = String(symbol ?? "").trim().toUpperCase();
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(s)) return null;
  return parseEarningsDate(await getJson(`${API}/analyst/${encodeURIComponent(s)}/earnings-date`), s);
}

export const readEarningsCalendar: OutsideReader = async (question, now) => {
  try {
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const symbol = matchEarnings(question);
    if (!symbol) return [];
    // The company's name in the title must also appear in the rules, when there are any, so that a ticker in
    // brackets is the company the question settles on.
    const name = question.title.match(/Will (.+?) \(/)?.[1];
    if (name && question.rules && !question.rules.toLowerCase().includes(name.toLowerCase().replace(/['’]s$/, ""))) return [];
    const [dateJson, surpriseJson] = await Promise.all([
      getJson(`${API}/analyst/${encodeURIComponent(symbol)}/earnings-date`),
      getJson(`${API}/company/${encodeURIComponent(symbol)}/earnings-surprise`),
    ]);
    const next = parseEarningsDate(dateJson, symbol);
    if (!next) return [];
    return buildEarningsReads({ next, surprises: parseSurprises(surpriseJson), rules: question.rules, now, closesAt: question.closesAt });
  } catch {
    return [];
  }
};

export default readEarningsCalendar;
