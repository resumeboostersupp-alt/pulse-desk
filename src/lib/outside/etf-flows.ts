// Daily money in and out of the US spot Bitcoin funds (exchange-traded funds, or ETFs: funds that hold bitcoin and
// trade like a share), from the table on bitbo.io's ETF flows page (published by BitcoinTreasuries.com), one plain
// HTML page that a script can read. The usual source, Farside Investors, answered this machine with a bot check on
// 2026-12-02, so it is not used. Ethereum fund flows have no key-less source a script can read here, so Ethereum
// questions get nothing.
//
// Shown on Bitcoin price questions and on questions about the funds' flows themselves. Context only: flows are
// reported after the US market closes, follow the price as much as they lead it, and no chance is given.
// One request, kept for an hour and shared by every question.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { matchCoin } from "./deribit.ts";

export const FLOWS_URL = "https://bitbo.io/treasuries/etf-flows/";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const DAY_MS = 86400000;

export type FlowDay = { date: string; total: number; byFund: Record<string, number> };

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "Nov 30, 2026" → "2026-11-30"; null for anything else. */
export function isoDate(text: string): string | null {
  const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})$/.exec((text ?? "").trim());
  if (!m || !(m[1].toLowerCase() in MONTHS)) return null;
  const d = new Date(Date.UTC(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2])));
  if (d.getUTCDate() !== Number(m[2])) return null;
  return d.toISOString().slice(0, 10);
}

/** "-1,221.3" → -1221.3; "−0.0" → 0; null for anything that is not a plain number. */
export function flowNumber(text: string): number | null {
  const t = (text ?? "").replace(/[−–]/g, "-").replace(/,/g, "").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n === 0 ? 0 : n;
}

const cellText = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * The flows table: a header row (Date, one column per fund, Totals) and one row per trading day, newest first, in
 * millions of US dollars. Summary rows (Total, Average, Maximum, Minimum) are left out. A row whose funds do not add
 * up to its Totals (within 0.5 million, for rounding) is dropped. Newest first.
 */
export function parseFlows(html: string): FlowDay[] {
  if (typeof html !== "string") return [];
  const table = /<table[^>]*>([\s\S]*?)<\/table>/i.exec(html)?.[1];
  if (!table) return [];
  const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1])));
  if (rows.length < 2) return [];
  const head = rows[0];
  if (!/^date$/i.test(head[0] ?? "") || !/^totals?$/i.test(head[head.length - 1] ?? "")) return [];
  const funds = head.slice(1, -1);
  if (funds.length < 3 || !funds.includes("IBIT")) return [];
  const out: FlowDay[] = [];
  for (const row of rows.slice(1)) {
    if (row.length !== head.length) continue;
    const date = isoDate(row[0]);
    if (!date) continue;
    const nums = row.slice(1).map(flowNumber);
    if (nums.some((n) => n == null)) continue;
    const total = nums[nums.length - 1]!;
    const byFund: Record<string, number> = {};
    funds.forEach((f, i) => (byFund[f] = nums[i]!));
    const sum = Object.values(byFund).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - total) > 0.5) continue;
    out.push({ date, total, byFund });
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  return out;
}

const FLOW_WORDS = /\b(etf|etfs|fund|funds|inflows?|outflows?|net flows?|flows?)\b/i;

/** Whether the question is a Bitcoin price question or a question about US spot Bitcoin fund flows. */
export function flowsApply(q: OutsideQuestion): "price" | "flows" | null {
  const title = q.title ?? "";
  // Not on the hourly and 15-minute "Up or Down" questions: a daily figure reported after the US close says nothing
  // about the next few minutes.
  if (matchCoin(q) === "BTC") return /\bup or down\b/i.test(title) ? null : "price";
  // A flows question names Bitcoin and its funds' flows, and nothing about Ethereum, Solana or one company's stock.
  if (/\b(bitcoin|btc)\b/i.test(title) && /\betfs?\b/i.test(title) && /\b(inflows?|outflows?|flows?)\b/i.test(title) && FLOW_WORDS.test(title)) {
    if (/\b(ethereum|ether|eth|solana|sol|xrp|doge|approval|approve|approved|launch|options)\b/i.test(title)) return null;
    return "flows";
  }
  return null;
}

const fmtM = (m: number) => {
  const sign = m < 0 ? "−" : "+";
  const a = Math.abs(m);
  return a >= 1000 ? `${sign}$${(a / 1000).toFixed(2)} billion` : `${sign}$${a.toFixed(1)} million`;
};
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** The read: the last five trading days and the total over every day the table lists. Null when the table is stale. */
export function buildFlowsRead(days: FlowDay[], kind: "price" | "flows", now: number): OutsideRead | null {
  if (days.length < 5) return null;
  const newest = Date.parse(`${days[0].date}T21:00:00Z`);
  if (!Number.isFinite(newest) || now - newest > 6 * DAY_MS || newest - now > DAY_MS) return null;
  const five = days.slice(0, 5);
  const sumAll = days.reduce((a, d) => a + d.total, 0);
  const sumFive = five.reduce((a, d) => a + d.total, 0);
  const ins = five.filter((d) => d.total > 0).length;
  const largest = Object.entries(days[0].byFund).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  return {
    id: "bitbo-btc-etf-flows",
    source: "bitbo.io (US spot Bitcoin fund flows)",
    url: FLOWS_URL,
    label: "Money moving into or out of the US spot Bitcoin funds, last five trading days",
    value: `${five.map((d) => `${shortDate(d.date)} ${fmtM(d.total)}`).join("; ")} (five days ${fmtM(sumFive)}; ${days.length} days listed ${fmtM(sumAll)})`,
    detail:
      `The US funds that hold bitcoin and trade like shares (BlackRock's IBIT and about a dozen others) report each trading day how much money came in (+) or went out (−); money in means the funds bought bitcoin. ` +
      `${ins} of the last five days were inflows; on ${shortDate(days[0].date)} the largest move was ${largest[0]} at ${fmtM(largest[1])}. ` +
      (kind === "price"
        ? "Flows tend to follow the price as much as lead it, and they are reported after the US market closes, so this is background for a Bitcoin price question, not a forecast."
        : "Figures are as bitbo.io lists them, in millions of dollars; issuers sometimes revise a day, and a question may settle on another publisher's table.") +
      " Ethereum funds are not covered here.",
    asOf: new Date(newest).toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------------------------

const KEEP_MS = 3600000;
let kept: { at: number; p: Promise<FlowDay[]> } | null = null;

/** The flows table: one request, kept for an hour. Never throws. */
export function fetchFlows(now: number): Promise<FlowDay[]> {
  if (kept && Math.abs(now - kept.at) < KEEP_MS) return kept.p;
  const p = (async () => {
    try {
      const res = await politeFetch(FLOWS_URL, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) return [];
      return parseFlows(await res.text());
    } catch {
      return [];
    }
  })();
  const mine = { at: now, p };
  kept = mine;
  p.then((d) => {
    if (d.length === 0 && kept === mine) kept = null;
  });
  return p;
}

export const readEtfFlows: OutsideReader = async (question, now) => {
  try {
    const kind = flowsApply(question);
    if (!kind) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const read = buildFlowsRead(await fetchFlows(now), kind, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readEtfFlows;
