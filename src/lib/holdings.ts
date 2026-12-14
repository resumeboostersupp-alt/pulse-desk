// What the site's scored rules say about something a visitor already holds.
//
// Nothing here is new evidence. It applies three results that were scored
// elsewhere to one position: the winners-list exit rule (stocks only), the
// twelve-month trend flag, and the price levels with their scored odds. Where
// no scored rule speaks, it says so instead of filling the gap.
import type { TrendRow } from "./trend.ts";

export type Holding = {
  id: string;
  symbol: string;
  name: string;
  kind: string;
  /** The price paid, as typed by the visitor. */
  paid: number;
  /** The day it was added, YYYY-MM-DD. */
  since: string;
  /** How many shares or units, as typed by the visitor; absent when not given. Used only for dollar value and weights. */
  qty?: number;
};

export type HoldingInput = {
  kind: string;
  symbol: string;
  /** On this month's strongest-tenth list: how many month-ends running, and its rank. null when not on it. */
  listed: { months: number; rank: number; of: number } | null;
  /** On last month's list and not on this one. */
  left: boolean;
  /** False when no ranking has been stored yet, so "not on the list" cannot be told from "unknown". */
  listKnown: boolean;
  /** Above where it stood twelve months ago. null when there is too little history. */
  up12: boolean | null;
  /** This class's scored result for the twelve-month trend rule. */
  trend: TrendRow | undefined;
  /** The exit rule that held up, with how long names typically stayed. null when none did. */
  holdRule: { medianStay: number; meanStay: number } | null;
  /** What the stocks that dropped off the list did the next month against the average stock, in each half of history. */
  leftAfter?: { first: number; second: number; verdict: string } | null;
  /** Whether the list's edge also showed on complete data, and the sentence that says what that data found. */
  confirmed?: boolean;
  outsideNote?: string;
};

export type HoldingStatus = {
  /** hold: a scored rule keeps it. exit: a scored rule lets it go. caution: the trend flag is on. none: no scored rule speaks. */
  state: "hold" | "exit" | "caution" | "none";
  headline: string;
  why: string[];
};

const pc = (x: number, digits = 0) => `${Math.abs(x * 100).toFixed(digits)}%`;

/** Whether the trend rule earned its place as a risk flag in this class: it cut the worst fall by ten points without costing return for the risk. */
export function trendUseful(trend: TrendRow | undefined): boolean {
  if (!trend) return false;
  return Math.abs(trend.always.worstFall) - Math.abs(trend.trend.worstFall) >= 0.1 && trend.trend.ratio >= trend.always.ratio;
}

export function holdingStatus(input: HoldingInput): HoldingStatus {
  const why: string[] = [];
  const flag = trendUseful(input.trend);
  const below = input.up12 === false && flag;
  const t = input.trend;
  const trendLine = () => {
    if (!t || input.up12 == null) return;
    if (!flag) {
      why.push("Trend: the twelve-month trend rule did not improve return for the risk taken in this kind of market, so it is not used as a flag.");
    } else if (input.up12) {
      why.push(`Trend: it is above where it stood twelve months ago, so the trend flag is off. Holding only while above that level cut the worst fall from ${pc(t.always.worstFall)} to ${pc(t.trend.worstFall)} in this kind of market. It does not predict the next month.`);
    } else {
      why.push(`Trend: it is below where it stood twelve months ago. Holding only while above that level cut the worst fall from ${pc(t.always.worstFall)} to ${pc(t.trend.worstFall)} in this kind of market, at a cost of ${pc(t.always.yearly - t.trend.yearly)} a year in return.`);
    }
  };

  if (input.kind === "equity" && input.listKnown && input.holdRule) {
    const stay = `Names stayed on the list for ${input.holdRule.medianStay} months in the middle case and ${input.holdRule.meanStay.toFixed(1)} on average.`;
    if (input.left) {
      why.push(`List: ${input.symbol} was on last month's strongest-tenth list and is not on this month's. Of five exits scored on this site's own history, only selling at this point kept the list's edge; every longer hold lost it.`);
      const after = input.leftAfter;
      if (after) {
        const sign = (x: number) => `${x >= 0 ? "+" : "−"}${pc(x, 2)}`;
        why.push(
          after.verdict === "lags in both halves"
            ? `What happened next to stocks that dropped off: they trailed the average stock (${sign(after.first)} then ${sign(after.second)} a month).`
            : `What happened next to stocks that dropped off: about the same as the average stock (${sign(after.first)} then ${sign(after.second)} a month, neither clear of zero). So an exit here means the edge is gone, not that the stock is expected to fall.`,
        );
      }
      why.push("That is a statement about the group of stocks that dropped off, not a forecast for this one. Some went on to rise.");
      trendLine();
      return { state: "exit", headline: "Off the list: the edge is gone", why };
    }
    if (input.listed) {
      const run = input.listed.months === 1 ? "new this month" : input.listed.months > 12 ? "over a year running" : `${input.listed.months} months running`;
      why.push(`List: ${input.symbol} is on this month's strongest-tenth list (rank ${input.listed.rank.toLocaleString()} of ${input.listed.of.toLocaleString()}, ${run}). The list's rule keeps a name until it drops off at a monthly check; in this site's own history that was the only exit that kept the list's edge. ${stay}`);
      if (input.outsideNote) why.push(`How far to trust it: ${input.outsideNote}`);
      trendLine();
      why.push("The list is re-ranked after each month-end. This card changes to an exit the month the name drops off.");
      const unproven = input.confirmed === false;
      return { state: below ? "caution" : "hold", headline: below ? "On the list, but below its level a year ago" : unproven ? "On the list: a lead, not proven" : "The tested rule holds", why };
    }
    why.push(`List: ${input.symbol} is not on the strongest-tenth list, and did not just leave it. The one rule here about which stocks to hold, itself only a lead, says nothing for or against it.`);
  } else if (input.kind === "equity") {
    why.push("List: no ranking is stored yet, so the winners-list rule cannot be read.");
  } else {
    why.push("No scored rule on this site says when to hold or sell this kind of market. Patterns, trend rules and macro states were all tested for direction and none held up.");
  }
  trendLine();
  if (below) return { state: "caution", headline: "Below its level a year ago", why };
  return { state: "none", headline: "No tested rule speaks", why };
}

/** Gain or loss on the price paid, as a fraction. */
export function gainOn(paid: number, last: number): number | null {
  return paid > 0 && last > 0 ? last / paid - 1 : null;
}

/** The most holdings one browser keeps. addHolding refuses past it, so nothing shown is dropped on reload. */
export const MAX_HOLDINGS = 40;

/** A real calendar day as YYYY-MM-DD. */
export const isDay = (day: unknown): day is string => {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
};

/** The visitor's own calendar day (not the UTC one, which is already tomorrow on a US evening). */
export function localDay(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/**
 * Adds a holding to the list, or says why not. A market already held is left as it is; past MAX_HOLDINGS nothing is
 * added and `refused` says so, so the page can show it. `today` is the visitor's own date (localDay).
 */
export function addHolding(cur: Holding[], market: { id: string; symbol: string; name: string; kind: string }, paid: number, today: string = localDay()): { list: Holding[]; refused: string | null } {
  if (!(paid > 0) || !Number.isFinite(paid)) return { list: cur, refused: "Type the price you paid, above zero." };
  if (cur.some((h) => h.id === market.id)) return { list: cur, refused: null };
  if (cur.length >= MAX_HOLDINGS) return { list: cur, refused: `This page keeps at most ${MAX_HOLDINGS} holdings. Remove one to add ${market.symbol}.` };
  const since = isDay(today) ? today : localDay();
  return { list: [...cur, { id: market.id, symbol: market.symbol, name: market.name, kind: market.kind, paid: paid < 20 ? Number(paid.toPrecision(6)) : Number(paid.toFixed(2)), since }], refused: null };
}

/** Whole days from `since` to `today`, never below zero; null when `since` is not a real day. */
export function daysHeld(since: string, today: string = localDay()): number | null {
  if (!isDay(since) || !isDay(today)) return null;
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86400000));
}

/** Reads a stored list defensively: anything malformed is dropped, and a missing or broken date is left blank rather than shown as "NaN days". */
export function parseHoldings(raw: string | null): Holding[] {
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Holding => !!item && typeof item.id === "string" && typeof item.symbol === "string" && typeof item.kind === "string" && Number.isFinite(item.paid))
      .map((item) => (isDay(item.since) ? item : { ...item, since: "" }))
      .map((item) => {
        // A quantity is kept only when it is a positive number; anything else is dropped, never shown as NaN.
        const { qty, ...rest } = item;
        return typeof qty === "number" && Number.isFinite(qty) && qty > 0 ? { ...rest, qty } : rest;
      })
      .slice(0, MAX_HOLDINGS);
  } catch {
    return [];
  }
}

export type SellFund = { symbol: string; price: number; up: boolean | null; line: number | null; exit: number | null; checkOn: string };
export type SellCall = {
  /** in: the rule holds it. watch: held, but today is below the level the next check uses. out: the rule's reading is out. none: no tested rule covers it. */
  state: "in" | "watch" | "out" | "none";
  headline: string;
  lines: string[];
};

const money = (x: number) => (x >= 100 ? x.toFixed(2) : x.toFixed(x < 20 ? 3 : 2));
const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/**
 * What the one tested rule says about selling a holding: the ten-month rule, which covers the nine funds it was
 * scored on and nothing else. It states the rule's reading and the exact level its next check uses. It never uses
 * the price paid, and it is not advice: it knows nothing about the holder.
 */
export function sellCall(symbol: string, fund: SellFund | undefined, matched: { pass: boolean } | null, fresh: string | null = null): SellCall {
  if (!fund || fund.up == null || fund.exit == null) {
    return {
      state: "none",
      headline: `No tested rule says when to sell ${symbol}`,
      lines: [
        "The only sell rule that has been scored here is the ten-month rule, and it was scored on nine funds: SPY, IWM, EFA, EEM, VNQ, TLT, IEF, GLD and DBC.",
        "Tried and failed as sell rules: a daily 200-day check, a 10% trailing stop, a stop with a target, selling into the turn of the month, and every stock rule that was tested for direction.",
      ],
    };
  }
  const gap = fund.price / fund.exit - 1;
  const pct = `${Math.abs(gap * 100).toFixed(1)}%`;
  const level = `about ${money(fund.exit)}`;
  const check = dayWords(fund.checkOn);
  const label = matched && !matched.pass ? "On a hundred years of US data, this rule's smaller falls could not be told apart from simply holding less stock." : null;
  const common = [
    "The rule has no fixed holding period: it has kept funds for anything from a month to several years, and it cannot say in advance how long this hold will last.",
    "It does not use the price you paid.",
    ...(label ? [label] : []),
    ...(fresh ? [fresh] : []),
    "This is what one tested rule says about this holding. It knows nothing about your taxes, your other holdings or what you can afford to lose, and it is not advice.",
  ];
  if (!fund.up) {
    return {
      state: "out",
      headline: `The ten-month rule's reading is out of ${symbol}`,
      lines: [
        `Its last month-end close was below its ten-month average${fund.line != null ? ` of ${money(fund.line)}` : ""}, so the rule would have sold at that close and be in cash now. That is the rule's reading, not a forecast that the fund will fall.`,
        `It comes back in at the ${check} check only if that close is above ${level} (today is ${pct} ${gap >= 0 ? "above" : "below"} it).`,
        ...common,
      ],
    };
  }
  if (gap < 0) {
    return {
      state: "watch",
      headline: `The ten-month rule holds ${symbol} until its ${check} check, and today it is below the level`,
      lines: [`Today's price is ${pct} below ${level}, the level that check uses. If the month ends below it, the rule's reading turns to sell at that close. Checking every day instead of at month end did not do better in testing, and selling a deep fall mid-month could not be tested for want of cases.`, ...common],
    };
  }
  return {
    state: "in",
    headline: `The ten-month rule holds ${symbol}: its reading is not to sell`,
    lines: [`Its next check is the ${check} close. It stays held if that close is above ${level}; today is ${pct} above it. The rule says sell only if a month ends below that level.`, ...common],
  };
}
