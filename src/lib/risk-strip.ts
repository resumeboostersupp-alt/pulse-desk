// "Before you buy or bet": the one risk strip (picks round 2026-12-08; advantage map section 4.1, "risk warnings
// before an entry"). One rule set for every pick row and market page, fed only from what the site already stores.
// Each item is a plain line with a level, its source and its as-of time. A figure that is not stored is listed as
// "not read", never guessed. These are warnings and descriptions: none is a forecast, and none has been tested as a
// signal (the thresholds are round numbers fixed in research/picks-design.md, not fits). Pure.
import type { RiskItem, RiskLevel } from "./top-picks.ts";
import { nextSession } from "./nyse-calendar.ts";

export type { RiskItem, RiskLevel };

export type StockFacts = {
  symbol: string;
  /** The session the row is as of, and how many sessions the holding window runs. */
  day: string;
  windowSessions: number;
  runwayQuarters?: number | null;
  noBurn?: boolean | null;
  cashAsOf?: string | null;
  /** Share count now against about a year before (a share: 0.36 = up 36%); null when a split falls between. */
  shareGrowth?: number | null;
  sharesAsOf?: string | null;
  /** Offering papers (S-1, S-3, 424B) filed in the last 365 days; undefined when the filings were not read. */
  offerings365?: number | null;
  filingsAt?: string | null;
  /** The next earnings date stored, and whether the source marks it confirmed; undefined when no calendar row exists. */
  earnings?: { date: string; confirmed: boolean } | null;
  earningsAt?: string | null;
  /** Halts stored for today; undefined when the halts store was not read. */
  haltsToday?: Array<{ at: string; code: string }> | null;
  /** Reg SHO threshold list: days on it of the stored lists; undefined when no list is stored. */
  threshold?: { on: boolean; days: number; read: number; newest: string | null } | null;
  /** Mean dollar volume over 20 sessions. */
  dollarVolume?: number | null;
  dollarVolumeAsOf?: string | null;
  /** Bid-ask spread as a share of the price, when a quote with both sides is stored. */
  spread?: number | null;
  spreadAsOf?: string | null;
  /** True on a big-move row: the score finds falls as often as rises. */
  eitherWay?: boolean;
};

export type BetFacts = {
  venue: string;
  bid: number | null;
  ask: number | null;
  size: number | null;
  quoteAt: string | null;
  closesAt: string | null;
  settles?: string | null;
  /** The other exchange's settlement source for the same question, when the question is listed on both. */
  otherSettles?: string | null;
  otherVenue?: string | null;
  /** True when the question itself is the Fed's decision. */
  aboutFed?: boolean;
  now: number;
};

/** Fed decision days (the site's meeting table), passed in so this file stays pure. */
export type FedDays = readonly string[];

const item = (id: string, level: RiskLevel, label: string, text: string, source: string, asOf: string | null = null): RiskItem => ({ id, level, label, text, source, asOf });
const usd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1000)}K`);

/** The last session of a holding window that starts the session after `day`. */
export function windowEnd(day: string, sessions: number): string {
  let d = day;
  for (let k = 0; k < Math.max(1, sessions); k++) d = nextSession(d);
  return d;
}

export const RISK = Object.freeze({ calendarMaxAgeDays: 7, runwayWarn: 4, growthWarn: 0.2, growthNote: 0.05, thinWarn: 1e6, thinNote: 5e6, spreadWarn: 0.02, spreadNote: 0.005, betWide: 0.05, betThin: 100 });

export function stockRisk(f: StockFacts, fed: FedDays = []): RiskItem[] {
  const out: RiskItem[] = [];
  const end = windowEnd(f.day, f.windowSessions);
  // Earnings inside the window: the site's strongest risk finding (earnings weeks break the usual range, t 21.8).
  // A calendar last read over a week before the row's day cannot vouch that no report falls inside the window.
  const calendarAge = f.earningsAt ? (Date.parse(`${f.day}T00:00:00Z`) - Date.parse(f.earningsAt)) / 86400000 : null;
  const stale = calendarAge != null && calendarAge > RISK.calendarMaxAgeDays;
  const inside = !!f.earnings && f.earnings.date > f.day && f.earnings.date <= end;
  if (f.earnings === undefined) out.push(item("earnings", "unread", "Earnings", "No earnings date is stored for this stock.", "stored catalysts"));
  else if (stale && !inside) out.push(item("earnings", "unread", "Earnings", `The stored earnings calendar was last read on ${String(f.earningsAt).slice(0, 10)}, too long ago to say no report falls inside the window.`, "stored catalysts", f.earningsAt ?? null));
  else if (f.earnings && f.earnings.date > f.day && f.earnings.date <= end) out.push(item("earnings", "warn", "Earnings inside the window", `Reports on ${f.earnings.date}${f.earnings.confirmed ? "" : " (estimated date)"}, inside the ${f.windowSessions}-session window. Report weeks break the usual range far more often.`, "stored catalysts", f.earningsAt ?? null));
  // No date on file is not "clear": the stored calendar covers a minority of stocks, so an absent date says nothing
  // about the window (dataaudit M11: "3 checked, clear: No report date inside the window" with no date stored).
  else if (!f.earnings) out.push(item("earnings", "unread", "Earnings", "No report date is on file for this stock, so a report inside the window cannot be ruled out.", "stored catalysts", f.earningsAt ?? null));
  else out.push(item("earnings", "clear", "Earnings", `Next report ${f.earnings.date}, after the window.`, "stored catalysts", f.earningsAt ?? null));
  const fedDay = fed.find((d) => d > f.day && d <= end);
  if (fedDay) out.push(item("fed", "note", "Fed decision inside the window", `The Fed decides on ${fedDay}.`, "the Fed's meeting calendar"));
  if (f.haltsToday === undefined) out.push(item("halt", "unread", "Halts", "The halts list was not read.", "Nasdaq's halt list"));
  else if (f.haltsToday && f.haltsToday.length) out.push(item("halt", "warn", "Halted today", `${f.haltsToday.length} trading ${f.haltsToday.length === 1 ? "halt" : "halts"} today (${f.haltsToday.map((h) => h.code || "code not given").join(", ")}).`, "Nasdaq's halt list", f.haltsToday[0].at));
  else out.push(item("halt", "clear", "Halts", "No halt stored today.", "Nasdaq's halt list"));
  if (f.threshold === undefined || f.threshold === null) out.push(item("threshold", "unread", "Threshold list", "No Reg SHO threshold list is stored.", "Nasdaq and NYSE threshold lists"));
  else if (f.threshold.on) out.push(item("threshold", "warn", "On the Reg SHO threshold list", `On the list ${f.threshold.days} of the last ${f.threshold.read} stored days: many shares sold short were not delivered.`, "Nasdaq and NYSE threshold lists", f.threshold.newest));
  else out.push(item("threshold", "clear", "Threshold list", "Not on the Reg SHO threshold list.", "Nasdaq and NYSE threshold lists", f.threshold.newest));
  // Dilution: until the dilution round lands, cash runway and the year's share-count change stand in for it.
  if (f.noBurn) out.push(item("runway", "clear", "Cash", "Operations brought cash in last quarter.", "SEC company facts", f.cashAsOf ?? null));
  else if (f.runwayQuarters == null) out.push(item("runway", "unread", "Cash runway", "Cash and cash use are not stored for this company.", "SEC company facts"));
  else if (f.runwayQuarters < RISK.runwayWarn) out.push(item("runway", "warn", "Short cash runway", `Cash covers about ${f.runwayQuarters.toFixed(1)} quarters at last quarter's use. Companies short of cash often sell shares.`, "SEC company facts", f.cashAsOf ?? null));
  else out.push(item("runway", "clear", "Cash runway", `Cash covers about ${f.runwayQuarters.toFixed(1)} quarters at last quarter's use.`, "SEC company facts", f.cashAsOf ?? null));
  if (f.shareGrowth == null) out.push(item("shares", "unread", "Share count", "A year's change in the share count is not stored (or a split falls inside it).", "SEC company facts"));
  else if (f.shareGrowth >= RISK.growthWarn) out.push(item("shares", "warn", "Share count rising", `Shares outstanding are up ${(f.shareGrowth * 100).toFixed(0)}% in a year.`, "SEC company facts", f.sharesAsOf ?? null));
  else if (f.shareGrowth >= RISK.growthNote) out.push(item("shares", "note", "Share count", `Shares outstanding are up ${(f.shareGrowth * 100).toFixed(0)}% in a year.`, "SEC company facts", f.sharesAsOf ?? null));
  else out.push(item("shares", "clear", "Share count", `Shares outstanding changed ${(f.shareGrowth * 100).toFixed(0)}% in a year.`, "SEC company facts", f.sharesAsOf ?? null));
  if (f.offerings365 != null && f.offerings365 > 0) out.push(item("offerings", f.offerings365 >= 2 ? "warn" : "note", "Offering papers", `${f.offerings365} offering ${f.offerings365 === 1 ? "paper" : "papers"} filed in the last 365 days.`, "SEC filings index", f.filingsAt ?? null));
  if (f.dollarVolume == null) out.push(item("volume", "unread", "Trading volume", "Dollar volume is not stored for this stock.", "the Explosive board's daily bars"));
  else if (f.dollarVolume < RISK.thinWarn) out.push(item("volume", "warn", "Thin trading", `About ${usd(f.dollarVolume)} traded a day over 20 sessions: an order can move the price.`, "the Explosive board's daily bars", f.dollarVolumeAsOf ?? null));
  else if (f.dollarVolume < RISK.thinNote) out.push(item("volume", "note", "Light trading", `About ${usd(f.dollarVolume)} traded a day over 20 sessions.`, "the Explosive board's daily bars", f.dollarVolumeAsOf ?? null));
  else out.push(item("volume", "clear", "Trading volume", `About ${usd(f.dollarVolume)} traded a day over 20 sessions.`, "the Explosive board's daily bars", f.dollarVolumeAsOf ?? null));
  if (f.spread == null) out.push(item("spread", "unread", "Bid-ask spread", "No two-sided stock quote is stored, so the spread is not shown.", "not stored"));
  else out.push(item("spread", f.spread >= RISK.spreadWarn ? "warn" : f.spread >= RISK.spreadNote ? "note" : "clear", f.spread >= RISK.spreadWarn ? "Wide spread" : "Bid-ask spread", `The spread is ${(f.spread * 100).toFixed(2)}% of the price.`, "stored quote", f.spreadAsOf ?? null));
  if (f.eitherWay) out.push(item("either-way", "note", "Either way", "This score finds falls as often as rises: it is a size call, not a direction.", "the site's own tests"));
  return out;
}

export function betRisk(f: BetFacts, fed: FedDays = []): RiskItem[] {
  const out: RiskItem[] = [];
  const two = f.bid != null && f.ask != null && f.bid > 0 && f.ask < 1 && f.ask > f.bid;
  if (!two) out.push(item("width", "warn", "No two-sided quote", "Only one side of the quote is stored: there may be nobody to trade with.", "stored quote", f.quoteAt));
  else {
    const w = (f.ask as number) - (f.bid as number);
    out.push(item("width", w >= RISK.betWide ? "warn" : "clear", w >= RISK.betWide ? "Wide quote" : "Quote width", `The quote is ${(w * 100).toFixed(0)}¢ wide (${((f.bid as number) * 100).toFixed(0)}¢ bid, ${((f.ask as number) * 100).toFixed(0)}¢ ask).`, "stored quote", f.quoteAt));
  }
  if (f.size == null) out.push(item("size", "unread", "Size at the quote", "The shares resting at this price are not stored.", "stored quote"));
  else out.push(item("size", f.size < RISK.betThin ? "warn" : "clear", f.size < RISK.betThin ? "Little size at the quote" : "Size at the quote", `About ${Math.round(f.size).toLocaleString("en-US")} shares rested at this price when the quote was stored.`, "stored quote", f.quoteAt));
  const closes = f.closesAt ? Date.parse(f.closesAt) : NaN;
  if (Number.isFinite(closes)) {
    const h = (closes - f.now) / 3600000;
    if (h < 6) out.push(item("close", "note", "Closes soon", `Closes in about ${Math.max(0, Math.round(h))} hours: the price can move fast near the close.`, "the listing", f.closesAt));
    if (!f.aboutFed) {
      const today = new Date(f.now).toISOString().slice(0, 10);
      const closeDay = new Date(closes).toISOString().slice(0, 10);
      const fedDay = fed.find((d) => d >= today && d <= closeDay);
      if (fedDay) out.push(item("fed", "note", "Fed decision before the close", `The Fed decides on ${fedDay}, before this closes.`, "the Fed's meeting calendar"));
    }
  }
  const s = (f.settles ?? "").trim();
  if (f.settles === undefined) out.push(item("settles", "unread", "Settlement source", "The listing's settlement source was not read.", "the listing"));
  else if (!s) out.push(item("settles", "note", "No settlement source named", "The listing names no settlement source: read the exchange's full rules first.", "the listing"));
  else out.push(item("settles", "clear", "Settlement source", `Settles on: ${s}.`, "the listing"));
  if (f.otherSettles !== undefined && f.otherSettles !== null && f.otherVenue) {
    const o = f.otherSettles.trim();
    if (s && o && o.toLowerCase() !== s.toLowerCase()) out.push(item("rules", "warn", "The other exchange may settle differently", `${f.otherVenue} names "${o}" for the same question; this listing names "${s}". A price gap between them is not a lock-in.`, "both listings"));
  }
  return out;
}

/** The strip's one-line summary: how many warnings, and the first. */
export function riskSummary(items: readonly RiskItem[]): { warns: number; notes: number; unread: number; text: string } {
  const warns = items.filter((i) => i.level === "warn");
  const notes = items.filter((i) => i.level === "note");
  const unread = items.filter((i) => i.level === "unread").length;
  const text = warns.length ? warns.map((w) => w.label).join(" · ") : notes.length ? notes.map((n) => n.label).join(" · ") : "No warning in what is stored";
  return { warns: warns.length, notes: notes.length, unread, text };
}
