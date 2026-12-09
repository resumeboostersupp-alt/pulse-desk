// Policy rates of three central banks beyond the US Fed, from their own key-less data services: the Bank of Canada
// (Valet API: the target for the overnight rate and CORRA), the European Central Bank (Data Portal: the deposit
// facility rate, or the main refinancing rate when the rules name it, and €STR) and the Bank of England (its
// Interactive Database: Bank Rate and SONIA). For a question on one of these banks' rate decisions: the rate now,
// the day it last changed and by how much, and where the overnight market rate sits.
//
// Context only, never a chance. None of the three publishes, without a key, what the market prices in for the next
// decision (overnight index swaps or futures): the Bank of England's swap curves come only as zipped spreadsheets,
// and the ECB's and Bank of Canada's services carry realised rates only. An overnight rate shows where money trades
// today, under the current policy rate; it says nothing reliable about the next move.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { addDays, dayText, nyDay, pct } from "./treasury-yields.ts";

export type Bank = "boc" | "ecb" | "boe";
export type Point = { date: string; value: number };
export type BankData = { policy: Point[]; overnight: Point[] };

export const BANK_NAME: Record<Bank, string> = { boc: "Bank of Canada", ecb: "European Central Bank", boe: "Bank of England" };

const BANK_RE: Record<Bank, RegExp> = {
  boc: /\bbank of canada\b|\bboc\b/i,
  ecb: /\becb\b|\beuropean central bank\b/i,
  boe: /\bbank of england\b|\bboe\b/i,
};
// Other central banks, and questions about a bank that are not about its rate decision.
const OTHER_BANK = /\bfed\b|\bfomc\b|federal reserve|bank of japan|\bboj\b|\brba\b|reserve bank|\bsnb\b|swiss national|riksbank|norges|\bpboc\b|people'?s bank|\brbi\b|banxico|bank of korea|\bbcb\b|turkey|\bcbrt\b/i;
const NOT_A_DECISION = /\b(governor|lagarde|bailey|macklem|say|says|mention|mentions|speech|press conference|inflation|cpi|gdp|balance sheet|qt|quantitative|bond purchases?|asset purchases?|how many|dissent|vote|votes|voters?|minutes|unanimous|forecast|projection|digital euro|cbdc|stress test|leave|resign|appoint|nominat|successor)\b/i;
const DECISION = /\b(decision|interest rates?|rates?|cut|cuts|hike|hikes|raise|raises|hold|holds|bps|basis points)\b/i;

export type BankMatch = { bank: Bank; ecbRate: "dfr" | "mrr" };

/** Which bank's rate decision a question is about; null when it is not plainly one of the three. */
export function matchBank(q: OutsideQuestion): BankMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const banks = (Object.keys(BANK_RE) as Bank[]).filter((b) => BANK_RE[b].test(title));
  if (banks.length !== 1) return null;
  const bank = banks[0];
  if (OTHER_BANK.test(title) || NOT_A_DECISION.test(title) || !DECISION.test(title)) return null;
  // "BOC" is also the Bank of China (and its shares): the Canadian bank's full name must appear somewhere, and no
  // mention of China, shares or dividends anywhere.
  if (/\bchin(a|ese)\b|\bdividends?\b|\bshares?\b|\bstocks?\b|\bhong kong\b|\bloan prime\b|\blpr\b/i.test(`${title} ${rules}`)) return null;
  if (bank === "boc" && !/\bbank of canada\b/i.test(`${title} ${rules}`)) return null;
  // The rules, when there are any, must be about the same bank's rate and no other bank.
  if (rules.trim()) {
    if (!BANK_RE[bank].test(rules)) return null;
    if ((Object.keys(BANK_RE) as Bank[]).some((b) => b !== bank && BANK_RE[b].test(rules))) return null;
    if (OTHER_BANK.test(rules.slice(0, 600))) return null;
  }
  // The deposit facility rate unless the main refinancing rate is named and the deposit rate is not.
  const both = `${title} ${rules}`;
  const ecbRate = /main refinancing|\bmro\b|refi rate/i.test(both) && !/deposit (facility )?rate|\bdfr\b/i.test(both) ? "mrr" : "dfr";
  return { bank, ecbRate };
}

/** The last change in a daily rate series: when it took effect, from what and to what. Null when none in the data. */
export function lastChange(points: Point[]): { date: string; from: number; to: number } | null {
  for (let i = points.length - 1; i > 0; i--) {
    if (Math.abs(points[i].value - points[i - 1].value) > 1e-9) return { date: points[i].date, from: points[i - 1].value, to: points[i].value };
  }
  return null;
}

/** How many times the rate changed since a day. */
export function changesSince(points: Point[], since: string): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) if (points[i].date >= since && Math.abs(points[i].value - points[i - 1].value) > 1e-9) n++;
  return n;
}

/** Bank of Canada Valet observations for V39079 (policy rate) and AVG.INTWO (CORRA). */
export function parseValet(json: unknown): BankData | null {
  const obs = (json as { observations?: unknown })?.observations;
  if (!Array.isArray(obs)) return null;
  const policy: Point[] = [];
  const overnight: Point[] = [];
  for (const o of obs as Array<Record<string, { v?: string } | string> | null>) {
    const d = typeof o?.d === "string" ? o.d : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const p = Number((o?.V39079 as { v?: string } | undefined)?.v);
    const c = Number((o?.["AVG.INTWO"] as { v?: string } | undefined)?.v);
    if ((o?.V39079 as { v?: string } | undefined)?.v && Number.isFinite(p)) policy.push({ date: d, value: p });
    if ((o?.["AVG.INTWO"] as { v?: string } | undefined)?.v && Number.isFinite(c)) overnight.push({ date: d, value: c });
  }
  return policy.length ? { policy, overnight } : null;
}

/** One series from an ECB Data Portal SDMX-JSON answer (format=jsondata), dropping days after `today`. */
export function parseEcbSeries(json: unknown, today: string): Point[] | null {
  try {
    const j = json as { dataSets?: Array<{ series?: Record<string, { observations?: Record<string, unknown[]> }> }>; structure?: { dimensions?: { observation?: Array<{ values?: Array<{ id?: string }> }> } } };
    const series = j?.dataSets?.[0]?.series;
    const times = j?.structure?.dimensions?.observation?.[0]?.values;
    if (!series || !Array.isArray(times)) return null;
    const keys = Object.keys(series);
    if (keys.length !== 1) return null;
    const obs = series[keys[0]]?.observations ?? {};
    const out: Point[] = [];
    for (const [idx, arr] of Object.entries(obs)) {
      const date = times[Number(idx)]?.id;
      const v = Array.isArray(arr) ? Number(arr[0]) : NaN;
      if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && Number.isFinite(v)) out.push({ date, value: v });
    }
    out.sort((a, b) => (a.date < b.date ? -1 : 1));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

const MON: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

/** The Bank of England's IADB CSV for IUDBEDR (Bank Rate) and IUDSOIA (SONIA). */
export function parseBoeCsv(csv: string): BankData | null {
  if (typeof csv !== "string" || /^\s*</.test(csv)) return null;
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = (lines[0] ?? "").split(",").map((h) => h.trim().toUpperCase());
  const bi = head.indexOf("IUDBEDR");
  const si = head.indexOf("IUDSOIA");
  if (head[0] !== "DATE" || bi < 0) return null;
  const policy: Point[] = [];
  const overnight: Point[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",").map((x) => x.trim());
    const m = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(c[0] ?? "");
    if (!m || !MON[m[2]]) continue;
    const date = `${m[3]}-${MON[m[2]]}-${m[1]}`;
    if (c[bi] !== "" && Number.isFinite(Number(c[bi]))) policy.push({ date, value: Number(c[bi]) });
    if (si >= 0 && c[si] && Number.isFinite(Number(c[si]))) overnight.push({ date, value: Number(c[si]) });
  }
  policy.sort((a, b) => (a.date < b.date ? -1 : 1));
  overnight.sort((a, b) => (a.date < b.date ? -1 : 1));
  return policy.length ? { policy, overnight } : null;
}

const RATE_NAME: Record<Bank, string> = { boc: "target for the overnight rate", ecb: "deposit facility rate", boe: "Bank Rate" };
const OVERNIGHT_NAME: Record<Bank, string> = { boc: "CORRA (the average rate on overnight loans backed by Canadian government bonds)", ecb: "€STR (the average rate banks pay to borrow euros overnight)", boe: "SONIA (the average rate banks pay to borrow pounds overnight)" };
const PAGE: Record<Bank, string> = {
  boc: "https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/",
  ecb: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html",
  boe: "https://www.bankofengland.co.uk/monetary-policy/the-interest-rate-bank-rate",
};

export function buildBankRead(args: { match: BankMatch; data: BankData; now: number }): OutsideRead | null {
  const { match, data, now } = args;
  const { bank } = match;
  const last = data.policy[data.policy.length - 1];
  if (!last) return null;
  const rateName = bank === "ecb" && match.ecbRate === "mrr" ? "main refinancing rate" : RATE_NAME[bank];
  const change = lastChange(data.policy);
  const yearAgo = addDays(nyDay(now), -365);
  const moves = changesSince(data.policy, yearAgo);
  const on = data.overnight[data.overnight.length - 1];
  const bp = (d: number) => `${Math.round(Math.abs(d) * 100)} basis points (${Math.abs(d).toFixed(2)} percentage points)`;
  const changeText = change
    ? `It last changed with effect from ${dayText(change.date)}, ${change.to > change.from ? "up" : "down"} ${bp(change.to - change.from)} from ${pct(change.from)}`
    : `It has not changed since ${dayText(data.policy[0].date)}`;
  const overnightText = on ? ` ${OVERNIGHT_NAME[bank]} was ${pct(on.value, 3)} on ${dayText(on.date)}, which shows where money trades under the current rate, not where it is heading.` : "";
  return {
    id: `central-bank-${bank}`,
    source: `${BANK_NAME[bank]} (official data)`,
    url: PAGE[bank],
    label: `${BANK_NAME[bank]}'s ${rateName} now`,
    value: `${pct(last.value)}${change ? `, last changed ${dayText(change.date)}` : ""}`,
    detail: `The ${BANK_NAME[bank]}'s ${rateName} is ${pct(last.value)} (as of ${dayText(last.date)}). ${changeText}; it changed ${moves} time${moves === 1 ? "" : "s"} in the past year.${overnightText} No free source gives what traders price in for the next decision, so this is background only, not a chance.`,
    asOf: `${last.date}T12:00:00.000Z`,
  };
}

const HEADERS = (accept: string) => ({ "User-Agent": "PulseDesk/1.0", Accept: accept });

/**
 * The ECB's data service answers in about 12 seconds on a slow day (measured 2026-12-09: two requests, 11.6 and 12.0 s,
 * both 200). With the 8 s limit every reader shared, and two ECB requests started at once but served one at a time,
 * 44 of 54 reads failed in a day (feed audit round 5). ECB reads now get their own limit and go one after the other.
 */
export const ECB_TIMEOUT_MS = 25_000;

async function get(url: string, accept: string, as: "json" | "text", timeoutMs = 8000): Promise<unknown> {
  try {
    const res = await politeFetch(url, { headers: HEADERS(accept), signal: AbortSignal.timeout(timeoutMs), timeoutMs });
    if (res.status !== 200) return null;
    const text = await res.text();
    if (as === "text") return text;
    if (/^\s*</.test(text)) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The bank's policy and overnight rates over about three years. One or two requests. Never throws. */
export async function fetchBank(match: BankMatch, now: number): Promise<BankData | null> {
  try {
    const today = nyDay(now);
    const start = addDays(today, -3 * 365);
    if (match.bank === "boc") return parseValet(await get(`https://www.bankofcanada.ca/valet/observations/V39079,AVG.INTWO/json?start_date=${start}`, "application/json", "json"));
    if (match.bank === "ecb") {
      const key = match.ecbRate === "mrr" ? "D.U2.EUR.4F.KR.MRR_FR.LEV" : "D.U2.EUR.4F.KR.DFR.LEV";
      const p = await get(`https://data-api.ecb.europa.eu/service/data/FM/${key}?startPeriod=${start}&format=jsondata&detail=dataonly`, "application/json", "json", ECB_TIMEOUT_MS);
      // The overnight rate is only asked for once the policy rate has answered: without it the answer is dropped anyway.
      const e = p == null ? null : await get("https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?lastNObservations=5&format=jsondata&detail=dataonly", "application/json", "json", ECB_TIMEOUT_MS);
      const policy = parseEcbSeries(p, today);
      return policy ? { policy, overnight: parseEcbSeries(e, today) ?? [] } : null;
    }
    const d = new Date(`${start}T00:00:00Z`);
    const from = `${String(d.getUTCDate()).padStart(2, "0")}/${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}/${d.getUTCFullYear()}`;
    const csv = await get(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${from}&Dateto=now&SeriesCodes=IUDBEDR,IUDSOIA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`, "text/csv", "text");
    return typeof csv === "string" ? parseBoeCsv(csv) : null;
  } catch {
    return null;
  }
}

export const readCentralBanks: OutsideReader = async (question, now) => {
  try {
    const match = matchBank(question);
    if (!match) return [];
    const data = await fetchBank(match, now);
    if (!data) return [];
    const last = data.policy[data.policy.length - 1];
    // A stale series (the service stopped updating) says nothing about the rate today.
    if (!last || (Date.parse(`${nyDay(now)}T00:00:00Z`) - Date.parse(`${last.date}T00:00:00Z`)) / 86400000 > 10) return [];
    const read = buildBankRead({ match, data, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readCentralBanks;
