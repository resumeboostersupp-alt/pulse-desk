// Analysts' forecast changes and company insiders' trades, per stock, from two of Nasdaq's public quote-page
// answers (api.nasdaq.com, keyless; figures from Zacks Investment Research and from insiders' own filings):
//   /api/analyst/{SYMBOL}/estimate-momentum   analysts' average profit-per-share forecast now, a week ago and a
//                                              month ago, for this fiscal quarter and this fiscal year, and how
//                                              many analysts raised or lowered their forecast
//   /api/company/{SYMBOL}/insider-trades      counts and shares of insiders' purchases and sales over 3 and 12
//                                              months, and the latest 15 trades
// The pure part: parsers, the stored snapshot's shape, and the plain-words reading. The collector and loader are in
// analyst-insider.server.ts.
//
// POINT IN TIME. Both answers are current snapshots with no history. The value is in saving one snapshot per stock
// per day from now on, each stamped with the time this site FIRST saw it (never overwritten). The dates inside an
// answer (a trade's date, "a month ago") are Nasdaq's and are not when the public could first know them. Each
// insider trade is stored once, in the snapshot of the day this site first saw it, with that time.
//
// NOTHING HERE HAS BEEN TESTED AS A FORECAST. The wording says what the records show and never what a price may do.

export const SNAPSHOT_KIND = "analyst-insider";
/** Snapshots older than this are deleted. */
export const KEEP_DAYS = 400;
/** Our own month comparison uses the newest stored snapshot at least this many days before the latest one ... */
export const OWN_MONTH_MIN_DAYS = 28;
/** ... and not older than this. */
export const OWN_MONTH_MAX_DAYS = 45;

export type Consensus = {
  /** Fiscal period as Nasdaq writes it, e.g. "Sep 2027". */
  period: string | null;
  now: number | null;
  weekAgo: number | null;
  monthAgo: number | null;
};

export type Momentum = {
  quarter: Consensus;
  year: Consensus;
  /** Analysts who raised or lowered their forecast, as Nasdaq counts them (its time window is not stated). */
  raisedQuarter: number | null;
  loweredQuarter: number | null;
  raisedYear: number | null;
  loweredYear: number | null;
};

export type InsiderWindow = {
  /** Number of open-market purchases. */
  buys: number | null;
  /** Number of sales (Nasdaq's count includes sales planned in advance). */
  sells: number | null;
  trades: number | null;
  sharesBought: number | null;
  sharesSold: number | null;
  /** Shares bought minus shares sold, as Nasdaq gives it. */
  net: number | null;
};

export type InsiderSummary = { m3: InsiderWindow; m12: InsiderWindow; totalRecords: number | null };

/** One listed insider trade: [who, role, trade day YYYY-MM-DD, kind, shares, price or null, first seen ISO time]. */
export type TradeTuple = [string, string, string, string, number, number | null, string];

export type Parsed<T> = { status: "ok"; value: T } | { status: "none" } | { status: "unreadable" };

export type Snapshot = {
  v: 1;
  symbol: string;
  /** The New York day this snapshot is for (one a stock a day). */
  day: string;
  /** When this site first read it. Never changed after it is written. */
  firstSeen: string;
  momentum: Momentum | null;
  momentumStatus: "ok" | "none";
  insider: InsiderSummary | null;
  insiderStatus: "ok" | "none";
  /** Trades in this answer that no earlier snapshot of this stock listed, stamped with this snapshot's time. */
  newTrades: TradeTuple[];
  /** How many trades the answer listed (new or not). */
  tradesListed: number;
};

// ------------------------------------------------------------------ small readers

/** "946,322" -> 946322, "(946,322)" -> -946322, "$356.26" -> 356.26, "-1.5" -> -1.5; anything else null. */
export function numberFrom(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  // Thousands groups must be whole ("1,234,567"); a stray comma ("1,2,3") is not a number.
  const m = s.match(/^(\()?\s*(-)?\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*(\))?$/);
  if (!m) return null;
  if (Boolean(m[1]) !== Boolean(m[4])) return null;
  const n = Number(m[3].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return m[1] || m[2] ? -n : n;
}

/** "11/27/2026" -> "2026-11-27"; anything else null. */
export function dayFrom(v: unknown): string | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Nasdaq's "no record" answer: status 200 with data null and a 1002 "No record found." message. */
function noRecord(json: unknown): boolean {
  const root = obj(json);
  if (!root || root.data !== null) return false;
  const msgs = obj(root.status)?.bCodeMessage;
  return Array.isArray(msgs) && msgs.some((m) => /no record/i.test(String(obj(m)?.errorMessage ?? "")));
}

// ------------------------------------------------------------------ parsers

const period = (text: unknown): string | null => {
  const m = typeof text === "string" ? text.match(/([A-Z][a-z]{2}\s+\d{4})\s*$/) : null;
  return m ? m[1].replace(/\s+/g, " ") : null;
};

/** The estimate-momentum answer. "none" for Nasdaq's no-record answer (funds, uncovered stocks). */
export function parseMomentum(json: unknown): Parsed<Momentum> {
  if (noRecord(json)) return { status: "none" };
  const data = obj(obj(json)?.data);
  const cc = obj(data?.changeInConsensus);
  const ec = obj(data?.estimatesChanged);
  if (!data || !cc || !ec) return { status: "unreadable" };
  const mean = (k: string, f: "qtrMean" | "yrMean") => numberFrom(obj(cc[k])?.[f]);
  const count = (k: string) => {
    const n = numberFrom(obj(ec[k])?.changeValue);
    return n != null && n >= 0 && Number.isInteger(n) ? n : null;
  };
  const momentum: Momentum = {
    quarter: { period: period(cc.fiscalQtrEndText), now: mean("currentData", "qtrMean"), weekAgo: mean("weekData", "qtrMean"), monthAgo: mean("monthData", "qtrMean") },
    year: { period: period(cc.fiscalYearEndText), now: mean("currentData", "yrMean"), weekAgo: mean("weekData", "yrMean"), monthAgo: mean("monthData", "yrMean") },
    raisedQuarter: count("quarterDataUp"),
    loweredQuarter: count("quarterDataDown"),
    raisedYear: count("yearDataUp"),
    loweredYear: count("yearDataDown"),
  };
  const anything = [momentum.quarter.now, momentum.year.now, momentum.raisedYear, momentum.loweredYear, momentum.raisedQuarter, momentum.loweredQuarter].some((x) => x != null);
  return anything ? { status: "ok", value: momentum } : { status: "unreadable" };
}

type Row = Record<string, unknown>;
const rowsOf = (v: unknown): Row[] => {
  const rows = obj(v)?.rows;
  return Array.isArray(rows) ? (rows.filter((r) => obj(r)) as Row[]) : [];
};
const pick = (rows: Row[], label: RegExp, col: "months3" | "months12"): number | null => {
  const r = rows.find((x) => label.test(String(x.insiderTrade ?? "")));
  return r ? numberFrom(r[col]) : null;
};

function windowOf(trades: Row[], shares: Row[], col: "months3" | "months12"): InsiderWindow {
  return {
    buys: pick(trades, /open market buys/i, col),
    sells: pick(trades, /number of sells/i, col),
    trades: pick(trades, /total insider trades/i, col),
    sharesBought: pick(shares, /shares bought/i, col),
    sharesSold: pick(shares, /shares sold/i, col),
    net: pick(shares, /net activity/i, col),
  };
}

/** The listed trades, without a first-seen time (the collector adds it). Rows that do not read are left out. */
export type ListedTrade = { who: string; role: string; day: string; kind: string; shares: number; price: number | null };

/** The insider-trades answer: the 3- and 12-month counts and the listed trades. */
export function parseInsider(json: unknown): Parsed<{ summary: InsiderSummary; trades: ListedTrade[] }> {
  if (noRecord(json)) return { status: "none" };
  const data = obj(obj(json)?.data);
  if (!data) return { status: "unreadable" };
  const counts = rowsOf(data.numberOfTrades);
  const shares = rowsOf(data.numberOfSharesTraded);
  const table = obj(data.transactionTable);
  const listed = rowsOf(obj(table?.table));
  if (!counts.length && !shares.length && !listed.length) return { status: "unreadable" };
  const trades: ListedTrade[] = [];
  for (const r of listed) {
    const day = dayFrom(r.lastDate);
    const n = numberFrom(r.sharesTraded);
    const who = typeof r.insider === "string" ? r.insider.trim() : "";
    const kind = typeof r.transactionType === "string" ? r.transactionType.trim() : "";
    if (!day || n == null || !who || !kind) continue;
    const price = numberFrom(r.lastPrice);
    trades.push({ who, role: typeof r.relation === "string" ? r.relation.trim() : "", day, kind, shares: Math.abs(n), price: price != null && price > 0 ? price : null });
  }
  const total = numberFrom(table?.totalRecords);
  return { status: "ok", value: { summary: { m3: windowOf(counts, shares, "months3"), m12: windowOf(counts, shares, "months12"), totalRecords: total }, trades } };
}

/** A trade's identity across days: the same person, day, kind, shares and price is the same trade. */
export const tradeKey = (t: { who: string; day: string; kind: string; shares: number; price: number | null }) => `${t.who}|${t.day}|${t.kind}|${t.shares}|${t.price ?? ""}`;
export const tupleKey = (t: TradeTuple) => tradeKey({ who: t[0], day: t[2], kind: t[3], shares: t[4], price: t[5] });

/** The listed trades no earlier snapshot listed, stamped with `seenAt`. Earlier ones keep their own first-seen time. */
export function newTradesOf(listed: ListedTrade[], seenBefore: Set<string>, seenAt: string): TradeTuple[] {
  const out: TradeTuple[] = [];
  const here = new Set<string>();
  for (const t of listed) {
    const k = tradeKey(t);
    if (seenBefore.has(k) || here.has(k)) continue;
    here.add(k);
    out.push([t.who, t.role, t.day, t.kind, t.shares, t.price, seenAt]);
  }
  return out;
}

export function buildSnapshot(args: { symbol: string; day: string; firstSeen: string; momentum: Parsed<Momentum>; insider: Parsed<{ summary: InsiderSummary; trades: ListedTrade[] }>; seenBefore: Set<string> }): Snapshot | null {
  const { momentum, insider } = args;
  if (momentum.status === "unreadable" || insider.status === "unreadable") return null;
  const trades = insider.status === "ok" ? insider.value.trades : [];
  return {
    v: 1,
    symbol: args.symbol,
    day: args.day,
    firstSeen: args.firstSeen,
    momentum: momentum.status === "ok" ? momentum.value : null,
    momentumStatus: momentum.status,
    insider: insider.status === "ok" ? insider.value.summary : null,
    insiderStatus: insider.status,
    newTrades: newTradesOf(trades, args.seenBefore, args.firstSeen),
    tradesListed: trades.length,
  };
}

// ------------------------------------------------------------------ dates

/** The calendar day in New York for a time, "YYYY-MM-DD". */
export function nyDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

// ------------------------------------------------------------------ the reading

export type Direction = "up" | "down" | "same";

export type EstimateReading = {
  /** Which forecast: the fiscal year when Nasdaq gives one, else the quarter. */
  basis: "year" | "quarter";
  period: string | null;
  from: number;
  to: number;
  direction: Direction;
  raised: number | null;
  lowered: number | null;
};

export type OwnMonth = { fromDay: string; from: number; to: number; direction: Direction; period: string | null };

export type InsiderReading = { buys: number; sells: number; netShares: number | null; direction: "bought" | "sold" | "none" | "even" };

export type Reading = {
  symbol: string;
  day: string;
  firstSeen: string;
  estimates: EstimateReading | null;
  /** The same forecast compared with this site's own snapshot about a month earlier, once one exists. */
  ownMonth: OwnMonth | null;
  insider: InsiderReading | null;
  coveredByAnalysts: boolean;
};

const dir = (from: number, to: number): Direction => (Math.abs(to - from) < 0.005 ? "same" : to > from ? "up" : "down");

/** The reading from a stock's newest snapshot and, when there is one, its snapshot about a month earlier. */
export function readingFor(latest: Snapshot, monthEarlier: Snapshot | null = null): Reading {
  const m = latest.momentum;
  let estimates: EstimateReading | null = null;
  if (m) {
    const useYear = m.year.now != null && m.year.monthAgo != null;
    const c = useYear ? m.year : m.quarter;
    if (c.now != null && c.monthAgo != null) {
      estimates = {
        basis: useYear ? "year" : "quarter",
        period: c.period,
        from: c.monthAgo,
        to: c.now,
        direction: dir(c.monthAgo, c.now),
        raised: useYear ? m.raisedYear : m.raisedQuarter,
        lowered: useYear ? m.loweredYear : m.loweredQuarter,
      };
    }
  }
  let ownMonth: OwnMonth | null = null;
  if (estimates && monthEarlier?.momentum) {
    const gap = daysBetween(monthEarlier.day, latest.day);
    const then = estimates.basis === "year" ? monthEarlier.momentum.year : monthEarlier.momentum.quarter;
    // Only the same, known fiscal period compares: a new fiscal year resets the forecast, and two unknown periods
    // may be different years.
    if (gap >= OWN_MONTH_MIN_DAYS && gap <= OWN_MONTH_MAX_DAYS && then.now != null && estimates.period != null && then.period === estimates.period) {
      ownMonth = { fromDay: monthEarlier.day, from: then.now, to: estimates.to, direction: dir(then.now, estimates.to), period: estimates.period };
    }
  }
  let insider: InsiderReading | null = null;
  const w = latest.insider?.m3;
  if (w && w.buys != null && w.sells != null) {
    const net = w.net;
    const direction = w.buys === 0 && w.sells === 0 ? "none" : net == null ? (w.buys > w.sells ? "bought" : w.sells > w.buys ? "sold" : "even") : net > 0 ? "bought" : net < 0 ? "sold" : "even";
    insider = { buys: w.buys, sells: w.sells, netShares: net, direction };
  }
  return { symbol: latest.symbol, day: latest.day, firstSeen: latest.firstSeen, estimates, ownMonth, insider, coveredByAnalysts: latest.momentumStatus === "ok" };
}

/** From a stock's stored snapshots (any order), the newest one at least OWN_MONTH_MIN_DAYS before `day`, if close enough. */
export function monthEarlierOf(snapshots: Snapshot[], day: string): Snapshot | null {
  let best: Snapshot | null = null;
  for (const s of snapshots) {
    const gap = daysBetween(s.day, day);
    if (gap < OWN_MONTH_MIN_DAYS || gap > OWN_MONTH_MAX_DAYS) continue;
    if (!best || s.day > best.day) best = s;
  }
  return best;
}

// ------------------------------------------------------------------ plain words

const plural = (n: number, one: string, many = `${one}s`) => (n === 0 ? `no ${many}` : `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`);
const usd = (x: number) => (x < 0 ? `-$${Math.abs(x).toFixed(2)}` : `$${x.toFixed(2)}`);
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

/** One sentence on analysts' forecasts, or null when Nasdaq had none. */
export function estimateSentence(r: Reading): string | null {
  const e = r.estimates;
  if (!e) return null;
  const what = `Analysts' average forecast of profit per share for the ${e.basis === "year" ? "fiscal year" : "fiscal quarter"}${e.period ? ` ending ${e.period}` : ""}`;
  const move = e.direction === "same" ? `stayed at ${usd(e.to)} over the past month` : `${e.direction === "up" ? "rose" : "fell"} over the past month, from ${usd(e.from)} to ${usd(e.to)}`;
  const counts =
    e.raised != null && e.lowered != null
      ? e.raised + e.lowered === 0
        ? " No analyst changed their forecast in Nasdaq's latest count."
        : ` In Nasdaq's latest count, ${plural(e.raised, "analyst")} raised their forecast and ${plural(e.lowered, "analyst")} lowered it.`
      : "";
  const own = r.ownMonth
    ? ` This site's own copy from ${dayText(r.ownMonth.fromDay)} showed ${usd(r.ownMonth.from)}${r.ownMonth.direction === "same" ? ", the same as now" : `, so it has ${r.ownMonth.direction === "up" ? "risen" : "fallen"} since then`}.`
    : "";
  return `${what} ${move}.${counts}${own}`;
}

/** One sentence on insiders' trades over the last three months, or null when there are no figures. */
export function insiderSentence(r: Reading): string | null {
  const i = r.insider;
  if (!i) return null;
  if (i.direction === "none") return "Company insiders reported no purchases or sales in the last three months.";
  const counts = `${plural(i.buys, "purchase")} on the open market and ${plural(i.sells, "sale")}`;
  const net = i.netShares == null ? "" : i.netShares === 0 ? ", with as many shares bought as sold" : `, a net ${Math.abs(i.netShares).toLocaleString("en-US")} shares ${i.netShares > 0 ? "bought" : "sold"}`;
  const caution = i.sells > 0 ? " Many insider sales are planned months ahead or made to pay taxes on shares received as pay." : "";
  return `In the last three months company insiders made ${counts}${net}.${caution}`;
}

/** The note shown beside a stock: what the records show, when they were read, and that it is not a forecast. */
export function noteFor(r: Reading): string {
  const parts = [estimateSentence(r), insiderSentence(r)].filter((s): s is string => Boolean(s));
  if (!parts.length) return `Nasdaq had no analyst forecasts or insider trades for ${r.symbol} when this site last looked, on ${dayText(r.day)}.`;
  return `${parts.join(" ")} Read from Nasdaq on ${dayText(r.day)}. These are records of what people did, not a forecast of the share price; this site has not tested whether they tell anything about it.`;
}
