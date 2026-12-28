// The Economy tab's release calendar, last prints and Fed path. Pure functions only (tests run them with fixtures).
//
// Where each date comes from (every row names its source):
//   - Federal Reserve: the FOMC meeting table in outside/release-calendar.ts (copied from the Fed's calendar page);
//   - Bureau of Economic Analysis: FRED's copy of its release dates (src21/bea-fred.ts), at its standing 8:30 a.m. Eastern;
//   - Census Bureau: its economic-indicator calendar pages (www.census.gov);
//   - Labor Department weekly jobless claims: the department's usual Thursday 8:30 a.m. rule (jobless-claims.ts);
//   - Bureau of Labor Statistics (CPI, jobs, PPI): www.bls.gov refuses this site's reader, so its schedule is NOT read.
//     A BLS release appears only when a listed market closes on it, and the row says the time is the market's close.
// Display only: a date or a published figure, never a forecast of the next figure.

import { releasePage } from "./src21/bea-fred.ts";

export type EconTopic = "fed" | "cpi" | "jobs" | "unemployment" | "gdp" | "pce" | "claims" | "retail" | "housing" | "ppi" | "trade" | "durables" | "mortgage" | "gas" | "other";

const TOPIC_RULES: Array<[EconTopic, RegExp]> = [
  ["fed", /\b(fomc|fed(eral)? (funds|reserve)|rate decision|fed decision|fed rate)\b/i],
  ["cpi", /\b(cpi|consumer price|inflation)\b/i],
  ["unemployment", /\bunemployment\b/i],
  ["jobs", /\b(payrolls?|jobs report|nonfarm|employment situation)\b/i],
  ["claims", /\bjobless claims|initial claims\b/i],
  ["pce", /\b(pce|personal income|personal consumption)\b/i],
  ["gdp", /\b(gdp|gross domestic product)\b/i],
  ["ppi", /\b(ppi|producer price)\b/i],
  ["retail", /\bretail (sales|trade)|advance monthly sales\b/i],
  ["housing", /\b(housing starts|building permits|new (residential|home) (construction|sales)|new residential)\b/i],
  ["durables", /\b(durable goods|manufacturers' shipments)\b/i],
  ["trade", /\binternational trade\b/i],
  ["mortgage", /\bmortgage\b/i],
  ["gas", /\bgas(oline)? price\b/i],
];

/** The topic a release name or market title is about; "other" when none applies. Order matters: GDP by state is GDP. */
export function econTopic(text: string): EconTopic {
  const t = String(text ?? "");
  for (const [topic, re] of TOPIC_RULES) if (re.test(t)) return topic;
  return "other";
}

/** Kalshi series tickers of the Economy cards, by topic (odds.functions.ts ECON_SERIES). */
export const SERIES_TOPIC: Record<string, EconTopic> = {
  KXFEDDECISION: "fed", KXCPIYOY: "cpi", KXCPI: "cpi", KXCPICOREYOY: "cpi", KXU3: "unemployment", KXPAYROLLS: "jobs", KXGDP: "gdp", KXPCECORE: "pce", KXFRM: "mortgage", KXAAAGASW: "gas",
};

/** BEA and Census releases worth a line (the rest are regional or quarterly detail tables). */
const HEADLINE_RELEASE = /^(gross domestic product|personal income and outlays|u\.s\. international trade in goods and services|advance monthly sales for retail|monthly retail trade|new residential construction|new residential sales|advance report on durable goods|manufacturers' shipments, inventories|construction spending|corporate profits)/i;

const REGIONAL = /\bby (state|county|metro)/i;

export type CalendarMarket = { id: string; series: string; title: string; when: string | null; volume: number; readAt: string; pick: string | null };

export type CalendarRow = {
  id: string;
  at: string;
  name: string;
  period: string | null;
  topic: EconTopic;
  agency: string;
  /** "schedule": the agency's own published schedule; "rule": a fixed weekly rule; "market": only a listed market's close time. */
  basis: "schedule" | "rule" | "market";
  source: string;
  url: string;
  markets: CalendarMarket[];
};

export type CalendarInput = {
  now: number;
  days?: number;
  fomc: Array<{ decision: string; statementAt: string; projections: boolean }>;
  /** BEA release name -> release moments (ISO), from FRED's copy of the dates (src21/bea-fred.ts beaMoments). */
  bea: Record<string, string[]> | null;
  census: Array<{ name: string; at: string; period: string }>;
  claims: Array<{ weekEnded: string; at: string }>;
  markets: CalendarMarket[];
};

export const CENSUS_CALENDAR_URL = "https://www.census.gov/economic-indicators/calendar-listview.html";
export const FOMC_URL = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";
export const CLAIMS_URL = "https://oui.doleta.gov/unemploy/claims.asp";
export const BLS_NOTE = "The Bureau of Labor Statistics' schedule page refuses this site's reader, so this time is the listed market's own close, not a read schedule.";

const DAY = 86_400_000;
const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);

/**
 * The releases in the next `days` days (14 by default), soonest first, each with the Economy tab's markets that settle
 * on the same topic within a day of it. A market whose topic no schedule covers (BLS) adds a row of its own.
 */
export function buildEconCalendar(input: CalendarInput): CalendarRow[] {
  const { now } = input;
  const end = now + (input.days ?? 14) * DAY;
  const inside = (iso: string) => {
    const t = Date.parse(iso);
    return Number.isFinite(t) && t > now - 3 * 3600_000 && t <= end;
  };
  const rows: CalendarRow[] = [];
  const add = (r: Omit<CalendarRow, "markets">) => {
    if (!inside(r.at)) return;
    if (rows.some((x) => x.topic === r.topic && x.topic !== "other" && sameDay(x.at, r.at) && x.name.toLowerCase() === r.name.toLowerCase())) return;
    rows.push({ ...r, markets: [] });
  };
  for (const m of input.fomc) add({ id: `fomc-${m.decision}`, at: m.statementAt, name: `FOMC rate decision${m.projections ? " (with economic projections)" : ""}`, period: null, topic: "fed", agency: "Federal Reserve", basis: "schedule", source: "Federal Reserve meeting calendar", url: FOMC_URL });
  for (const [name, dates] of Object.entries(input.bea ?? {})) {
    if (!HEADLINE_RELEASE.test(name) || REGIONAL.test(name)) continue;
    for (const at of dates) add({ id: `bea-${name}-${at}`, at, name, period: null, topic: econTopic(name), agency: "Bureau of Economic Analysis", basis: "schedule", source: "FRED's copy of BEA's release dates; 8:30 a.m. is BEA's standing time", url: releasePage(name) });
  }
  for (const c of input.census) {
    if (!HEADLINE_RELEASE.test(c.name) || REGIONAL.test(c.name)) continue;
    // BEA and Census publish the trade report together; keep the one line.
    if (rows.some((x) => sameDay(x.at, c.at) && x.name.toLowerCase() === c.name.toLowerCase())) {
      const same = rows.find((x) => sameDay(x.at, c.at) && x.name.toLowerCase() === c.name.toLowerCase());
      if (same && !same.period) same.period = c.period || null;
      continue;
    }
    add({ id: `census-${c.name}-${c.at}`, at: c.at, name: c.name, period: c.period || null, topic: econTopic(c.name), agency: "Census Bureau", basis: "schedule", source: "Census economic indicator calendar", url: CENSUS_CALENDAR_URL });
  }
  for (const c of input.claims) add({ id: `claims-${c.weekEnded}`, at: c.at, name: "Weekly jobless claims", period: `week ended ${c.weekEnded}`, topic: "claims", agency: "Labor Department", basis: "rule", source: "Labor Department weekly rule (Thursday 8:30 a.m. Eastern)", url: CLAIMS_URL });

  // Join the markets: same topic, closing within a day of the release. One with no scheduled row of its own topic
  // (CPI, jobs, unemployment: BLS) becomes its own row at its close time.
  for (const m of input.markets) {
    const topic = SERIES_TOPIC[m.series] ?? econTopic(m.title);
    const t = m.when ? Date.parse(m.when) : NaN;
    const near = rows.filter((r) => r.topic === topic && Number.isFinite(t) && Math.abs(Date.parse(r.at) - t) <= DAY).sort((a, b) => Math.abs(Date.parse(a.at) - t) - Math.abs(Date.parse(b.at) - t))[0];
    if (near) {
      near.markets.push(m);
      continue;
    }
    if (!m.when || !inside(m.when)) continue;
    const bls = topic === "cpi" || topic === "jobs" || topic === "unemployment" || topic === "ppi";
    const sib = rows.find((r) => r.basis === "market" && r.topic === topic && sameDay(r.at, m.when as string));
    if (sib) {
      sib.markets.push(m);
      continue;
    }
    rows.push({ id: `market-${m.id}`, at: m.when, name: m.title, period: null, topic, agency: bls ? "Bureau of Labor Statistics" : "Market only", basis: "market", source: bls ? BLS_NOTE : "The listed market's own close; no agency schedule read covers it.", url: `https://kalshi.com/markets/${m.series.toLowerCase()}`, markets: [m] });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at) || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ last prints

export type BlsPointLike = { year: number; month: number; value: number; preliminary: boolean };
export type Print = {
  /** "2026-10" */
  month: string;
  /** The published figure in the series' headline form (CPI: % from a year earlier; unemployment: %; payrolls: monthly change in thousands). */
  value: number;
  /** This print less the one before it, in the same unit; null when the print before is not in the history read. */
  change: number | null;
  preliminary: boolean;
};
export type PrintTopic = "cpi" | "coreCpi" | "unemployment" | "payrolls";

const round1 = (x: number) => Math.round(x * 10 + (x >= 0 ? 1e-9 : -1e-9)) / 10;

/**
 * The last `n` monthly prints of a BLS series (newest first) from its index points (newest first): CPI and core CPI as
 * the 12-month change (unadjusted index, as the headline), unemployment as the rate, payrolls as the month's change.
 * "change" is the gap to the print before: no consensus forecast is read, so it is not a surprise against forecasts.
 */
export function lastPrints(topic: PrintTopic, points: BlsPointLike[], n = 6): Print[] {
  const pts = [...(points ?? [])].filter((p) => p && Number.isFinite(p.value)).sort((a, b) => b.year - a.year || b.month - a.month);
  const at = (y: number, m: number) => pts.find((p) => p.year === y && p.month === m);
  const values: Array<{ p: BlsPointLike; v: number }> = [];
  for (let i = 0; i < pts.length && values.length < n + 1; i++) {
    const p = pts[i];
    let v: number | null = null;
    if (topic === "cpi" || topic === "coreCpi") {
      const y = at(p.year - 1, p.month);
      v = y ? round1((p.value / y.value - 1) * 100) : null;
    } else if (topic === "unemployment") v = p.value;
    else {
      const prev = pts[i + 1];
      const contiguous = prev && (prev.year * 12 + prev.month) === (p.year * 12 + p.month - 1);
      v = contiguous ? Math.round(p.value - prev.value) : null;
    }
    if (v == null) break;
    values.push({ p, v });
  }
  return values.slice(0, n).map(({ p, v }, i) => {
    const older = values[i + 1];
    const change = older ? (topic === "payrolls" ? Math.round(v - older.v) : round1(v - older.v)) : null;
    return { month: `${p.year}-${String(p.month + 1).padStart(2, "0")}`, value: v, change, preliminary: p.preliminary };
  });
}

// ------------------------------------------------------------------ the Fed path from fed funds futures

export type FedPathRow = {
  decision: string;
  /** The contract the post-meeting rate was read from, e.g. "ZQZ26.CBT". */
  contract: string;
  pre: number;
  post: number;
  /** Basis points priced in at this meeting (post less pre). */
  moveBp: number;
  /** Basis points priced in from today's effective rate to after this meeting. */
  fromTodayBp: number;
  method: "formula" | "next-month";
};

const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
export const zqSymbol = (y: number, m0: number) => `ZQ${"FGHJKMNQUVXZ"[m0]}${String(y % 100).padStart(2, "0")}.CBT`;

/**
 * The rate path the futures price in, meeting by meeting, the standard way: a month's contract settles on the month's
 * average effective rate (100 - price); with the decision on day d of an N-day month, the rate after it is
 * (average x N - rate before x d) / (N - d), chained from today's effective rate. When fewer than 7 days follow the
 * decision, the next month's contract is the rate after it. The chain stops at the first meeting it cannot price.
 */
export function fedPath(effr: number, meetings: Array<{ decision: string }>, prices: Record<string, number>): FedPathRow[] {
  const out: FedPathRow[] = [];
  if (!Number.isFinite(effr)) return out;
  let pre = effr;
  for (const m of meetings) {
    const [y, mo, d] = m.decision.split("-").map(Number);
    const m0 = mo - 1;
    const N = daysIn(y, m0);
    const own = zqSymbol(y, m0);
    const next = zqSymbol(m0 === 11 ? y + 1 : y, (m0 + 1) % 12);
    let post: number | null = null;
    let contract = own;
    let method: FedPathRow["method"] = "formula";
    if (N - d >= 7 && Number.isFinite(prices[own])) post = ((100 - prices[own]) * N - pre * d) / (N - d);
    else if (Number.isFinite(prices[next])) {
      post = 100 - prices[next];
      contract = next;
      method = "next-month";
    }
    if (post == null || !Number.isFinite(post)) break;
    post = Math.round(post * 1000) / 1000;
    out.push({ decision: m.decision, contract, pre: Math.round(pre * 1000) / 1000, post, moveBp: Math.round((post - pre) * 100), fromTodayBp: Math.round((post - effr) * 100), method });
    pre = post;
  }
  return out;
}

/** The chance of each move at one meeting from a priced-in change, split into quarter points (fed-futures.ts's rule). */
export function moveSplit(moveBp: number): Array<{ label: string; p: number }> {
  if (!Number.isFinite(moveBp)) return [];
  const a = Math.abs(moveBp);
  const dir = moveBp >= 0 ? "Hike" : "Cut";
  if (a <= 25) return [{ label: "Hold", p: 1 - a / 25 }, { label: `${dir} 25bps`, p: a / 25 }];
  if (a <= 50) return [{ label: `${dir} 25bps`, p: 1 - (a - 25) / 25 }, { label: `${dir} 50bps`, p: (a - 25) / 25 }];
  return [];
}

/** A Kalshi decision row's label put into the same words ("Hold", "Hike 25bps", "Cut 50bps"), or null. */
export function decisionLabel(label: string): string | null {
  const l = String(label ?? "").toLowerCase();
  if (/\b(hold|no change|maintain\w*|unchanged)\b/.test(l)) return "Hold";
  // "More than 25" is not one step: no label.
  if (/>|\b(over|more than|above|at least)\b/.test(l)) return null;
  const bp = l.match(/(\d{2,3})\s*(bps?|basis)/);
  const size = bp ? Number(bp[1]) : 25;
  if (/\b(hike|raise|increase)\b/.test(l) && size) return `Hike ${size}bps`;
  if (/\b(cut|lower|decrease)\b/.test(l) && size) return `Cut ${size}bps`;
  return null;
}

/**
 * The last moment of the New York week that holds `now` (Sunday 23:59:59.999, New York), for the calendar's "This
 * week" view (backlog, from audit-bets-sports-weather:102). DST is read from the New York clock, never assumed.
 */
export function endOfNyWeek(now: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  const day = `${get("year")}-${get("month")}-${get("day")}`;
  const sunday = new Date(Date.parse(`${day}T00:00:00Z`) + (6 - dow) * 86400_000).toISOString().slice(0, 10);
  // Monday 00:00 New York after that Sunday, less one millisecond: the offset is read at that moment.
  const monday = new Date(Date.parse(`${sunday}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  const probe = Date.parse(`${monday}T05:00:00Z`);
  const nyHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false }).format(new Date(probe)));
  const offsetH = 5 - (nyHour % 24); // 5 in winter (EST), 4 in summer (EDT)
  return Date.parse(`${monday}T00:00:00Z`) + offsetH * 3600_000 - 1;
}

/** The rows that fall before the end of this New York week. */
export const thisWeekRows = <R extends { at: string }>(rows: readonly R[], now: number): R[] => {
  const end = endOfNyWeek(now);
  return rows.filter((r) => Date.parse(r.at) <= end);
};
